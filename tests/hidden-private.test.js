import test from 'node:test';
import assert from 'node:assert/strict';
import { Phone } from '../phone.js';
import { view } from '../views.js';
import { wallet } from '../ledger.js';
import { saveApi } from '../api.js';
import { recentPhone, recentStory, conversationContext } from '../context.js';

const marker = (e) => '<!--JJPHONE ' + JSON.stringify(e) + '-->';
const msg = (text, from = '沈砚') => ({ type: 'msg', from, text });
const row = (id, ...events) => ({ name: '沈砚', is_user: false, is_system: false, send_date: 't' + id,
    mes: '他看了眼窗外。' + events.map(marker).join('\n') });
function fixture(chat) {
    const calls = [];
    const c = {
        name1: '小迟', name2: '沈砚', chatId: 'A', chatMetadata: {}, extensionSettings: {}, chat,
        setExtensionPrompt: (_, value) => { c.prompt = value; },
        generateQuietPrompt: async ({ quietPrompt }) => {
            calls.push(quietPrompt);
            return JSON.stringify({ messages: ['好，门口见。'] });
        },
    };
    const p = new Phone(() => c);
    const reload = () => {
        c.chat = JSON.parse(JSON.stringify(c.chat));
        c.chatMetadata = JSON.parse(JSON.stringify(c.chatMetadata));
        p.attach();
    };
    const render = (route = 'chat', who = p.main) => view({ p, route, who });
    return { c, p, calls, reload, render };
}

test('隐藏好友申请和私聊来源楼，重载后原位续聊、收藏与查找都保留，取消隐藏不重复', async () => {
    const { c, p, calls, reload, render } = fixture([
        row(1, { type: 'moment', from: '沈砚', text: '旧动态' },
            { type: 'friendRequest', from: '沈砚', text: '旧验证内容' }),
    ]);
    const request = p.timeline.friends.get(p.main).id;
    assert.equal(p.acceptFriend(request), p.main);
    c.chat.push(row(2, { type: 'sms', from: '同学', text: '短信' }, msg('旧楼暗号')));
    p.sync();
    const first = p.history(p.main)[0].id;
    p.toggleStar(p.main, first);
    p.stage(p.main, '一会儿见');
    await p.send(p.main);
    const ids = p.history(p.main).map((e) => e.id);
    assert.equal(ids.length, 3);
    for (const m of c.chat) m.is_system = true;
    c.chat.push(row(3));
    p.sync();
    reload();
    assert.equal(p.timeline.friends.get(p.main).id, request);
    assert.ok(p.timeline.friends.get(p.main).accepted);
    assert.equal(p.acceptFriend(request), false);
    assert.deepEqual(p.history(p.main).map((e) => e.id), ids);
    assert.match(render(), /现在可以开始聊天[^]*旧楼暗号[^]*一会儿见[^]*门口见/);
    assert.match(render('list'), /门口见/);
    for (const page of ['stars', 'history']) assert.match(render(page), /旧楼暗号/);
    assert.equal(p.timeline.scenes.length, 0);
    assert.equal(p.timeline.moments.size, 0);
    assert.doesNotMatch(conversationContext(p, p.main), /旧楼暗号|旧验证内容|旧动态/);
    p.stage(p.main, '我到了');
    await p.send(p.main);
    assert.equal(calls.length, 2);
    assert.doesNotMatch(calls[1], /旧楼暗号|旧验证内容|旧动态/);
    assert.equal(p.history(p.main).length, 5);
    for (const m of c.chat) m.is_system = false;
    p.sync();
    assert.deepEqual(p.history(p.main).slice(0, 3).map((e) => e.id), ids);
    assert.equal(p.history(p.main).length, 5);
    assert.equal((render().match(/现在可以开始聊天/g) || []).length, 1);
});

