import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Phone } from '../phone.js';
import { wallet } from '../ledger.js';
import { parseEvents, parseReply } from '../engine.js';
import { recentPhone } from '../context.js';
import { view } from '../views.js';
import { storyPrompt } from '../online-rules.js';
import { pendingPayments } from '../story-payments.js';

const tag = (data) => '<!--JJPHONE ' + JSON.stringify(data) + '-->';
const peer = '沈砚';
const other = '小满';
const event = (type, text, from = peer) => ({ type, from, text });
const msg = (text, from) => event('msg', text, from);
const history = (p) => p.history(peer).map((e) => e.text);
function fixture() {
    const replies = [], prompts = [], alerts = [];
    const c = {
        name1: '小迟', name2: peer, chatId: 'A', chatMetadata: {}, extensionSettings: {},
        chat: [{ name: peer, mes: '天黑了。', send_date: 's0' }],
        generateQuietPrompt: async ({ quietPrompt }) => {
            prompts.push(quietPrompt);
            return JSON.stringify(replies.shift() ?? { messages: ['好的'] });
        },
    };
    const p = new Phone(() => c, (type, data) => {
        if (type === 'incoming') alerts.push(data);
    });
    function add(...events) {
        const index = c.chat.length;
        c.chat.push({ name: peer, mes: events.map(tag).join('\n'), send_date: 's' + index });
        p.sync(index, true);
    }
    const render = (route) => view({ p, route, who: peer });
    return { p, c, add, render, replies, prompts, alerts };
}

test('删除移出通讯录，旧记录、已结算账单和酒馆楼层都保留，加回后不补发', async () => {
    const { p, c, add, render, alerts, prompts } = fixture();
    add(msg('等你'), { type: 'transfer', from: peer, amount: 8, note: '车费' }, msg('你好', other));
    const id = p.history(peer)[1].id;
    assert.ok(p.change(peer, id, 'accept'));
    assert.ok(p.stage(peer, '不能送出的旧草稿'));
    p.draft(other).text = '另一个窗口的草稿';
    p.prepareStoryBatch('normal', {}, '正文');
    const before = JSON.stringify(c.chat);
    assert.ok(p.manageFriend(peer, 'delete'));
    assert.equal(JSON.stringify(c.chat), before);
    assert.equal(wallet(p).balance, 800);
    assert.equal(p.storyBatch, null);
    assert.equal(p.draft(peer).queue.length, 0);
    assert.equal(p.draft(other).text, '另一个窗口的草稿');
    assert.deepEqual(p.contacts(true), [other]);
    assert.match(render('people'), /已删除的好友/);
    assert.doesNotMatch(render('chat'), /id="draft"|等你/);
    assert.ok(!p.timeline.scenes.some((s) => s.who === peer));
    assert.equal(p.stage(peer, '不发送'), false);
    await p.send(peer);
    assert.equal(prompts.length, 0);
    alerts.length = 0;
    add(msg('丢弃'), event('friendAccepted'), msg('别的联系人', other));
    assert.deepEqual(alerts.map((e) => e.from), [other]);
    p.attach();
    assert.ok(p.relation(peer).deleted);
    assert.ok(p.manageFriend(peer, 'restore'));
    assert.equal(p.relation(peer), undefined);
    assert.ok(p.timeline.scenes.some((s) => s.who === peer));
    assert.deepEqual(history(p), ['等你', p.timeline.messages.get(id).text]);
    assert.equal(p.timeline.messages.get(id).receipt, 'accept');
    assert.ok(p.stage(peer, '继续聊天'));
    await p.send(peer);
    assert.equal(history(p).at(-1), '好的');
    assert.equal(wallet(p).balance, 800);
});

test('删除后允许重新验证，旧验证和错误的通过标记不能代替本人操作', () => {
    const { p, add } = fixture();
    add(event('friendRequest', '我到了'));
    const first = p.timeline.friends.get(peer).id;
    assert.equal(p.acceptFriend(first), peer);
    add(msg('第一段'));
    assert.ok(p.manageFriend(peer, 'delete'));
    add(event('friendRequest', '加回来吧'), msg('不能抢先发送'));
    assert.ok(p.needsVerification(peer));
    assert.equal(p.acceptFriend(first), false);
    assert.equal(p.addContact(peer), false);
    assert.equal(p.manageFriend(peer, 'restore'), false);
    add(event('friendAccepted'));
    assert.ok(p.needsVerification(peer));
    assert.equal(p.acceptFriend(p.timeline.friends.get(peer).id), peer);
    add(msg('第二段'));
    assert.deepEqual(history(p), ['第一段', '第二段']);
    assert.ok(p.canMessage(peer));
});

