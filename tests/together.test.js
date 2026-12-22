import test from 'node:test';
import assert from 'node:assert/strict';
import { Phone } from '../phone.js';
import { packet } from '../messages.js';
import { wallet } from '../ledger.js';

function setup() {
    const c = {
        name1: '小迟', name2: '沈砚', chatId: 'A', chatMetadata: {}, extensionSettings: {},
        chat: [{ name: '沈砚', mes: '下雨了。', send_date: 0 }],
        setExtensionPrompt: (_, s) => { c.instructions = s; },
        generateQuietPrompt: () => assert.fail('不应另发微信请求'),
    };
    const p = new Phone(() => c);
    const user = (mes = '我拉开车门。', notify = true) => {
        c.chat.push({ name: p.me, is_user: true, mes, send_date: 'u' + c.chat.length });
        if (notify) p.commitTogether(c.chat.length - 1);
        p.sync();
    };
    const start = () => p.prepareStoryBatch('normal', {}, '我拉开车门。');
    const prompt = (type = 'normal') => {
        const rows = structuredClone(c.chat);
        p.intercept(rows, 8192, type);
        return rows.at(-1).mes;
    };
    return { c, p, draft: p.draft(p.main), start, prompt, user };
}

test('一次发送后回正文，主模型一次读到当轮微信，未发送的字与其他会话不动', () => {
    const { p, c, draft, start, user, prompt } = setup();
    p.stage('小雨', '其他会话');
    p.stage(p.main, '谢谢。');
    p.stage(p.main, packet('transfer', 5000, '车费'));
    draft.text = '还没写完';
    p.prefs.api = { phoneMessages: 1 };
    assert.equal(p.history(p.main).length, 0);
    start();
    assert.equal(p.history(p.main).length, 0);
    user();
    p.commitTogether(1);
    assert.equal(c.chat.at(-1).mes, '我拉开车门。');
    const input = prompt();
    assert.match(input, /拉开车门[^]*小迟 → 沈砚 "谢谢。"[^]*50\.00/);
    assert.doesNotMatch(input, /其他会话|还没写完/);
    assert.match(c.instructions, /微信同时发生/);
    assert.equal(draft.queue.length, 0);
    assert.equal(draft.text, '还没写完');
    assert.equal(p.draft('小雨').queue.length, 1);
    const id = wallet(p).rows[0].id;
    assert.ok(c.instructions.includes(id));
    c.chat.push({ name: p.main, mes: '他低下头。<!--JJPHONE [{"type":"receipt","from":"角色","target":"' + id +
        '","op":"accept"},{"type":"msg","text":"到了说一声。"}]-->', send_date: 'a1' });
    p.sync(2, true);
    p.attach();
    assert.equal(p.history(p.main).length, 3);
    assert.equal(wallet(p).spent, 5000);
    c.chat.pop();
    p.sync();
    assert.equal(wallet(p).spent, 0);
    assert.equal(p.history(p.main).length, 2);
    assert.match(prompt('regenerate'), /谢谢。/);
    c.chat.pop();
    p.sync();
    assert.equal(p.history(p.main).length, 0);
});

test('正文也提到同一笔钱只记一次，保留微信卡片备注，缺少发送事件时拦截器仍能接上', () => {
    const { p, start, user, prompt } = setup();
    p.stage(p.main, packet('transfer', 5000, '车费'));
    start();
    user('我给他转了五十元。', false);
    assert.equal(prompt().match(/¥50\.00/g).length, 1);
    prompt();
    assert.equal(wallet(p).rows.length, 1);
    assert.equal(wallet(p).rows[0].note, '车费');
});

test('断线、命令、空楼、重抽、续写、后台请求、自动生成和旧待发内容不触发发送', () => {
    const { p, c, draft, start, user, prompt } = setup();
    p.stage(p.main, '没发出去。');
    c.onlineStatus = 'no_connection';
    start();
    assert.equal(p.storyBatch, null);
    delete c.onlineStatus;
    for (const type of ['quiet', 'continue', 'swipe', 'regenerate', 'impersonate']) {
        p.prepareStoryBatch(type, {}, '不发送');
        assert.equal(p.storyBatch, null);
    }
    for (const s of ['', ' ', '/send 不是正文']) {
        p.prepareStoryBatch('normal', {}, s);
        assert.equal(p.storyBatch, null);
    }
    p.prepareStoryBatch('normal', { automatic_trigger: true }, '不发送');
    assert.equal(p.storyBatch, null);
    start();
    prompt();
    assert.deepEqual(draft.queue, ['没发出去。']);
    delete draft.withStory;
    start();
    user();
    assert.equal(p.history(p.main).length, 0);
    assert.deepEqual(draft.queue, ['没发出去。']);
});

test('发送时冻结待发内容，后来追加的微信留给下一次，切卡不串稿', () => {
    const { p, c, start, user, draft } = setup();
    p.stage(p.main, '等我。');
    start();
    p.stage(p.main, '下次见。');
    user();
    assert.deepEqual(p.history(p.main).map((e) => e.text), ['等我。']);
    assert.deepEqual(draft.queue, ['下次见。']);
    start();
    Object.assign(c, { chatId: 'B', chatMetadata: {}, chat: [] });
    p.attach();
    user();
    assert.deepEqual(draft.queue, ['下次见。']);
    assert.equal(p.history(p.main).length, 0);
});

test('单独确认发送仍正常，刷新、待发移除、旧引用与视觉原图不会自动发送', async () => {
    const { p, c, start, user, draft, prompt } = setup();
    c.generateQuietPrompt = async () => '{"messages":["收到"]}';
    p.stage(p.main, '单独发送');
    await p.send(p.main);
    assert.equal(p.history(p.main).length, 2);
    start();
    user();
    prompt();
    assert.equal(p.history(p.main).length, 2);
    p.stage(p.main, '移出');
    p.unstage(p.main, 0);
    start();
    assert.equal(p.storyBatch, null);
    p.stage(p.main, { format: 'photo', text: '[图片] 照片', vision: true });
    start();
    assert.equal(p.storyBatch, null);
    p.unstage(p.main, 0);
    p.stage(p.main, { text: '旧引用', quote: 'gone' });
    start();
    user();
    assert.equal(draft.queue.length, 1);
    assert.equal(p.history(p.main).length, 2);
});

for (const failure of ['断线', '回复失败']) {
    test('微信确认单独发送后' + failure + '，这组待发不会混进下一楼，重试成功后仍能合发新一轮', async () => {
        const { p, c, start, user, prompt } = setup();
        let calls = 0;
        c.generateQuietPrompt = async () => { calls++; throw new Error('offline'); };
        p.stage(p.main, '只发微信。');
        if (failure === '断线') c.onlineStatus = 'no_connection';
        await p.send(p.main);
        assert.equal(calls, failure === '断线' ? 0 : 1);
        delete c.onlineStatus;
        p.attach();
        p.stage('小雨', '别的聊天。');
        p.stage(p.main, '补充一句。');
        start();
        assert.equal(p.storyBatch, null);
        user();
        assert.doesNotMatch(prompt(), /只发微信|补充一句|别的聊天/);
        assert.deepEqual(p.draft(p.main).queue, ['只发微信。', '补充一句。']);
        c.generateQuietPrompt = async () => '{"messages":["收到。"]}';
        await p.send(p.main);
        assert.deepEqual(p.history(p.main).map((m) => m.text), ['只发微信。', '补充一句。', '收到。']);
        p.stage(p.main, '这条和正文一起。');
        start();
        assert.deepEqual(p.storyBatch?.batch, ['这条和正文一起。']);
    });
}
