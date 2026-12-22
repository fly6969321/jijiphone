import test from 'node:test';
import assert from 'node:assert/strict';
import { Phone } from '../phone.js';
import { dialogue } from '../chat-view.js';
import { view } from '../views.js';
import { wallet } from '../ledger.js';
import { conversationContext } from '../context.js';
import { parseEvents, keyOf } from '../engine.js';
import { packet } from '../messages.js';

const tag = (value) => '<!--JJPHONE ' + JSON.stringify(value) + '-->';
const messages = [{ type: 'msg', from: '角色', text: '到家告诉我。' }, { type: 'msg', from: '角色', text: '注意安全。' }];
const transfer = { type: 'transfer', from: '用户', to: '角色', amount: 50 };
const scene = [
    '车内很安静，手机屏幕上随即跳出好友通过与一笔五十元的转账提示。',
    '你下了车。车门关上了。',
    '他没有立刻让司机开车，视线缓缓落回掌中的手机屏幕。',
    '对话框里只有一枚橙色的转账气泡。',
    '五十块钱，小事而已。',
    '手指停了一瞬，没有退还，轻轻一点，把那笔小小的车费收进了账。',
    '他敲下两行字，按下发送。',
].join('\n');
function fixture() {
    const alerts = [], calls = [];
    const ctx = {
        name1: '小迟', name2: '沈砚', chatId: 'a', chat: [], chatMetadata: {}, extensionSettings: {},
        setExtensionPrompt: (_, text) => { ctx.extension = text; },
        generateQuietPrompt: async ({ quietPrompt }) => {
            calls.push(quietPrompt);
            return JSON.stringify(ctx.reply);
        },
    };
    const p = new Phone(() => ctx, (kind, item) => { if (kind === 'incoming') alerts.push(item); });
    const add = (mes, user = false) => {
        const n = ctx.chat.length;
        ctx.chat.push({ name: user ? p.me : p.main, is_user: user, mes, send_date: 'floor' + n });
        p.sync(n, !user);
    };
    const story = () => {
        const rows = structuredClone(ctx.chat);
        p.intercept(rows, 8192, 'normal');
        return rows.map((m) => m.mes).join('\n');
    };
    return { p, alerts, calls, ctx, add, story, chat: () => dialogue({ p, who: p.main }, '') };
}

for (const previous of ['', '我刚刚转给男主50块', '我扫了他的微信二维码，通过了他的好友申请，给他转了五十元。']) {
    test('好友通过和收款分散在多段，先显示系统提示、转账和回执，再显示两条未读。上一楼 ' + previous, () => {
        const { p, ctx, add, alerts, calls, chat, story } = fixture();
        if (previous) add(previous, true);
        add(scene + tag(messages));
        assert.equal(p.needsVerification(p.main), false);
        assert.ok(p.timeline.friends.get(p.main)?.accepted);
        assert.deepEqual(alerts.map((e) => e.text), messages.map((m) => m.text));
        assert.equal(p.unbox().length, 2);
        assert.equal(p.history(p.main).length, 3);
        const [payment, first, second] = p.history(p.main);
        assert.equal(first.id, keyOf(ctx.chat.at(-1)) + '-0');
        assert.equal(second.id, keyOf(ctx.chat.at(-1)) + '-1');
        assert.deepEqual([payment.from, payment.to, payment.cents, payment.receipt], [p.me, p.main, 5000, 'accept']);
        assert.equal(wallet(p).spent, 5000);
        assert.equal(wallet(p).rows.length, 1);
        assert.equal(p.change(p.main, payment.id, 'accept'), false);
        assert.match(chat(), /你已添加了沈砚[^]*brow out[^]*¥50\.00[^]*对方已收款[^]*cash-receipt[^]*已收款[^]*到家告诉我[^]*注意安全/);
        assert.equal(chat().match(/现在可以开始聊天/g).length, 1);
        assert.equal(chat().match(/cash-receipt/g).length, 1);
        assert.equal(story().match(/已领取小迟的转账/g).length, 1);
        assert.deepEqual(calls, []);
        p.attach();
        assert.equal(wallet(p).spent, 5000);
        assert.equal(p.unbox().length, 0);
        assert.ok(p.deleteMessage(p.main, payment.id));
        p.attach();
        assert.equal(wallet(p).spent, 5000);
        assert.doesNotMatch(chat(), /cash-receipt|¥50/);
        ctx.chat.at(-1).mes = '他放下了手机。';
        p.sync();
        assert.equal(wallet(p).spent, 0);
        ctx.chat.at(-1).mes = scene + tag(messages);
        p.attach();
        assert.equal(wallet(p).spent, 5000);
        assert.equal(p.history(p.main).length, 2);
    });
}

