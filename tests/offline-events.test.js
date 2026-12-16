import test from 'node:test';
import assert from 'node:assert/strict';
import { parseEvents } from '../engine.js';
import { Phone } from '../phone.js';
import { dialogue } from '../chat-view.js';
import { packet } from '../messages.js';
import { wallet } from '../ledger.js';
import { view } from '../views.js';
import { onlinePrompt } from '../online-rules.js';
import { pageText, writePage, groups } from '../prompt-book.js';
import { storyEvents } from '../story-formats.js';
import { appRules } from '../world.js';

function fixture(onlineRules = {}) {
    let sent = '';
    const c = {
        name1: '小迟', name2: '沈砚', chatId: 'a', chatMetadata: {},
        extensionSettings: { jijiIPhone: { onlineRules, auto: true } },
        chat: [{ mes: '傍晚了。', name: '沈砚', send_date: 's0' }],
        setExtensionPrompt: (_, text) => { sent = text; },
        generateRaw: () => assert.fail('正文不能调用应用生成接口'),
        generateQuietPrompt: () => assert.fail('正文不能调用微信生成接口'),
    };
    const p = new Phone(() => c);
    const add = (data, user = false) => {
        const mes = typeof data === 'string' ? data : '<!--JJPHONE ' + JSON.stringify(data) + '-->';
        c.chat.push({ name: user ? p.me : p.main, mes, is_user: user, send_date: 's' + c.chat.length });
        p.sync(c.chat.length - 1, true);
    };
    const main = (type = 'normal') => {
        p.intercept(structuredClone(c.chat), 32000, type);
        return sent;
    };
    return { p, c, add, main, chat: () => dialogue({ p, who: p.main }, '') };
}

test('收款人一侧生成浅色回执，指向原交易，删除原消息不重复记账', async () => {
    const { p, c, add, chat } = fixture();
    add({ type: 'transfer', from: '角色', amount: 52, note: '下午茶' });
    const [first] = p.history(p.main);
    assert.doesNotMatch(chat(), /cash-receipt/);
    assert.ok(p.change(p.main, first.id, 'accept'));
    assert.match(chat(), /class="brow out"[^]*?cash-receipt[^]*?¥52\.00[^]*?已收款/);
    assert.ok(chat().includes('class="payment cash-receipt" data-act="payment" data-arg="' + first.id + '"'));
    assert.equal(p.change(p.main, first.id, 'accept'), false);
    p.attach();
    assert.equal(chat().match(/cash-receipt/g).length, 1);
    assert.equal(p.history(p.main).length, 1);
    assert.equal(wallet(p).balance, 5200);
    assert.ok(p.deleteMessage(p.main, first.id));
    assert.doesNotMatch(chat(), /cash-receipt/);
    assert.equal(wallet(p).balance, 5200);
    c.generateQuietPrompt = async () => JSON.stringify({ messages: ['[领取] 1', '[领取] 1', '[退回] 2', '谢谢'] });
    p.stage(p.main, packet('red', 666, '好运'));
    p.stage(p.main, packet('transfer', 500, '退回'));
    await p.send(p.main);
    const html = chat();
    assert.equal(html.match(/cash-receipt/g).length, 1);
    assert.match(html, /class="brow"[^]*?cash-receipt red-receipt[^]*?¥6\.66[^]*?已收款/);
    assert.match(html, /退回了你的转账/);
    assert.equal(wallet(p).balance, 4534);
});

test('锁屏按实际未读条数折叠，免打扰和静默不计入，展开不清未读', () => {
    const { p, add } = fixture();
    p.profile('免打扰', true).muted = true;
    add([
        ...Array.from({ length: 12 }, (_, i) => ({ type: 'sms', from: '小鱼', text: '早消息' + i })),
        { type: 'sms', from: '甲', text: '最新短信' },
        { type: 'msg', from: '乙', text: '最新微信' },
        { type: 'msg', from: '丙', text: '最新一条' },
        { type: 'msg', from: '免打扰', text: '不显示' },
        { type: 'msg', from: '静默', text: '不显示', notify: false },
    ]);
    const render = (noticesExpanded) => view({ p, route: 'lock', noticesExpanded });
    assert.match(render(false), /还有12条通知/);
    assert.doesNotMatch(render(false), /小鱼|不显示|最新微信/);
    assert.match(render(true), /小鱼[^]*收起通知/);
    assert.equal(p.unbox().length, 16);
    p.prefs.inlineSize = 0;
    assert.match(render(false), /还有13条通知/);
    p.prefs.auto = false;
    assert.doesNotMatch(render(false), /toggleNotices/);
});