test('互相拉黑必须分别解除，待发、转账、朋友圈和手机注释都不能绕过', async () => {
    const { p, add, alerts, render, prompts } = fixture();
    add(msg('老消息'), { type: 'red', from: peer, amount: 6 }, event('moment', '已发布的动态'));
    const red = p.history(peer).at(-1);
    const post = [...p.timeline.moments.values()][0];
    p.stage(peer, '不随正文自动发出');
    assert.ok(p.manageFriend(peer, 'block'));
    assert.equal(p.draft(peer).withStory, false);
    assert.equal(p.addContact(peer), false);
    assert.equal(p.change(peer, red.id, 'accept'), false);
    assert.equal(p.social('like', '', post), false);
    assert.doesNotMatch(render('moments'), /已发布的动态/);
    alerts.length = 0;
    add(msg('漏网消息'), event('friendRequest'), event('friendAccepted'), event('moment', '漏网动态'),
        event('friendBlock'), event('sms', '这条短信正常'));
    assert.ok(p.timeline.stream.some((e) => e.channel === '短信'));
    assert.ok(alerts.every((e) => e.channel === '短信'));
    assert.deepEqual(p.relation(peer), { blocked: true, blockedMe: true });
    assert.ok(p.manageFriend(peer, 'unblock'));
    assert.deepEqual(p.relation(peer), { blockedMe: true });
    assert.equal(p.manageFriend(peer, 'unblock'), false);
    assert.ok(p.contacts(true).includes(peer));
    assert.ok(!p.contacts().includes(peer));
    assert.match(render('chat'), /对方已将你加入黑名单/);
    assert.doesNotMatch(render('chat'), /id="draft"/);
    await p.send(peer);
    assert.equal(prompts.length, 0);
    add(msg('解除前'), event('friendUnblock'), msg('解除后'));
    assert.deepEqual(history(p), ['老消息', red.text, '解除后']);
    assert.ok(p.canMessage(peer));
    assert.match(render('moments'), /已发布的动态/);
    assert.doesNotMatch(render('moments'), /漏网动态/);
    p.prepareStoryBatch('normal', {}, '正文');
    assert.equal(p.storyBatch, null);
});

test('对方删好友后可发申请，申请只给对应联系人，按对方拒绝或同意恢复聊天', () => {
    const { p, add, render } = fixture();
    add(msg('再见'), event('friendDelete'), msg('没有送达'));
    assert.deepEqual(history(p), ['再见']);
    assert.ok(!p.canMessage(peer));
    assert.match(render('chat'), /发送好友申请/);
    assert.equal(p.addContact(peer), false);
    add(event('friendAccepted'));
    assert.ok(!p.canMessage(peer));
    assert.ok(p.manageFriend(peer, 'request', '书店碰头'));
    assert.ok(!p.manageFriend(peer, 'request', '重复申请'));
    assert.match(storyPrompt(p, p.me, null, '', p.timeline, new Set()), /书店碰头/);
    assert.ok(recentPhone(p, peer).some((r) => r.text.includes('书店碰头')));
    assert.ok(!recentPhone(p, other).some((r) => r.text.includes('书店碰头')));
    add(event('friendDeclined'), event('friendAccepted'));
    assert.deepEqual(p.relation(peer), { deletedMe: true });
    assert.ok(p.manageFriend(peer, 'request'));
    add(event('friendAccepted'), msg('好久不见'));
    assert.deepEqual(history(p), ['再见', '好久不见']);
    assert.ok(p.canMessage(peer));
    assert.match(render('chat'), /对方已通过你的好友申请/);
});

test('仅处理对方向本人的明确操作，单纯提到和查看屏幕不会执行', () => {
    const parse = (mes, is_user = false) => parseEvents({ name: peer, mes, is_user }, '小迟', peer)
        .filter((e) => e.kind === 'relationship');
    const action = event('friendBlock');
    assert.equal(parse('他威胁道：“我要拉黑你。”' + tag(msg('拉黑你'))).length, 0);
    for (const changes of [{ from: '{{user}}' }, { from: '' }, { to: other }, { device: other },
        { owner: other }, { action: 'browse' }, { from: '我' }, { from: '你' }])
        assert.equal(parse(tag({ ...action, ...changes })).length, 0);
    assert.equal(parse(tag(action), true).length, 0);
    assert.equal(parse(tag({ ...action, device: 'char' }))[0].op, 'block');
    assert.equal(parseReply('{"messages":[],"friendAction":"unblock"}'), null);
});

