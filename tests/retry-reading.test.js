import test from 'node:test';
import assert from 'node:assert/strict';
import { Phone } from '../phone.js';
import { view } from '../views.js';
import { replyTurn } from '../reroll.js';
import { card, packet } from '../messages.js';
import { latestStory } from '../reading.js';
import { FloatingPhone } from '../floating-phone.js';
import { wallet } from '../ledger.js';
import { saveApi } from '../api.js';

const who = '沈砚';
const row = (mes, n = 0) => ({ name: who, send_date: 'd' + n, mes });
function fixture() {
    const requests = [],
        notices = [];
    const c = {
        chatId: 'chat',
        name1: '小迟',
        name2: who,
        chat: [row('路灯亮了。')],
        chatMetadata: {},
        extensionSettings: {},
        generateQuietPrompt: async ({ quietPrompt }) => {
            requests.push(quietPrompt);
            return JSON.stringify(c.reply);
        },
        saveReply: async ({ getMessage }) => {
            c.chat.push(row(getMessage, c.chat.length));
            p.sync(c.chat.length - 1, true);
        },
    };
    const p = new Phone(
        () => c,
        (...a) => notices.push(a),
    );
    const history = () => p.history(who);
    return { c, p, requests, notices, history };
}

test('只取最新一楼已生成的剧情，同文取较晚的一楼，跳过用户、系统、图片和隐藏注释', () => {
    const rows = [
        row('原文'),
        { ...row('用户回复'), is_user: true },
        row('<!--JJPHONE {"type":"msg","text":"秘密"}-->'),
        row('同一段话。<!--JJPHONE {"type":"msg"}-->'),
        row('image###a small bear###'),
        row('同一段话。'),
        { ...row('系统提醒'), is_system: true },
        row('下一楼尚未生成完'),
    ];
    assert.deepEqual(latestStory(rows, 0, 6), { index: 5, preview: '同一段话。' });
    assert.deepEqual(latestStory(rows, 0, 4), { index: 3, preview: '同一段话。' });
    assert.equal(latestStory(rows, 0, 2), null);
    assert.equal(latestStory(rows, 5, 6), null);
    rows.length = 4;
    assert.deepEqual(latestStory(rows, 0, 6), { index: 3, preview: '同一段话。' });
});

test('微信一直打开时识别原楼续写和延迟渲染，忽略画室标记和重复通知', (t) => {
    const { p, c } = fixture();
    const v = { p, device: { hidden: false }, route: 'chat', paint: t.mock.fn() };
    const panel = Object.assign(Object.create(FloatingPhone.prototype), { v });
    panel.resetStories();
    c.chat[0].mes += '\nimage###a streetlamp###';
    panel.refreshStoryBar(0);
    assert.equal(v.scene, '');
    c.chat[0].mes += '一辆车停了下来。';
    panel.refreshStoryBar(0);
    assert.match(v.scene, /一辆车/);
    c.chat.push(row('...', 1));
    panel.refreshStoryBar(1);
    assert.equal(v.paint.mock.callCount(), 1);
    c.chat[1].mes = '他下了车。';
    panel.refreshStoryBar(1);
    panel.refreshStoryBar(1);
    assert.equal(v.scene, '他下了车。');
    assert.equal(v.paint.mock.callCount(), 2);
    c.chat.push(row('街灯熄灭了。', 2));
    panel.refreshStoryBar();
    assert.equal(v.scene, '街灯熄灭了。');
    panel.refreshStoryBar(1);
    assert.equal(v.scene, '街灯熄灭了。');
    c.chat.pop();
    panel.refreshStoryBar();
    assert.equal(v.scene, '他下了车。');
});

test('收起手机期间的剧情再打开也可见，尚未排版时保留，切换聊天清空', (t) => {
    const { p, c } = fixture();
    const v = { p, device: { hidden: true }, route: 'chat', paint: t.mock.fn(), tip: t.mock.fn() };
    const panel = Object.assign(Object.create(FloatingPhone.prototype), { v, fit() {} });
    panel.resetStories();
    c.chat.push(row('窗帘动了一下。', 1));
    panel.refreshStoryBar(1);
    assert.equal(v.paint.mock.callCount(), 0);
    v.device.hidden = false;
    panel.open(false);
    globalThis.document = { querySelector: () => null };
    t.after(() => delete globalThis.document);
    panel.readStories();
    assert.equal(v.scene, '窗帘动了一下。');
    assert.equal(v.tip.mock.callCount(), 1);
    c.chat = [row('别的聊天')];
    panel.resetStories();
    panel.open(false);
    assert.equal(v.scene, '');
});