test('同一笔注释、转账通知和文字合并，保留备注，重置后不补回', () => {
    const { p, add, chat } = fixture();
    add(scene + tag([...messages, { ...transfer, note: '车费' }, { type: 'friendAccepted', from: '角色' }]));
    assert.equal(wallet(p).spent, 5000);
    assert.match(chat(), /你已添加了沈砚[^]*车费[^]*已收款[^]*到家告诉我/);
    assert.equal(wallet(p).rows.length, 1);
    assert.ok(p.restart(p.serial));
    assert.equal(wallet(p).rows.length, 0);
    assert.equal(p.timeline.friends.size, 0);
});

test('好友待验证时只扫码无效，玩家完成验证后同楼转账，当前分支可退回', () => {
    const { add, p, ctx, chat } = fixture();
    add(tag({ type: 'friendRequest', from: '角色' }));
    add('我扫了他的微信二维码。', true);
    add(tag({ type: 'friendAccepted', from: '角色' }));
    assert.ok(p.needsVerification(p.main));
    add('我通过了他的好友申请，给他转了五十块钱。', true);
    assert.ok(!p.needsVerification(p.main));
    assert.equal(wallet(p).spent, 0);
    assert.match(chat(), /现在可以开始聊天[^]*¥50/);
    add('他退回了你的转账。');
    assert.match(chat(), /沈砚退回了你的转账/);
    assert.equal(wallet(p).spent, 0);
    ctx.chat.splice(-2);
    p.sync();
    assert.ok(p.needsVerification(p.main));
    assert.equal(wallet(p).rows.length, 0);
});

test('正文接微信可处理上一轮的转账，编号只给收款人，不能重复处理', async () => {
    const { p, add, ctx, calls, story } = fixture();
    add('我在微信上给他转了 50.20 元。', true);
    const [payment] = wallet(p).rows;
    story();
    assert.ok(ctx.extension.includes(payment.id));
    ctx.reply = { messages: ['[领取] ' + payment.id, '好的。'] };
    p.stage('小鱼', '在吗');
    await p.send('小鱼');
    assert.ok(!calls[0].includes(payment.id));
    assert.equal(wallet(p).spent, 0);
    ctx.reply = { messages: ['[领取] ' + payment.id, '[退回] ' + payment.id, '[领取] 1', '收到了。'] };
    p.stage(p.main, packet('red', 100, '好运'));
    await p.send(p.main);
    assert.ok(calls[1].includes(payment.id));
    assert.equal(wallet(p).spent, 5120);
    story();
    assert.ok(!ctx.extension.includes(payment.id));
    assert.equal(calls.length, 2);
});

test('同额多笔不猜收款对象，剧情可按编号收退，不能代替玩家收钱', () => {
    const { add, p } = fixture();
    add('我给他转了五十块。我又给他转了50块。', true);
    const [a, b] = wallet(p).rows;
    assert.ok(a && b && a.id !== b.id);
    add('他收下了那笔转账。');
    assert.equal(wallet(p).spent, 0);
    const receipt = (target, from = '角色', op = 'accept') => ({ type: 'receipt', target, op, from });
    add(tag([receipt(a.id, '小鱼'), receipt(b.id), receipt(b.id, '角色', 'refund')]));
    assert.equal(wallet(p).spent, 5000);
    assert.equal(p.timeline.payments.get(a.id).receipt, undefined);
    add('沈砚给你发了一个八十八元红包。');
    const [red] = wallet(p).rows;
    add(tag(receipt(red.id, '用户')));
    assert.equal(wallet(p).income, 0);
    assert.ok(p.change(p.main, red.id, 'accept'));
    assert.equal(wallet(p).income, 8800);
});

test('旁观与只读内容留在对应页面，不代发、不入账、不产生多余通知', () => {
    const { p, add, story } = fixture();
    add('我给他发了条短信：“到啦”。我在备忘录里写下了：“周日去看展”。', true);
    add('你给沈砚发了条短信：“到啦”。' + tag([
        { type: 'transfer', from: '角色', amount: 80, action: '查看' },
        { type: 'screen', app: '微信', title: '朋友的屏幕', text: '只给读者看', notify: true },
    ]));
    assert.equal(p.unbox().length, 0);
    assert.equal(wallet(p).rows.length, 0);
    assert.equal(p.history(p.main).length, 0);
    assert.equal(p.timeline.stream.filter((e) => e.channel === '短信').length, 1);
    assert.match(view({ p, route: 'smsThread', smsWho: p.main }), /outgoing[^]*到啦/);
    assert.match(view({ p, route: 'records', channel: '备忘录' }), /周日去看展/);
    assert.match(view({ p, route: 'records', channel: '屏幕记录' }), /只给读者看[^]*¥80/);
    assert.doesNotMatch(story() + conversationContext(p, p.main), /只给读者看|¥80/);
});

