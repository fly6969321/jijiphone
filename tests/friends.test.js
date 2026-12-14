import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Phone } from '../phone.js';
import { parseEvents } from '../engine.js';
import { view, banner } from '../views.js';
import { conversationContext } from '../context.js';
import { storyPrompt } from '../online-rules.js';
import { waiting } from '../friends-view.js';
import { wallet } from '../wallet.js';

const marker = (data) => '<!--JJPHONE ' + JSON.stringify(data) + '-->';
const request = { type: 'friendRequest', from: '角色', text: '我是借你伞的人。' };
const msg = { type: 'msg', from: '角色', text: '在吗？' };
const row = (mes, n) => ({ name: '沈砚', mes, send_date: 't' + n });
function fixture() {
    const alerts = [],
        calls = [],
        prompts = [];
    const c = {
        chatId: 'one',
        chatMetadata: {},
        extensionSettings: {},
        name1: '小迟',
        name2: '沈砚',
        chat: [row('他们在码头遇见。', 0)],
        setExtensionPrompt: (key, s) => prompts.push(s),
        generateQuietPrompt: async ({ quietPrompt }) => {
            calls.push(quietPrompt);
            return JSON.stringify({ messages: ['到家说一声。'] });
        },
    };
    const p = new Phone(
        () => c,
        (type, e) => {
            if (type === 'incoming') alerts.push(e);
        },
    );
    const add = (mes) => {
        const n = c.chat.length;
        c.chat.push(row(mes, n));
        p.sync(n, true);
    };
    return { p, c, add, alerts, calls, prompts };
}

test('好友验证只响应明确的首次申请，识别角色、玩家名、附言，排除提议、已是好友和给其他人发申请', () => {
    const parse = (text, user = false) =>
        parseEvents({ ...row(text, 1), is_user: user }, '小迟', '沈砚').filter((e) => e.kind === 'friendRequest');
    for (const text of [
        '他第一次加了你的微信。',
        '沈砚给小迟发来一条好友申请。',
        '沈砚向你发出了微信好友申请。',
        '沈砚向你发起了好友申请。',
        '沈砚给你发来微信好友验证消息。',
        '沈砚添加了我的微信。',
        '你的微信里弹出了一条来自沈砚的好友申请。',
        '他在微信上申请添加你为好友。',
        '她给你发了一条微信好友申请。',
    ]) {
        assert.deepEqual(
            parse(text).map((e) => e.from),
            ['沈砚'],
            text,
        );
    }
    for (const text of [
        '他扫了你的微信二维码。',
        '要不要加微信？',
        '他准备向你发送好友申请。',
        '他说：“我加了你的微信。”',
        '他昨天向你发送了微信好友申请。',
        '他并未给你发来好友申请。',
        '你们已经是微信好友。',
        '沈砚向南风发送了微信好友申请。',
        '他发送了一条好友申请给小满。',
        '如果他加了你的微信就好了。',
        '你给沈砚发送了微信好友申请。',
    ]) {
        assert.deepEqual(parse(text), [], text);
    }
    assert.deepEqual(parse('我加了你的微信。', true), []);
    assert.deepEqual(parse(marker({ ...request, from: '{{user}}' })), []);
    assert.deepEqual(parse(marker({ ...request, to: '南风' })), []);
    const [e] = parse('南风给你发来一条微信好友申请，验证消息是“刚才坐你旁边的同学。”');
    assert.equal(e.from, '南风');
    assert.equal(e.text, '刚才坐你旁边的同学。');
    assert.equal(parse('他加了你的微信。' + marker(request)).length, 1);
});

test('申请通知与私聊分开，待验证时任何入口都不能发送、收款、共听或手动绕过验证', async () => {
    const { p, add, alerts, calls } = fixture();
    assert.ok(p.stage(p.main, '先存一条草稿'));
    add(marker([msg, request, { ...msg, text: '[转账] ¥20.00 请收款' }]));
    const [pending] = p.unbox();
    assert.equal(pending.kind, 'friendRequest');
    assert.equal(alerts.length, 1);
    assert.match(banner(pending, p), /请求添加你为微信好友/);
    assert.equal(p.needsVerification(p.main), true);
    assert.ok(!p.contacts().includes(p.main));
    assert.equal(p.stage(p.main, '发消息'), false);
    assert.equal(p.addContact(p.main), false);
    assert.equal(p.history(p.main).length, 0);
    assert.equal(wallet(p).rows.length, 0);
    assert.match(view({ p, route: 'people' }), /新的朋友/);
    assert.doesNotMatch(view({ p, who: p.main, route: 'chat' }), /id="draft"/);
    assert.equal(waiting(p), 1);
    assert.equal(p.unbox().length, 0);
    await p.send(p.main);
    assert.deepEqual(calls, []);
    assert.equal(p.draft(p.main).queue.length, 1);
    add(marker([request, { type: 'friendAccept', from: '角色' }, msg]));
    assert.equal(alerts.length, 1);
    assert.equal(p.history(p.main).length, 0);
    assert.ok(p.needsVerification(p.main));
    assert.ok(p.stage('南风', '不受影响'));
});