test('每个线下段落都能用原版注释解析，照抄示例或整组占位符不入账', () => {
    const parse = (data) => parseEvents({ mes: '<!--JJPHONE ' + JSON.stringify(data, null, 2) + '-->' }, '小迟', '沈砚');
    const samples = [];
    for (const [title, body] of Object.values(storyEvents)) {
        const lines = [...body.matchAll(/^<!--JJPHONE (.*?)-->$/gm)];
        assert.ok(lines.length, title);
        for (const [, json] of lines) {
            const d = JSON.parse(json);
            samples.push(d);
            assert.deepEqual(parse(d), [], title);
            const example = { ...d };
            if (d.from && d.from !== '用户') example.from = '小雨';
            if (d.to) example.to = '阿江';
            if (d.text) example.text = d.text.replace(/微信原文|验证附言|公开文案|语音原话/, '到家了');
            if (d.type === 'hot') example.titles = ['东码头检修'];
            if (d.post) example.post = 'Pabc123';
            if (d.order) example.order = 'known-123';
            const events = parse(example);
            assert.ok(events.length && events.every((e) => e.kind !== 'invalid'), title + ' ' + json);
            if (d.type === 'sms' && d.to) assert.equal(events[0].to, '阿江');
            if (d.type === 'moment') assert.equal(events[0].note, '画面描述');
            if (d.share) assert.equal(events[0].sharedBy, '转发人姓名');
        }
    }
    assert.deepEqual(parse(samples), []);
});

test('正文微信补充段落按需加载，提到语音或钱款不等于生成交易', () => {
    const { add, main, p } = fixture();
    const prompt = main();
    assert.match(prompt, /【微信私聊】/);
    assert.doesNotMatch(prompt, /【微信语音】|【微信转账】|【微信照片】/);
    add('想听语音，看看照片，再问问转账。', true);
    const after = main();
    for (const title of ['微信语音', '微信照片', '微信转账']) assert.ok(after.includes('【' + title + '】'));
    assert.deepEqual(formats(after), ['photo', 'transfer']);
    assert.equal(p.timeline.stream.length, 0);
});

const examples = [
    ['她刷了刷朋友圈。', 'moment', '朋友圈'],
    ['他刚发圈。', 'moment', '朋友圈'],
    ['回到小红书看探店笔记。', 'xhs', '小红书'],
    ['看看有没有新微博。', 'weibo', '微博'],
    ['打开微博热搜榜。', 'hot', '微博热搜'],
    ['有人在豆瓣小组发帖。', 'douban', '豆瓣小组'],
    ['他点开论坛。', 'forum', '论坛'],
    ['我翻开邮箱。', 'mail', '邮件'],
    ['查一下短信。', 'sms', '短信'],
    ['我点了美团外卖。', 'food', '美团外卖'],
    ['淘宝包裹到了。', 'shop', '淘宝购物'],
    ['工作群里很热闹。', 'group', '微信群'],
    ['她准备发红包。', 'red', '微信红包'],
    ['他想发个表情包。', 'sticker', '微信表情包'],
    ['他让我发定位。', 'location', '微信位置'],
    ['他打算分享名片。', 'contact', '微信名片'],
    ['他在微信上点了拍一拍。', 'msg', '微信拍一拍'],
    ['电话响了。', 'call', '来电'],
    ['系统通知弹了出来。', 'app', '锁屏与应用通知'],
    ['他点开网易云。', 'music', '音乐播放'],
    ['她递过二维码让我加微信。', 'friendRequest', '好友申请'],
];
const formats = (s) => [...s.matchAll(/"type":"(\w+)"/g)].map((m) => m[1]).filter((type) => type !== 'msg');
for (const [text, type, title] of examples) {
    test('正文按需注入【' + title + '】' + text, () => {
        const { p, add, main } = fixture();
        add(text, true);
        const prompt = main();
        assert.ok(prompt.includes('【' + title + '】'));
        assert.deepEqual([...new Set(formats(prompt))], type === 'msg' ? [] : [type]);
        assert.equal(p.timeline.stream.length, 0);
        assert.deepEqual(p.unbox(), []);
        if (type === 'moment') assert.match(prompt, /"last"[^]*"image":"画面描述"/);
    });
}

test('剧情中同楼多应用和短句承接，过期、换分支和隐藏示例不触发', () => {
    const { p, add, main } = fixture();
    add('晚安。<code>论坛</code><pre>淘宝</pre>~~~来电~~~<think>微博 朋友圈</think><draw>邮件</draw>\x60\x60\x60短信\x60\x60\x60');
    assert.deepEqual(formats(main()), []);
    const before = onlinePrompt(p, p.main, { inputs: ['在吗'] });
    add('我翻了短信和邮箱，又看了看朋友圈。', true);
    assert.deepEqual(formats(main()).sort(), ['mail', 'moment', 'sms', 'sms']);
    assert.deepEqual(formats(main('swipe')), []);
    for (const text of ['然后呢？', '她看得入神。']) {
        add(text);
        assert.match(main(), /【朋友圈】/);
    }
    add('天黑了。');
    assert.deepEqual(formats(main()), []);
    assert.equal(onlinePrompt(p, p.main, { inputs: ['在吗'] }), before);
});