test('长私聊全部供界面翻看，主楼和微信请求维持原条数，隐藏记录不进入提示词', () => {
    const rows = Array.from({ length: 260 }, (_, i) => ({
        ...row(i, msg((i < 200 ? '本地记录' : '公开记录') + i + '号')), is_system: i < 200,
    }));
    const saved = JSON.stringify(rows);
    const { c, p, render, reload } = fixture(rows);
    const story = () => {
        const out = structuredClone(c.chat.filter((m) => !m.is_system));
        p.intercept(out, 128000, 'normal');
        return out.map((m) => m.mes).join('\n') + c.prompt;
    };
    reload();
    assert.equal(p.history(p.main).length, 260);
    const screen = render();
    assert.equal((screen.match(/data-msg=/g) || []).length, 50);
    assert.match(screen, /公开记录210号[^]*公开记录259号/);
    assert.doesNotMatch(screen, /本地记录|公开记录209号/);
    assert.equal(p.history(p.main)[0].text, '本地记录0号');
    assert.equal(p.timeline.stream.length, 60);
    assert.equal(recentPhone(p, p.main).length, 48);
    assert.equal(recentStory(p).length, 12);
    assert.doesNotMatch(story(), /本地记录|公开记录211号/);
    assert.match(story(), /公开记录212号[^]*公开记录259号/);
    for (const [limit, count] of [[2, 2], [0, 60]]) {
        saveApi(p, { mode: 'main', phoneMessages: limit, storyFloors: 1 });
        assert.equal(recentPhone(p, p.main).length, count);
        assert.equal(recentStory(p).length, 1);
        assert.doesNotMatch(story() + conversationContext(p, p.main), /本地记录/);
        assert.equal((story().match(/公开记录\d+号/g) || []).length, count);
        assert.equal(p.history(p.main).length, 260);
    }
    assert.equal(JSON.stringify(c.chat), saved);
    assert.doesNotMatch(JSON.stringify(c.chatMetadata), /本地记录/);
});

test('隐藏私聊仍能收款、删除、保留撤回和语音状态，不弹通知，不混入其他应用或系统行', () => {
    const hidden = (id, ...events) => ({ ...row(id, ...events), is_system: true });
    const { c, p, render, reload } = fixture([
        hidden(1, msg('约在楼下', '南风'), msg('要删除的'), { type: 'transfer', amount: 52, from: '沈砚' }),
        hidden(2, { type: 'voice', from: '沈砚', text: '我在路上' }, msg('要撤回的'),
            { type: 'recall', from: '沈砚', targetText: '要撤回的' }),
        { ...hidden(3, msg('系统内容')), name: 'System' },
        { ...hidden(4, msg('工具内容')), extra: { type: 'tool' } },
        hidden(5, { type: 'group', title: '其他群聊', from: '沈砚', text: '群消息' }),
        row(6),
    ]);
    assert.ok(p.contacts().includes('南风'));
    assert.match(render('list'), /约在楼下/);
    assert.equal(p.unbox().length, 0);
    assert.equal(p.timeline.payments.size, 0);
    const [remove, transfer, voice, recall] = p.history(p.main);
    assert.ok(recall.recalled);
    assert.equal(p.change(p.main, transfer.id, 'accept'), true);
    assert.equal(p.change(p.main, voice.id, 'listen'), true);
    assert.ok(p.deleteMessage(p.main, remove.id));
    reload();
    assert.equal(p.timeline.messages.get(transfer.id).receipt, 'accept');
    assert.ok(p.timeline.messages.get(voice.id).played);
    assert.equal(wallet(p).income, 5200);
    assert.doesNotMatch(render(), /工具内容|系统内容|要删除的|要撤回的|约在楼下|群消息/);
    assert.deepEqual(recentPhone(p, p.main), []);
    c.chat[0].is_system = c.chat[1].is_system = false;
    p.sync();
    assert.equal(wallet(p).income, 5200);
    assert.equal(p.history(p.main).length, 3);
    assert.ok(!p.timeline.messages.has(remove.id));
});