test('微信独立回复支持最后一句后拉黑或无气泡删除，关系随当前剧情与窗口隔离', async () => {
    for (const op of ['block', 'delete']) {
        const { p, c, replies, prompts, add } = fixture();
        replies.push({ messages: op === 'block' ? ['到此为止'] : [], friendAction: op });
        p.stage(peer, '在吗');
        await p.send(peer);
        assert.match(prompts[0], /friendAction/);
        assert.deepEqual(history(p), op === 'block' ? ['在吗', '到此为止'] : ['在吗']);
        assert.ok(!p.canMessage(peer));
        assert.ok(p.canMessage(other));
        const metadata = c.chatMetadata;
        c.chatId = 'B';
        assert.equal(p.manageFriend(peer, 'delete'), false);
        c.chatMetadata = {};
        p.attach();
        assert.ok(p.canMessage(peer));
        c.chatId = 'A';
        c.chatMetadata = metadata;
        p.attach();
        assert.ok(!p.canMessage(peer));
        if (op === 'block') {
            add(event('friendUnblock'));
            assert.ok(p.canMessage(peer));
            c.chat.pop();
            p.sync();
            assert.ok(!p.canMessage(peer));
        }
    }
});

test('对方删除后又拉黑，解除拉黑不等于复原好友关系，重抽和重置按分支生效', () => {
    const { p, c, add } = fixture();
    add(msg('消息'), event('friendDelete'), event('friendBlock'), event('friendUnblock'));
    assert.deepEqual(p.relation(peer), { deletedMe: true });
    const prior = c.chat.at(-1).mes;
    c.chat.at(-1).mes = '这次没有删除。';
    p.sync();
    assert.ok(p.canMessage(peer));
    c.chat.at(-1).mes = prior;
    p.sync();
    assert.deepEqual(p.relation(peer), { deletedMe: true });
    assert.ok(p.restart(p.serial));
    assert.ok(p.canMessage(peer));
    assert.ok(!p.history(peer).length);
    assert.deepEqual(pendingPayments(p.timeline, p.me), []);
});

test('只验证过的配角重新添加后仍在通讯录，另一个好友的免打扰和聊天不被重置', () => {
    const { p, add, c } = fixture();
    add(event('friendRequest', '你好', other), msg('正常私聊'));
    assert.equal(p.acceptFriend(p.timeline.friends.get(other).id), other);
    p.profile(peer, true).muted = true;
    assert.ok(p.manageFriend(other, 'delete'));
    assert.ok(!p.contacts().includes(other));
    assert.ok(p.manageFriend(other, 'restore'));
    c.chatMetadata = structuredClone(c.chatMetadata);
    p.attach();
    assert.ok(p.contacts().includes(other));
    assert.equal(p.profile(peer).muted, true);
    assert.deepEqual(history(p), ['正常私聊']);
    assert.ok(p.canMessage(other));
});

test('拉黑期间不提醒收款，解除后可继续处理旧账，不能借名片或申请越过对方设置', async () => {
    const { p, add, replies } = fixture();
    p.stage(peer, {format:'transfer', text:'[转账] ¥3.20', cents:320});
    replies.push({messages:['一会儿收']});
    await p.send(peer);
    const id = p.history(peer)[0].id;
    assert.equal(pendingPayments(p.timeline, p.me).length, 1);
    add(event('friendBlock'), {type:'receipt', from:peer, op:'accept', target:id});
    assert.equal(pendingPayments(p.timeline, p.me).length, 0);
    assert.equal(wallet(p).balance, 0);
    assert.ok(p.manageFriend(peer, 'delete'));
    assert.equal(p.addContact(peer), false);
    assert.ok(p.manageFriend(peer, 'restore'));
    assert.ok(p.relation(peer).blockedMe);
    assert.equal(p.manageFriend(peer, 'request'), false);
    add(event('friendUnblock'), {type:'receipt', from:peer, op:'accept', target:id});
    assert.equal(wallet(p).balance, -320);
});

test('旧弹窗、切换人设和更换存档的操作不落到新窗口', () => {
    const { p, c } = fixture();
    const at = p.timeline.last;
    c.chat.push({ name: peer, mes: '另一段剧情。', send_date: 's1' });
    assert.equal(p.manageFriend(peer, 'delete', '', at), false);
    c.name1 = '小满';
    assert.equal(p.manageFriend(peer, 'block'), false);
    c.name1 = p.me;
    c.chatMetadata = { jijiIPhone: structuredClone(p.db) };
    assert.equal(p.manageFriend(peer, 'delete'), false);
    assert.ok(!p.timeline.relations.size);
    assert.ok(!c.chatMetadata.jijiIPhone.turns.length);
});