test('不从计划、回忆、闲聊、金额不明、其他收付款和隐藏段落补造微信事件', () => {
    for (const mes of [
        '我打算给他转50块。', '我没有给他转了50元。', '我给他转了50元吗？', '我给他转了0.001元。',
        '我转给他-5块。', '我转给他50块钱买花怎么样？', '我给他转了50元现金。', '我扫了他的收款码。',
        '我用支付宝给他转了50元。', '我给他发了一个红包。', '我想起上次给他转了50块。', '车费五十元。',
        '我说：“我给他转了50块。”', '<thinking>我给他转了50元。</thinking>', 'image###我转给他50块###',
        '小鱼给阿江转了50元。', '你没有通过他的好友申请。', '你扫了他的二维码。', '他在看以前的转账记录。',
        '他收到一笔五十元的转账提示。你下车了。', '截图里显示好友通过与一笔五十元的转账提示。',
    ]) {
        for (const is_user of [true, false]) assert.deepEqual(parseEvents({ mes, is_user }, '小迟', '沈砚'), [], mes);
    }
});

const separated = [
    '你推门离开，他低头看向手机屏幕。',
    '对话框刚刚建立，里面只有一笔橘色转账。五十元整。',
    '街上的灯亮了。他笑了一下。',
    '他没点退回，随手收下了这笔“车费”。',
    '车子拐过街角，你手机上跳出了两条崭新的消息提示。',
].join('\n\n');

for (const previous of ['', '我刚刚转给男主50块']) {
    test('金额另起一句且收款跨段，正文私聊复用同一笔账，后续消息另行定位 ' + previous, () => {
        const { p, add, alerts, ctx } = fixture();
        if (previous) add(previous, true);
        add(separated + tag(messages));
        const [payment, received] = p.timeline.scenes;
        assert.equal(p.timeline.scenes.length, 2);
        assert.equal(payment.who, p.main);
        assert.equal(payment.ix, ctx.chat.length - 1);
        assert.equal(payment.event.format, 'transfer');
        assert.equal(payment.event.friend, true);
        assert.equal(received.event.anchor, '跳出了两条崭新的消息提示');
        assert.equal(received.items.length, 2);
        assert.ok(!payment.through.has(received.items[0].id));
        assert.equal(p.timeline.currentIds.size, 0);
        assert.equal(p.timeline.payments.size, 1);
        assert.equal(wallet(p).spent, 5000);
        assert.equal(p.history(p.main)[0].receipt, 'accept');
        assert.equal(alerts.length, 2);
        p.sync();
        assert.equal(p.timeline.payments.size, 1);
        assert.equal(wallet(p).spent, 5000);
    });
}

test('不得从旧图、他人转账、未完成的操作、已有待验证申请补建私聊', () => {
    for (const text of [
        separated.replace('对话框', '截图里的对话框'),
        separated.replace('橘色转账', '来自别人的橘色转账'),
        separated.replace('随手收下', '准备收下'),
        separated.replace('五十元整', '五十元六角'),
        separated.replace('五十元整', '五十元整，另有一笔橙色转账。九十元整'),
    ]) {
        const { p, add } = fixture();
        add(text);
        assert.equal(p.timeline.payments.size, 0, text);
        assert.equal(p.timeline.scenes.length, 0, text);
    }
    const { p, add } = fixture();
    add(tag({ type: 'friendRequest', from: '角色' }));
    add(separated + tag(messages));
    assert.ok(p.needsVerification(p.main));
    assert.equal(p.history(p.main).length, 0);
    assert.deepEqual(p.timeline.scenes.map((s) => s.route), ['newFriends']);
    assert.equal(p.timeline.scenes.some((s) => s.who), false);
});

test('不同联系人的私聊分开，连续气泡合并，明确的段落位置优先，后台微信不插入正文', async () => {
    const { p, add, ctx } = fixture();
    add('手机响过一次。\n小雨发来微信。\n电梯门开了。' + tag([
        { ...messages[0], anchor: '手机响过一次' }, messages[1],
        { from: '小雨', text: '到了。', anchor: '小雨发来微信' },
        { from: '角色', text: '抬头。', anchor: '电梯门开了' },
    ]));
    const describe = () => p.timeline.scenes.map((s) => [s.who, s.event.anchor, s.items.length]);
    const expected = [[p.main, '手机响过一次', 2], ['小雨', '小雨发来微信', 1], [p.main, '电梯门开了', 1]];
    assert.deepEqual(describe(), expected);
    p.stage(p.main, '在楼下。');
    ctx.reply = { messages: ['来了。'] };
    await p.send(p.main);
    assert.deepEqual(describe(), expected);
    assert.equal(p.history(p.main).at(-1).text, '来了。');
});