test('二十楼生成时不移动悬浮窗，点剧情只定位最新一楼，保留对话入口', (t) => {
    const { p, c } = fixture();
    const v = { p, device: { hidden: false }, route: 'chat', who, hide: t.mock.fn() };
    const panel = Object.assign(Object.create(FloatingPhone.prototype), {
        v,
        after: 0,
        through: 0,
        point: { x: 11, y: 90 },
    });
    const scrollIntoView = t.mock.fn();
    globalThis.document = {
        querySelector: (selector) => (selector === '#chat .mes[mesid="20"]' ? { scrollIntoView } : null),
    };
    t.after(() => delete globalThis.document);
    for (let i = 1; i <= 20; i++) {
        c.chat.push(row('新剧情' + i, i));
        panel.updateStories(i);
        panel.updateStories(i);
    }
    assert.equal(v.scene, '新剧情20');
    assert.deepEqual(panel.point, { x: 11, y: 90 });
    assert.equal(scrollIntoView.mock.callCount(), 0);
    assert.equal(v.hide.mock.callCount(), 0);
    panel.readStories();
    assert.equal(v.hide.mock.callCount(), 1);
    assert.deepEqual(scrollIntoView.mock.calls[0].arguments, [{ block: 'start', behavior: 'instant' }]);
    assert.equal(v.resumeChat, who);
    panel.refreshStoryBar(20);
    assert.equal(v.scene, '');
});

test('聊天加号显示拍一拍与整轮重 roll，拍一拍只在确认后正式发送', async () => {
    const { p, c, requests } = fixture();
    const html = () => view({ p, route: 'chat', who, panel: 'plus' });
    assert.match(html(), /data-act="pat"/);
    assert.match(html(), /data-act="reroll"/);
    p.stage(who, card('pat', '拍了拍' + who));
    assert.match(html(), /你拍了拍「沈砚」/);
    assert.equal(requests.length, 0);
    c.reply = { messages: ['[拍一拍] 拍了拍你'] };
    await p.send(who);
    assert.ok(requests[0].includes('拍了拍沈砚'));
    assert.match(html(), /「沈砚」拍了拍你/);
});

test('从中间一条重生成整轮，保留原始发送、未发草稿及前一轮，下一楼只见新回复', async () => {
    const { p, c, requests, history } = fixture();
    p.stage(who, '之前的事');
    c.reply = { messages: ['前一轮要保留'] };
    await p.send(who);
    p.stage(who, '第一条输入');
    p.stage(who, '第二条输入');
    c.reply = { messages: ['原第一条', '[语音] 原第二条', '原第三条'], scene: '他关上了窗。' };
    await p.send(who);
    const old = history().slice(-3);
    const input = history().slice(0, -3);
    p.toggleStar(who, old[1].id);
    p.change(who, old[1].id, 'listen');
    p.draft(who).quote = old[0].id;
    p.stage(who, '下一轮待发');
    p.draft(who).text = '输入到一半';
    assert.equal(replyTurn(p, who, input[1].id), undefined);
    c.reply = { messages: ['新第一条', '新第二条'], scene: '不应写入' };
    await p.reroll(who, old[1].id);
    assert.equal(requests.length, 3);
    const last = requests.at(-1);
    for (const s of ['第一条输入', '第二条输入', '前一轮要保留']) assert.equal(last.split(s).length, 2);
    assert.doesNotMatch(last, /原第|下一轮待发|输入到一半/);
    assert.equal(c.chat.length, 2);
    assert.deepEqual(history().slice(0, -2), input);
    assert.deepEqual(
        history()
            .slice(-2)
            .map((e) => e.text),
        c.reply.messages,
    );
    assert.deepEqual(p.db.stars, []);
    assert.equal(p.draft(who).text, '输入到一半');
    assert.deepEqual(p.draft(who).queue, [{ text: '下一轮待发' }]);
    assert.ok(!p.timeline.stream.some((e) => e.target === old[1].id));
    const prompt = structuredClone(c.chat);
    p.intercept(prompt, 0, 'normal');
    assert.match(prompt.map((m) => m.mes).join(''), /新第一条/);
    assert.doesNotMatch(JSON.stringify(prompt), /原第/);
    p.attach();
    c.reply = { messages: ['再来一版'] };
    await p.reroll(who);
    assert.deepEqual(
        history().map((e) => e.text),
        [...input.map((e) => e.text), '再来一版'],
    );
});

