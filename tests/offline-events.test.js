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
import { stickerRule } from '../story-book.js';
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
            if (d.from && d.from !== '{{user}}') example.from = '小雨';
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

const core = ['微信私聊', '微信语音', '微信转账', '微信红包', '微信照片'];
function verifyOpening(prompt) {
    const titles = [...prompt.matchAll(/^【([^】]+)】/gm)].map((m) => m[1]);
    assert.deepEqual(titles.slice(0, 1 + core.length), ['咕叽Phone · 手机事件使用规则', ...core]);
    for (const title of core) assert.equal(titles.filter((name) => name === title).length, 1, title);
    const examples = [...prompt.matchAll(/^<!--JJPHONE (.+)-->$/gm)].map((m) => JSON.parse(m[1]));
    assert.deepEqual(examples.slice(0, core.length).map((x) => x.type), ['msg', 'msg', 'transfer', 'red', 'photo']);
    assert.match(examples[1].text, /^\[语音/);
    assert.doesNotMatch(prompt, /每张新照片/);
    return examples.slice(core.length).map((x) => x.type);
}

test('基础五种微信固定在使用规则后，关键词不重复加载，提到语音或钱款不等于生成交易', () => {
    const { add, main, p } = fixture();
    const prompt = main();
    assert.match(prompt, /【微信私聊】/);
    assert.doesNotMatch(prompt, /特殊微信每条单发|表情库每项/);
    assert.deepEqual(verifyOpening(prompt), []);
    add('想听语音，看看照片，再问问转账。', true);
    const after = main();
    for (const title of ['微信语音', '微信照片', '微信转账']) assert.ok(after.includes('【' + title + '】'));
    assert.deepEqual(verifyOpening(after), []);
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
    ['他想发个表情包。', 'sticker', '微信表情包'],
    ['他让我发定位。', 'location', '微信位置'],
    ['他打算分享名片。', 'contact', '微信名片'],
    ['他在微信上点了拍一拍。', 'msg', '微信拍一拍'],
    ['电话响了。', 'call', '来电'],
    ['系统通知弹了出来。', 'app', '锁屏与应用通知'],
    ['他点开网易云。', 'music', '音乐播放'],
    ['她递过二维码让我加微信。', 'friendRequest', '好友申请'],
];
for (const [text, type, title] of examples) {
    test('正文按需注入【' + title + '】' + text, () => {
        const { p, add, main } = fixture();
        add(text, true);
        const prompt = main();
        assert.ok(prompt.includes('【' + title + '】'));
        assert.deepEqual([...new Set(verifyOpening(prompt))], [type]);
        assert.equal(p.timeline.stream.length, 0);
        assert.deepEqual(p.unbox(), []);
        if (type === 'moment') assert.match(prompt, /"last"[^]*"image":"画面描述"/);
    });
}

test('剧情中同楼多应用和短句承接，过期、换分支和隐藏示例不触发', () => {
    const { p, add, main } = fixture();
    add('晚安。<code>论坛</code><pre>淘宝</pre>~~~来电~~~<think>微博 朋友圈</think><draw>邮件</draw>\x60\x60\x60短信\x60\x60\x60');
    assert.deepEqual(verifyOpening(main()), []);
    const before = onlinePrompt(p, p.main, { inputs: ['在吗'] });
    add('我翻了短信和邮箱，又看了看朋友圈。', true);
    assert.deepEqual(verifyOpening(main()).sort(), ['mail', 'moment', 'sms', 'sms']);
    assert.deepEqual(verifyOpening(main('swipe')), []);
    for (const text of ['然后呢？', '她看得入神。']) {
        add(text);
        assert.match(main(), /【朋友圈】/);
    }
    add('天黑了。');
    assert.deepEqual(verifyOpening(main()), []);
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

test('普通剧情只带使用规则和五种微信，不读取表情库，旧消息仍能衔接', () => {
    const { p, c, add, main } = fixture({
        story: '自定通用规则', storyMessage: '自己的私聊说明', storyHistory: '旧版承接要求', types: '自定微信规则',
        storyVoice: '自定语音', storyTransfer: '自定转账', storyRed: '自定红包', storyPhoto: '自定照片',
        stickerFormat: '自定表情规则', photoDetail: '自定图片规则',
    });
    const expected = '自定通用规则\n【微信私聊】自己的私聊说明\n【微信语音】自定语音\n【微信转账】自定转账\n【微信红包】自定红包\n【微信照片】自定照片\n' + stickerRule;
    let reads = 0;
    Object.defineProperty(p.prefs, 'stickers', { get() { reads++; return []; } });
    add('两人吃着饭，她看着相框里的老照片，表情有些微妙。', true);
    add('他一笑，埋头喝汤。<think>照片 表情包 微信</think><draw>自拍</draw>');
    assert.equal(main(), expected);
    assert.equal(reads, 0);
    add({ type: 'msg', from: '角色', text: '记得带伞。' });
    assert.match(main(), /【微信私聊】/);
    assert.match(main(), /旧版承接要求/);
    for (let i = 0; i < 3; i++) add('雨停了。');
    const rows = structuredClone(c.chat);
    p.intercept(rows, 32000, 'normal');
    assert.ok(rows.some((row) => row.mes.includes('记得带伞。')));
    assert.equal(main(), expected);
    assert.equal(reads, 0);
});

test('没有关键词、命中多个关键词和重抽都只带一份五种微信示例', () => {
    const { p, main, add } = fixture();
    const base = main();
    assert.deepEqual(verifyOpening(base), []);
    for (const line of ['桌上的手机忽然震了一下。', '她低头看了看。', '是微信。', '语音、转账和红包怎么发？']) {
        add(line, true);
        assert.equal(main(), base);
        assert.equal(main('swipe'), base);
    }
    assert.doesNotMatch(base, /特殊微信每条单发|表情库每项|photoQuery/);
    assert.equal(p.unbox().length, 0);
    assert.equal(p.timeline.stream.length, 0);
});

test('未提前提到微信时，新出现的有效注释和有明确原话的来信都能直接同步，不重复', () => {
    for (const mode of ['注释', '台词', '两者']) {
        const { p, add, main } = fixture();
        assert.match(main(), /【微信私聊】/);
        const line = '沈砚发来一条微信：“到家了。”';
        const tag = '<!--JJPHONE {"type":"msg","from":"角色","text":"到家了。"}-->';
        add(mode === '注释' ? tag : mode === '台词' ? line : line + tag);
        assert.deepEqual(p.history(p.main).map((e) => e.text), ['到家了。']);
        assert.match(main(), /【微信私聊】/);
    }
});

test('正文按需选择微信、表情、图片或单一特殊消息，不捎带其他资源', () => {
    const data = {
        story: '约定延续', photoDetail: '专用画面要求', stickerFormat: '按库选择', storyTypes: '自定特殊消息',
    };
    for (const [line, wanted] of [
        ['他给我发了一条微信。', []],
        ['她在微信群里聊天。', ['【微信群】']],
        ['看看豆瓣小组。', ['【豆瓣小组】']],
        ['手机震了一下，一条短信弹出来。', ['【短信】']],
        ['他准备发一个表情。', ['【微信表情包】']],
        ['他发来一张照片。', ['自定特殊消息']],
        ['他发了条纯文字朋友圈。', ['【朋友圈】']],
        ['他给朋友圈配图。', ['【朋友圈】']],
        ['她想给小红书笔记配图。', ['【小红书】', 'photoQuery']],
        ['她想发红包。', ['自定特殊消息']],
    ]) {
        const { p, main, add } = fixture(data);
        p.prefs.stickers.push({ format: 'sticker', note: '独家表情', media: '/user/files/jjphone-a1.gif' });
        add(line, true);
        const prompt = main();
        assert.ok(prompt.includes('约定延续'));
        for (const title of core) assert.equal(prompt.split('【' + title + '】').length, 2);
        assert.ok(!prompt.includes(data.photoDetail), line);
        const keys = ['【微信群】', '【微信表情包】', '【朋友圈】', '【短信】',
            '【小红书】', '【豆瓣小组】', '按库选择', '独家表情', '自定特殊消息', 'photoQuery'];
        for (const key of keys) assert.equal(prompt.split(key).length - 1, Number(wanted.includes(key)), line + key);
    }
});

test('表情示例按分支和近期线索退出，微信照片常驻且与通用手机照片独立', () => {
    const { p, add, main, c } = fixture();
    add('来斗图。再发张照片。', true);
    assert.match(main(), /"type":"sticker"[^\n]*"intent"/);
    assert.doesNotMatch(main(), /表情库每项/);
    assert.match(main(), /【微信照片】/);
    assert.doesNotMatch(main(), /每张新照片/);
    assert.doesNotMatch(main('swipe'), /表情库每项|每张新照片/);
    assert.match(main('swipe'), /【微信照片】/);
    for (let i = 0; i < 3; i++) add('然后呢？');
    assert.doesNotMatch(main(), /表情库每项|每张新照片/);
    assert.match(main(), /【微信照片】/);
    c.chat.at(-1).mes = '发一张照片和表情包。';
    p.sync();
    p.prefs.onlineRules = { storySticker: '', storyPhoto: '' };
    assert.doesNotMatch(main(), /表情库每项|【微信表情包】|【微信照片】|每张新照片/);
    const online = onlinePrompt(p, p.main, { inputs: ['聊聊吧'] });
    assert.match(online, /"type":"sticker"[^\n]*"intent"/);
    assert.doesNotMatch(online, /表情库每项/);
    assert.match(online, /每张新照片/);
    p.prefs.onlineRules = { photoDetail: '' };
    assert.match(main(), /【微信照片】/);
    assert.doesNotMatch(onlinePrompt(p, p.main, {}), /每张新照片/);
});

test('没有世界书时表情写法常驻，额外示例只看最新可见正文，不跟随旧消息、隐藏记录和废弃分支', () => {
    const { p, add, main } = fixture();
    for (const line of ['发一张表情动图吧。','他正要发表情包。','来斗图！']) {
        add(line,true);
        assert.match(main(), /"type":"sticker"/);
        assert.doesNotMatch(main(), /表情库每项/);
        add('他放下手机。');
        assert.doesNotMatch(main(), /表情库每项/);
        assert.match(main(), /intent.*fallback/);
        assert.doesNotMatch(main(), /"type":"sticker"/);
        assert.match(main('swipe'), /"type":"sticker"/);
    }
    add('他只是看了一眼微信，表情平静。<think>发表情包</think><draw>表情动图</draw>');
    assert.doesNotMatch(main(), /表情库每项/);
    add({type:'sticker', from:'角色', text:'贴贴'});
    assert.equal(p.history(p.main).at(-1).format,'sticker');
    assert.doesNotMatch(main(), /表情库每项|【微信表情包】/);
});

test('真实事件只额外加载相关段落，三楼后恢复常驻内容，切换回复不串分支', () => {
    for (const [event, expected] of [
        [{ type: 'voice', text: '别忘了吃饭。' }, '微信语音'],
        [{ type: 'transfer', amount: 31 }, '微信转账'],
        [{ type: 'red', amount: 8 }, '微信红包'],
        [{ type: 'photo', text: '一桌刚端出的热菜' }, '微信照片'],
        [{ type: 'location', text: '西码头' }, '微信位置'],
    ]) {
        const { add, main } = fixture();
        const base = main();
        add({ ...event, from: '角色' });
        assert.equal(main('swipe'), base);
        const prompt = main();
        assert.deepEqual([...prompt.matchAll(/【(微信[^】]+)】/g)].map((m) => m[1]), [...new Set([...core, expected])]);
        assert.doesNotMatch(prompt, /表情库每项/);
        assert.doesNotMatch(prompt, /每张新照片/);
        assert.doesNotMatch(prompt, /特殊微信每条单发/);
        for (let i = 0; i < 3; i++) add('她起身离开。');
        assert.equal(main(), base);
    }
});

test('编辑器保存后只合并一次自定义普通私聊，保留独立编辑和清空能力', () => {
    const edits = {};
    const input = pageText('正文')
        .replace('收到微信时', '收到{{char}}的微信时')
        .replace('发语音时保留', '有语音时完整保留');
    writePage('正文', edits, input);
    assert.equal(pageText('正文', edits), input);
    const { add, main, p } = fixture(edits);
    const base = main();
    assert.match(base, /收到沈砚的微信时/);
    assert.match(base, /有语音时完整保留/);
    add('沈砚发来微信语音。');
    const prompt = main();
    assert.equal(prompt.split('收到沈砚的微信时').length, 2);
    assert.equal(prompt.split('有语音时完整保留').length, 2);
    p.prefs.onlineRules.storyMessage = '';
    assert.doesNotMatch(main(), /【微信私聊】|收到沈砚的微信时/);
});

test('从旧顺序粘贴正文后，五种常驻格式前置，已自定义的正文、语音和红包保持原文', () => {
    const prefix = '【咕叽Phone · 手机事件使用规则】\n保持信息差。';
    const old = [prefix, ...Object.values(storyEvents).map(([title, body]) => '【' + title + '】' + body)]
        .join('\n\n').replace('发语音时保留', '自定语音规则，保留').replace('对方发来红包时', '自定红包规则，');
    const edits = {};
    writePage('正文', edits, old);
    assert.deepEqual(Object.keys(edits).sort(), ['story', 'storyRed', 'storyVoice']);
    const saved = pageText('正文', edits);
    assert.ok(saved.startsWith(prefix));
    assert.ok(saved.indexOf('【微信红包】') < saved.indexOf('【好友申请】'));
    const { main, add } = fixture(edits);
    for (const text of ['他在打盹。', '他发了一条语音和一个红包。', '她翻开了论坛。']) {
        add(text, true);
        const prompt = main();
        assert.ok(prompt.startsWith(prefix));
        assert.deepEqual(verifyOpening(prompt), text.includes('论坛') ? ['forum'] : []);
        for (const marker of ['自定语音规则', '自定红包规则']) assert.equal(prompt.split(marker).length, 2);
    }
});