test('照片、分享卡片、红包、位置、表情包在隐藏后保留原编号和配图，应用页面不重新推送', () => {
    const { c, p, reload, render } = fixture([row(1,
        { type: 'xhs', from: '异乡人', title: '海边的夜', text: '灯塔亮了', share: true, sender: '沈砚' },
        { type: 'photo', from: '沈砚', text: '机场廊桥' },
        { type: 'red', from: '沈砚', amount: 88 },
        { type: 'location', from: '沈砚', text: '机场门口' },
        { type: 'sticker', from: '沈砚', text: '晚安' })]);
    const history = p.history(p.main);
    assert.deepEqual(history.map((e) => e.format), ['share', 'photo', 'red', 'place', 'sticker']);
    const { id, owner, from, note } = history[1];
    p.db.drawn.push({ id, owner, from, note, url: '/user/files/jjphone-airport.jpg' });
    p.save();
    c.chat[0].is_system = true;
    reload();
    const current = p.history(p.main);
    assert.deepEqual(current.map((e) => e.id), history.map((e) => e.id));
    assert.equal(current[1].media, '/user/files/jjphone-airport.jpg');
    assert.match(render(), /海边的夜[^]*airport.jpg[^]*红包[^]*机场门口[^]*晚安/);
    assert.equal(p.timeline.stream.length, 0);
    assert.equal(p.timeline.scenes.length, 0);
    assert.equal(p.unbox().length, 0);
});

test('隐藏双方的旧正文仍能匹配后续的引用、撤回和收款，避免重复转账或向模型补发引用原文', () => {
    const user = (id, mes) => ({ ...row(id), is_user: true, name: '小迟', mes });
    const { p, c, reload, render } = fixture([
        row(1, { type: 'friendRequest', from: '沈砚', text: '你好' }),
        user(2, '我通过了他的好友申请，给他转了五十块钱。'),
        row(3, { type: 'transfer', from: '小迟', to: '沈砚', amount: 50, receipt: 'accept' }, msg('谢谢你。')),
        user(4, '我给他发了条微信：“明早六点。”'),
        { ...row(5), mes: '他发来微信：“楼下见。”' },
        row(6, { type: 'recall', from: '沈砚', targetText: '楼下见。' }, { ...msg('那我早点走。'), quoteText: '明早六点。' }),
    ]);
    const ids = p.history(p.main).map((e) => e.id);
    for (const i of [0, 1, 3, 4]) c.chat[i].is_system = true;
    reload();
    const history = p.history(p.main);
    assert.deepEqual(history.map((e) => e.id), ids);
    assert.equal(history.length, 5);
    assert.equal(history[4].quote, history[2].id);
    assert.ok(history[3].recalled);
    assert.equal(wallet(p).spent, 5000);
    assert.equal(wallet(p).rows.length, 1);
    assert.match(render(), /现在可以开始聊天[^]*谢谢你[^]*明早六点[^]*那我早点走/);
    assert.doesNotMatch(conversationContext(p, p.main), /明早六点|楼下见/);
});

test('隐藏是可逆的，换回复、切换聊天、删除和重置仍按来源隔离', () => {
    const first = row(1, msg('原消息'));
    const second = row(1, msg('备选消息'));
    const { c, p, reload } = fixture([{ ...first, is_system: true, swipes: [first.mes, second.mes] }]);
    const texts = () => p.history(p.main).map((e) => e.text);
    assert.deepEqual(texts(), ['原消息']);
    c.chat[0].mes = second.mes;
    p.sync();
    assert.deepEqual(texts(), ['备选消息']);
    const saved = c.chat.pop();
    p.sync();
    assert.deepEqual(texts(), []);
    Object.assign(c, { chatId: 'B', chat: [row(2, msg('另一聊天'))], chatMetadata: {} });
    reload();
    assert.deepEqual(texts(), ['另一聊天']);
    Object.assign(c, { chatId: 'A', chat: [saved], chatMetadata: {} });
    reload();
    assert.deepEqual(texts(), ['备选消息']);
    assert.ok(p.restart(p.serial));
    c.chat[0].mes = first.mes;
    c.chat[0].is_system = false;
    reload();
    assert.deepEqual(texts(), []);
});