test('失败、拒绝空回复、连续点击、切换存档或剧情变化均不提前删除原轮', async (t) => {
    const { p, c, notices, history } = fixture();
    p.stage(who, '你在哪');
    c.reply = { messages: ['还在路上'] };
    await p.send(who);
    const original = structuredClone(p.db.turns);
    for (const raw of ['not-json', '{"messages":[],"scene":"忽略"}', '{"messages":["[领取] 1"]}']) {
        c.generateQuietPrompt = async () => raw;
        await p.reroll(who);
        assert.deepEqual(p.db.turns, original);
        assert.match(notices.at(-2)[1], /原回复已保留/);
    }
    let resolve;
    c.generateQuietPrompt = t.mock.fn(() => new Promise((r) => (resolve = r)));
    const first = p.reroll(who);
    assert.equal(history().at(-1).text, '还在路上');
    await p.reroll(who);
    assert.equal(c.generateQuietPrompt.mock.callCount(), 1);
    c.chat.push(row('新楼', 1));
    p.sync(1, true);
    resolve('{"messages":["迟到"]}');
    await first;
    assert.deepEqual(p.db.turns, original);
    const another = p.reroll(who);
    const previous = c.chatMetadata;
    c.chatId = 'changed';
    c.chatMetadata = {};
    p.attach();
    resolve('{"messages":["不能串窗"]}');
    await another;
    assert.deepEqual(previous.jijiIPhone.turns, original);
    assert.deepEqual(history(), []);
});

test('已收款、朋友圈照片和订单不重复执行，不得把正文来信当成在线回复', async () => {
    const { p, c, history } = fixture();
    p.stage(who, packet('red', 1000, '请喝咖啡'));
    c.reply = {
        messages: ['[领取] 1', '[转账] ¥20.00', '[图片] 机场自拍', '收到啦'],
        moment: { text: '落地了', image: 'last' },
        apps: [{ type: 'food', store: '早茶', title: '虾饺', price: 25, status: '已下单' }],
    };
    await p.send(who);
    const transfer = history().find((e) => e.format === 'transfer');
    p.change(who, transfer.id, 'accept');
    const balance = wallet(p).balance;
    const order = p.world.orders('food')[0].id;
    c.reply = {
        messages: ['[领取] 1', '[转账] ¥20.00', '换一条回复'],
        moment: { text: '另一条' },
        apps: [{ type: 'food', title: '新的', price: 50, status: '已下单' }],
    };
    await p.reroll(who);
    assert.equal(history().at(-1).text, '换一条回复');
    assert.equal(wallet(p).balance, balance);
    assert.equal(history().filter((e) => e.format === 'transfer').length, 1);
    assert.deepEqual(
        p.world.orders('food').map((e) => e.id),
        [order],
    );
    assert.deepEqual(
        [...p.timeline.moments.values()].map((e) => [e.text, e.note]),
        [['落地了', '机场自拍']],
    );
    c.chat.push(row('<!--JJPHONE {"type":"msg","from":"沈砚","text":"来自正文"}-->', 1));
    p.sync(1, true);
    assert.equal(replyTurn(p, who), undefined);
});

test('独立接口按原始输入重生成，不把上一版交给聊天模型或世界书', async (t) => {
    const { p, c, history } = fixture();
    c.reply = { messages: ['旧版内容'] };
    p.stage(who, '具体消息内容');
    await p.send(who);
    const scans = [];
    c.maxContext = 8192;
    c.getRequestHeaders = () => ({});
    c.getWorldInfoPrompt = async (input) => {
        scans.push(input);
        return { worldInfoString: '资料' };
    };
    saveApi(p, { mode: 'custom', url: 'https://example.test/v1', model: 'model', noKey: true });
    const requests = [];
    t.mock.method(globalThis, 'fetch', async (url, options) => {
        requests.push(options.body);
        return Response.json({ choices: [{ message: { content: '{"messages":["新版内容"]}' } }] });
    });
    await p.reroll(who);
    assert.equal(history().at(-1).text, '新版内容');
    assert.equal(requests.length, 1);
    assert.equal(scans.length, 1);
    for (const data of [requests[0], JSON.stringify(scans)]) {
        assert.match(data, /具体消息内容/);
        assert.doesNotMatch(data, /旧版内容/);
    }
});
