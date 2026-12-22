import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Phone } from '../phone.js';
import { parseEvents, stripTags, parseReply } from '../engine.js';
const base = '手机亮了。\n<!--JJPHONE {"type":"msg","from":"阿晏","text":"在吗？","time":"19:35"}-->';
const msg = (mes = base, send_date = 't1') => ({ name: '阿晏', is_user: false, mes, send_date });
function setup() {
    const tips = [],
        gen = [],
        scenes = [],
        prompts = [];
    const c = {
        name1: '小迟',
        name2: '阿晏',
        chat: [msg()],
        chatMetadata: {},
        extensionSettings: {},
        chatId: 'one',
        saveMetadataDebounced() {},
        generateQuietPrompt: async (a) => {
            gen.push(a);
            return '{"messages":["嗯。","我知道了"],"scene":""}';
        },
        setExtensionPrompt: (key, text) => prompts.push(text),
        saveReply: async (a) => {
            scenes.push(a);
            c.chat.push(msg(a.getMessage, 't2'));
            p.sync(1, true);
        },
    };
    const p = new Phone(
        () => c,
        (...x) => tips.push(x),
    );
    return { p, c, gen, tips, scenes, prompts };
}
test('识别隐藏事件或明确台词，不把普通动作、用户文字当成收到消息', () => {
    assert.equal(parseEvents(msg(), '小迟', '阿晏')[0].text, '在吗？');
    assert.equal(stripTags(base), '手机亮了。');
    assert.equal(parseEvents({ ...msg(), is_user: true }, '小迟', '阿晏').length, 0);
    assert.equal(parseEvents(msg('他按亮手机，看了一眼时间。'), '小迟', '阿晏').length, 0);
    assert.equal(parseEvents(msg('阿晏发来一条微信：“楼下见。”'), '小迟', '阿晏')[0].text, '楼下见。');
    assert.equal(parseEvents(msg('<!--JJPHONE {nonsense}-->'), '小迟', '阿晏')[0].kind, 'invalid');
});
test('下一轮正文将隐藏手机注释转为一份可读记录，保留未读状态和订单备注', () => {
    const { c, p } = setup();
    c.name1 = '阿宁';
    p.attach();
    const events = [
        { type: 'msg', text: '[图片] 车站窗边，一只蓝色行李箱', time: '09:05' },
        { type: 'msg', text: '[语音] 车票拿到了，等你过来。', time: '09:08' },
        { type: 'msg', text: '[转账] ¥38.00（车费）', time: '09:12' },
        { type: 'msg', text: '[表情包] 挥手', time: '09:13' },
        {
            type: 'food',
            store: '小林面馆',
            title: '汤面',
            price: 20,
            text: '葱花另放',
            status: '已送达',
            photoQuery: 'noodles',
        },
    ];
    const raw =
        '车站到了。\n' +
        events.map((e) => '<!--JJPHONE ' + JSON.stringify({ ...e, from: '角色' }) + '-->').join('\n');
    c.chat[0] = msg(raw);
    c.chat.push({ ...msg('她抬起头。', 't2'), is_user: true, name: c.name1 });
    p.sync();
    const next = () => {
        const copy = [...c.chat];
        p.intercept(copy, 8192, 'normal');
        assert.equal(c.chat[0].mes, raw);
        const text = copy[0].mes;
        assert.doesNotMatch(text, /JJPHONE|photoQuery|noodles/);
        for (const event of events) assert.equal(text.split(event.text).length, 2);
        assert.match(text, /09:08 微信私聊 阿晏 → 阿宁/);
        assert.match(text, /小林面馆 汤面 ¥20 已送达/);
        return text;
    };
    assert.equal(next().split('（阿宁未读）').length - 1, 4);
    p.seen(p.history('阿晏'));
    assert.doesNotMatch(next(), /未读/);
});
test('相同楼层只入库一次，已读不重复通知', () => {
    const { p, c, tips } = setup();
    c.chat.push(msg(base, 't3'));
    p.sync(1, true);
    p.sync(1, true);
    assert.equal(tips.filter((x) => x[0] === 'incoming').length, 1);
    assert.equal(p.unbox().length, 2);
    p.seen(p.history('阿晏'));
    p.attach();
    assert.equal(p.unbox().length, 0);
});
test('暂存、编辑与重载不请求模型，不进入提示。确认后合并成一轮，纯线上不增楼', async () => {
    const { p, c, gen } = setup();
    p.stage('阿晏', '先别转头');
    p.stage('阿晏', '再等一下');
    p.unstage('阿晏', 1);
    p.stage('阿晏', '我妈来了');
    p.attach();
    assert.equal(gen.length, 0);
    assert.equal(p.draft('阿晏').queue.length, 2);
    const before = structuredClone(c.chat);
    p.intercept(before, 8192, 'normal');
    assert.doesNotMatch(before[0].mes, /先别转头/);
    await Promise.all([p.send('阿晏'), p.send('阿晏')]);
    assert.equal(gen.length, 1);
    assert.match(gen[0].quietPrompt, /先别转头.*我妈来了/);
    assert.equal(p.history('阿晏').length, 5);
    assert.equal(c.chat.length, 1);
    assert.equal(p.history('阿晏').at(-1).time, '19:35');
    assert.equal(p.draft('阿晏').queue.length, 0);
});
test('当面回应与同时回应由一次请求产生，旧记录在下一条正文之前，原文不被改写', async () => {
    for (const messages of [[], ['好']]) {
        const { p, c, scenes, prompts } = setup();
        c.generateQuietPrompt = async () => JSON.stringify({ messages, scene: '他抬起了头。' });
        p.stage('阿晏', '抬头');
        await p.send('阿晏');
        assert.equal(scenes.length, 1);
        assert.equal(p.history('阿晏').length, 2 + messages.length);
        const raw = structuredClone(c.chat),
            model = [...c.chat];
        p.intercept(model, 8192, 'normal');
        assert.deepEqual(c.chat, raw);
        assert.doesNotMatch(model[0].mes, /JJPHONE/);
        assert.match(model[0].mes, /小迟 → 阿晏 "抬头"/);
        assert.equal(model[1].mes, '他抬起了头。');
        assert.match(prompts.at(-1), /JJPHONE/);
    }
});
test('切换分支、删除楼层会撤掉旧来信和对应回复，切回恢复', async () => {
    const { p, c } = setup();
    p.stage('阿晏', '收到');
    await p.send('阿晏');
    c.chat[0].mes = base.replace('在吗？', '改天吧');
    p.sync();
    assert.deepEqual(
        p.history('阿晏').map((e) => e.text),
        ['改天吧'],
    );
    c.chat[0].mes = base;
    p.sync();
    assert.equal(p.history('阿晏').length, 4);
    c.chat = [];
    p.sync();
    assert.equal(p.timeline.stream.length, 0);
});
test('异步期间换聊天，旧回包不能写进新档或撤掉原草稿', async () => {
    const { p, c } = setup();
    let done;
    c.generateQuietPrompt = () => new Promise((r) => (done = r));
    p.stage('阿晏', '测试');
    const task = p.send('阿晏');
    const cache = c.chatMetadata;
    c.chatId = 'two';
    c.chatMetadata = {};
    c.chat = [];
    p.attach();
    done('{"messages":["旧回复"],"scene":"收到"}');
    await task;
    assert.equal(c.chat.length, 0);
    assert.equal(p.timeline.stream.length, 0);
    assert.equal(cache.jijiIPhone.drafts[0].queue.length, 1);
});
test('生成失败、格式错误或剧情变化均可再次确认', async () => {
    const { p, c } = setup();
    p.stage('阿晏', '先不要回头');
    for (const result of [
        () => {
            throw Error('断线');
        },
        () => '{bad}',
        () => {
            c.chat.push(msg('场景变更'));
            p.sync();
            return '{"messages":["outdated"]}';
        },
    ]) {
        c.generateQuietPrompt = result;
        await p.send('阿晏');
        assert.equal(p.pending, null);
        assert.equal(p.draft('阿晏').queue.length, 1);
        assert.equal(p.db.turns.length, 0);
    }
    assert.equal(parseReply('{"messages":[],"scene":"越权旁白"}', false), null);
    assert.equal(parseReply('{"messages":["<script>x</script>"]}'), null);
    assert.equal(parseReply('```json\n{"messages":["好"]}\n```').messages[0], '好');
});
test('私聊只夹入当前联系人记录，普通静默任务不附手机记忆', async () => {
    const { p, c } = setup();
    p.stage('阿晏', '我的秘密');
    await p.send('阿晏');
    c.generateQuietPrompt = () => {
        const a = [...c.chat];
        p.intercept(a, 4096, 'quiet');
        assert.doesNotMatch(a[0].mes, /我的秘密|在吗/);
        return '{"messages":["好的"]}';
    };
    p.stage('小贝', '你好');
    await p.send('小贝');
    const other = [...c.chat];
    p.intercept(other, 4096, 'quiet');
    assert.equal(other[0].mes, '手机亮了。');
});
test('旧借用记录不再切换设备或带入他人私信，自己的朋友圈正常', () => {
    const { p, c } = setup();
    c.chat.push(
        msg(
            '<!--JJPHONE [{"type":"borrow","owner":"阿晏"},{"type":"msg","from":"阿江","owner":"阿晏","text":"明天呢"}]-->',
            't2',
        ),
    );
    p.sync();
    assert.equal(p.history('阿江').length, 0);
    assert.equal(p.switchDevice, undefined);
    c.chat.push(msg('<!--JJPHONE {"type":"return"}-->', 't3'));
    p.sync();
    assert.equal(p.owner, p.me);
    assert.deepEqual(p.timeline.stream.map((e) => e.text), ['在吗？']);
    p.social('moment', '今日晴');
    let feed = p.timeline.stream.at(-1);
    p.social('like', '', feed);
    assert.equal(p.liked(feed), true);
    p.social('like', '', feed);
    assert.equal(p.liked(feed), false);
});
test('修改第一条保持原顺序，断线不清空待发区', async () => {
    const { p, c, gen } = setup();
    p.stage('阿晏', '先吃饭');
    p.stage('阿晏', '再去散步');
    p.unstage('阿晏', 0);
    p.stage('阿晏', '先喝茶');
    c.onlineStatus = 'no_connection';
    await p.send('阿晏');
    assert.equal(gen.length, 0);
    assert.deepEqual(p.draft('阿晏').queue, ['先喝茶', '再去散步']);
});
test('离开私聊八楼后重回旧会话，近几句只携带一次', async () => {
    const { p, c } = setup();
    p.stage('阿晏', '下周见');
    await p.send('阿晏');
    for (let i = 0; i < 10; i++) c.chat.push(msg('后来' + i, '之后' + i));
    p.sync();
    c.generateQuietPrompt = ({ quietPrompt }) => {
        const chat = [...c.chat];
        p.intercept(chat, 8000, 'quiet');
        assert.match(quietPrompt, /下周见/);
        assert.doesNotMatch(chat[0].mes, /下周见/);
        return '{"messages":["记得。"]}';
    };
    p.stage('阿晏', '还记得吗');
    await p.send('阿晏');
    assert.equal(p.history('阿晏').at(-1).text, '记得。');
});
test('聊天开关独立，禁用时不写入模型提示', () => {
    const { p, c, prompts } = setup();
    p.enable(false);
    const before = structuredClone(c.chat);
    p.intercept(before, 8192, 'normal');
    assert.deepEqual(before, c.chat);
    assert.equal(prompts.at(-1), '');
    const alt = {};
    c.chatMetadata = alt;
    c.chatId = 'two';
    p.attach();
    assert.equal(p.enabled, true);
});

test('切卡解除旧正文写入状态，旧保存完成不解除新聊天的写入状态', async () => {
    const { p, c } = setup();
    const releases = [];
    c.generateQuietPrompt = async () => JSON.stringify({ messages: [], scene: '他抬头。' });
    c.saveReply = () => new Promise(resolve => releases.push(resolve));
    const send = () => { p.stage('阿晏', '抬头'); return p.send('阿晏'); };
    const old = send();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(p.writing, true);
    c.chatId = 'two'; c.chatMetadata = {}; p.attach();
    assert.equal(p.writing, false);
    const fresh = send();
    await new Promise(resolve => setImmediate(resolve));
    releases[0](); await old;
    assert.equal(p.writing, true);
    releases[1](); await fresh;
    assert.equal(p.writing, false);
});