test('仅根据待回应事件的平台加载互动注释，不被原帖中的其他应用名称带偏', () => {
    const a = fixture();
    a.p.social('moment', '今天没上微博，也没看小红书。');
    assert.match(a.main(), /【朋友圈互动】/);
    assert.doesNotMatch(a.main(), /【微博与小红书互动】|【微博】|【小红书】/);
    const b = fixture();
    assert.ok(b.p.world.publish('weibo', '', '在朋友圈里看到一张照片。'));
    const prompt = b.main();
    assert.match(prompt, /【微博与小红书互动】/);
    assert.match(prompt, /【微博】/);
    assert.doesNotMatch(prompt, /【朋友圈互动】|【朋友圈】|【小红书】/);
});

test('已发布朋友圈的待回应互动和待送达订单可以跨楼延续，未提及的应用不加载', () => {
    const { p, add, main } = fixture();
    add({ type: 'food', from: '角色', title: '晚饭', status: '配送中' });
    const id = p.world.orders('food')[0].id;
    for (let i = 0; i < 4; i++) add('在等。');
    p.social('moment', '西边很漂亮');
    const prompt = main();
    assert.match(prompt, /【朋友圈】/);
    assert.match(prompt, /【美团外卖】/);
    assert.doesNotMatch(prompt, /【邮件】|【微博】/);
    add({ type: 'food', order: id, status: '已送达' });
    for (let i = 0; i < 4; i++) add('天黑了。');
    assert.doesNotMatch(main(), /【美团外卖】|【朋友圈】/);
});

test('单独编辑和清空事件只影响命中段落，旧版借用和他人事件不再生效，保留后续消息编号', () => {
    const edits = {};
    const page = pageText('正文');
    for (const [label] of Object.values(storyEvents)) assert.equal(page.split('【' + label + '】').length, 2);
    assert.doesNotMatch(page, /借用|borrow|归还手机/);
    writePage('正文', edits, page.replace('邮件正文', '自定内容').replace(/【论坛】[^]*?(?=\n\n【)/, '【论坛】'));
    const { p, add, main } = fixture(edits);
    assert.deepEqual(Object.keys(edits).sort(), ['storyForum', 'storyMail']);
    assert.doesNotMatch(main(), /自定内容/);
    add('看论坛和邮件。');
    assert.match(main(), /自定内容/);
    assert.doesNotMatch(main(), /"type":"forum"/);
    add([{ type: 'borrow', owner: '小鱼' }, { type: 'msg', owner: '小鱼', from: '甲', text: '他人记录' },
        { type: 'return' }, { type: 'msg', from: '角色', text: '保留' }]);
    assert.deepEqual(p.timeline.stream.map((x) => x.text), ['保留']);
    assert.ok(p.history(p.main)[0].id.endsWith('-3'));
    assert.equal(p.unbox().length, 1);
    assert.doesNotMatch(view({ route: 'home', p }), /data-act="device"/);
    assert.equal(groups.正文.includes('storyDevice'), false);
});

test('旧版正文整页编辑保留自写内容，拆出内嵌应用格式，移除借用段落', () => {
    const { main, add } = fixture({
        story: '我的自定义剧情\n\n' + appRules + '\n\n拿到并解锁他人手机才写 {"type":"borrow"}，归还时用 {"type":"return"}。',
        storyApps: '', storyOther: '', storyDevice: '',
    });
    assert.match(main(), /我的自定义剧情/);
    assert.doesNotMatch(main(), /"type":"food"|borrow|归还时/);
    add('给我点个外卖。');
    assert.equal(main().split('【美团外卖】').length, 2);
});

test('仅相关正文跨应用参考同分支公开信息，不重复发帖，不泄露私密信息或读取其他机主', () => {
    const { p, main, add, c } = fixture();
    const item = (app, kind, data) => ({ app, kind, owner: p.me, background: true, from: '港务处', ...data });
    p.record([
        item('weibo', 'ranking', { id: 'rank', titles: ['东码头检修', '内置补位'], generated: 1 }),
        item('xhs', 'post', { id: 'x', title: '改乘西线', text: '明天恢复', note: '隐藏配图说明' }),
        item('food', 'product', { id: 'f', title: '鱼汤', store: '阿七饭馆', cents: 1800 }),
        item('shop', 'product', { id: 's', title: '晴雨伞', store: '蓝湾百货', cents: 2000 }),
        item('weibo', 'post', { owner: '甲', id: 'other', text: '其他人记录' }),
    ]);
    add([{ type: 'mail', from: '甲', title: '保密邮件', text: '私密内容' },
        { type: 'msg', from: '乙', text: '私聊暗号' }]);
    assert.doesNotMatch(main(), /东码头检修|改乘西线|阿七饭馆|蓝湾百货/);
    add('去论坛看看', true);
    const prompt = main();
    for (const keyword of ['东码头检修', '改乘西线', '阿七饭馆', '蓝湾百货']) assert.ok(prompt.includes(keyword));
    assert.doesNotMatch(prompt, /内置补位|隐藏配图说明|私密内容|私聊暗号|其他人记录/);
    c.chat[0].mes = '换了一段人生。';
    p.sync();
    assert.doesNotMatch(main(), /东码头检修|改乘西线|阿七饭馆|蓝湾百货/);
});