test('玩家通过后才出现聊天入口和系统提示，角色与正文知道已通过，旧消息不补发', async () => {
    const { p, c, add, calls, prompts } = fixture();
    add(marker(request));
    const [e] = p.unbox();
    p.intercept(structuredClone(c.chat), 12000, 'normal');
    assert.match(prompts.at(-1), /待验证.*沈砚/);
    assert.equal(p.acceptFriend(e.id), p.main);
    assert.equal(p.acceptFriend(e.id), false);
    assert.equal(calls.length, 0);
    assert.ok(p.contacts().includes(p.main));
    assert.equal(waiting(p), 0);
    assert.equal(p.unbox().length, 0);
    assert.match(view({ p, route: 'newFriends' }), /已添加/);
    assert.match(view({ p, route: 'chat', who: p.main }), /现在可以开始聊天/);
    assert.match(storyPrompt(p, p.me), /已经通过.*沈砚/);
    assert.match(conversationContext(p, p.main), /已通过.*微信好友申请/);
    assert.doesNotMatch(conversationContext(p, '南风'), /已通过|借你伞的人/);
    p.stage(p.main, '你好');
    await p.send(p.main);
    p.attach();
    assert.equal(calls.length, 1);
    assert.deepEqual(
        p.history(p.main).map((e) => e.text),
        ['你好', '到家说一声。'],
    );
    add(marker([request, msg]));
    assert.equal(p.history(p.main).at(-1).text, '在吗？');
    assert.equal(p.timeline.friends.size, 1);
    assert.equal(p.needsVerification(p.main), false);
    assert.deepEqual(
        p.unbox().map((x) => x.kind),
        ['msg', 'msg'],
    );
});

test('已有聊天、手动联系人和无申请的新角色卡不强制验证，其他申请各自独立', async () => {
    const { p, add } = fixture();
    assert.deepEqual(p.contacts(), [p.main]);
    assert.ok(p.stage(p.main, '我们本来就认识'));
    await p.send(p.main);
    p.addContact('阿明');
    add(
        marker([request, { ...request, from: '阿明' }, { ...request, from: '南风' }, { ...request, from: '小雨' }]),
    );
    assert.deepEqual([...p.timeline.friends.keys()], ['南风', '小雨']);
    assert.equal(waiting(p), 2);
    p.acceptFriend(p.timeline.friends.get('小雨').id);
    assert.equal(waiting(p), 1);
    assert.equal(p.needsVerification('南风'), true);
    assert.equal(p.needsVerification(p.main), false);
    assert.ok(p.contacts().includes('小雨'));
});

test('旧申请在切换分支后不能通过，验证与后续对话随来源恢复，重置移除验证资料', async () => {
    const { p, add, c } = fixture();
    add(marker(request));
    const saved = c.chat[1].mes;
    const id = p.timeline.friends.get(p.main).id;
    c.chat[1].mes = '重抽以后他们没有加微信。';
    assert.equal(p.acceptFriend(id), false);
    c.chat[1].mes = saved;
    p.sync();
    add('到了傍晚。');
    assert.ok(p.acceptFriend(id));
    add('天黑了。');
    p.stage(p.main, '在吗');
    await p.send(p.main);
    assert.equal(p.history(p.main).length, 2);
    c.chat[1].mes = '换条路离开。';
    p.sync();
    assert.equal(p.timeline.friends.size, 0);
    assert.equal(p.history(p.main).length, 0);
    c.chat[1].mes = saved;
    p.sync();
    assert.equal(p.history(p.main).length, 2);
    const later = c.chat[2].mes;
    c.chat[2].mes = '改了通过好友申请时的分支。';
    p.sync();
    assert.ok(p.needsVerification(p.main));
    assert.equal(p.history(p.main).length, 0);
    c.chat[2].mes = later;
    p.attach();
    assert.equal(p.history(p.main).length, 2);
    assert.ok(p.restart(p.serial));
    assert.equal(p.timeline.friends.size, 0);
    assert.equal(p.history(p.main).length, 0);
    add(marker(request));
    assert.ok(p.needsVerification(p.main));
});

test('旧版已确认的私聊不会因重新解析早期的加好友描写而消失，其他分支的对话不能解锁', async () => {
    const { p, c, add } = fixture();
    add('第二天。');
    p.stage(p.main, '旧版本已发送的消息');
    await p.send(p.main);
    c.chat[0].mes = '沈砚第一次加了你的微信。';
    p.attach();
    assert.equal(p.history(p.main).length, 2);
    assert.equal(p.needsVerification(p.main), false);
    c.chat[1].mes = '没有后续对话的分支。';
    p.sync();
    assert.equal(p.needsVerification(p.main), true);
    assert.equal(p.history(p.main).length, 0);
});
