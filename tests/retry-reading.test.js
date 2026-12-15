import test from 'node:test';
import assert from 'node:assert/strict';
import { Phone } from '../phone.js';
import { view } from '../views.js';
import { replyTurn } from '../reroll.js';
import { card, packet } from '../messages.js';
import { newStories, ReadingPosition } from '../reading.js';
import { InlinePhone } from '../inline-phone.js';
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

test('只计入锚点之后已生成的角色正文，同文分楼，过滤仅有手机标记和生图的楼层', () => {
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
    const list = newStories(rows, 0, 6);
    assert.deepEqual(list, [
        { index: 3, preview: '同一段话。' },
        { index: 5, preview: '同一段话。' },
    ]);
    assert.deepEqual(newStories(rows, 5, 6), []);
    rows.length = 4;
    assert.deepEqual(newStories(rows, 0, 6), list.slice(0, 1));
});

test('连续二十楼只更新剧情条，主动点开才移到末楼并定位第一段新正文', (t) => {
    globalThis.matchMedia = () => ({ matches: true });
    t.after(() => delete globalThis.matchMedia);
    const { p, c } = fixture();
    const v = { p, route: 'chat', who, root: {}, paint: t.mock.fn() };
    const chat = {
        scrollTop: 120,
        getBoundingClientRect: () => ({ top: 20 }),
        scrollTo: t.mock.fn(),
        querySelectorAll: () =>
            c.chat.map((_, i) => ({
                closest: () => null,
                getAttribute: () => String(i),
                querySelector: () => ({
                    getClientRects: () => [{}],
                    getBoundingClientRect: () => ({ top: 500 * i }),
                }),
            })),
    };
    const inline = Object.assign(Object.create(InlinePhone.prototype), {
        v,
        chat,
        active: true,
        index: 0,
        position: new ReadingPosition(v),
        detach: t.mock.fn(),
        mount: t.mock.fn(() => true),
    });
    for (let i = 1; i <= 20; i++) {
        c.chat.push(row('新剧情' + i, i));
        inline.updateStories(i);
        inline.updateStories(i);
    }
    assert.equal(v.scene, '20 条新剧情');
    assert.equal(chat.scrollTo.mock.callCount(), 0);
    assert.equal(inline.mount.mock.callCount(), 0);
    inline.readStories();
    assert.deepEqual(inline.mount.mock.calls[0].arguments, [20, false]);
    assert.deepEqual(chat.scrollTo.mock.calls[0].arguments, [{ top: 592, behavior: 'instant' }]);
    assert.equal(v.scene, '');
    assert.equal(v.route, 'chat');
    assert.equal(v.who, who);
});

test('正文自动滚到底部时恢复手机位置，手动滑动后立即交回控制权', (t) => {
    const doc = new EventTarget(),
        chat = new EventTarget();
    globalThis.document = doc;
    globalThis.window = { scrollY: 0 };
    t.after(() => {
        delete globalThis.document;
        delete globalThis.window;
    });
    chat.scrollTop = 130;
    chat.getBoundingClientRect = () => ({ top: 30, bottom: 800 });
    chat.scrollTo = ({ top }) => {
        chat.scrollTop = top;
    };
    const host = {
        isConnected: true,
        getBoundingClientRect: () => ({ top: 320 - chat.scrollTop, bottom: 700 - chat.scrollTop }),
    };
    const pos = new ReadingPosition({
        device: { hidden: false },
        p: { current: () => true },
        inline: { active: true, chat },
        host,
        route: 'chat',
    });
    pos.begin();
    const focus = new Event('focus');
    const field = { id: 'send_textarea', blur: t.mock.fn() };
    Object.defineProperty(focus, 'target', { value: field });
    doc.dispatchEvent(focus);
    assert.equal(field.blur.mock.callCount(), 1);
    for (let i = 0; i < 20; i++) {
        chat.scrollTop = 500 + i;
        chat.dispatchEvent(new Event('scroll'));
        assert.equal(chat.scrollTop, 130);
    }
    doc.dispatchEvent(new Event('touchstart'));
    doc.dispatchEvent(focus);
    assert.equal(field.blur.mock.callCount(), 1);
    chat.scrollTop = 431;
    chat.dispatchEvent(new Event('scroll'));
    assert.equal(chat.scrollTop, 431);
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
