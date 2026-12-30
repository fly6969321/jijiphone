import test from 'node:test';
import assert from 'node:assert/strict';
import { Phone } from '../phone.js';
import { VoicePlayer } from '../voice.js';

function setup(t) {
    const ctx = { name1: '小满', name2: '林舟', chatId: '一', characterId: 0,
        characters: [{ name: '林舟', avatar: 'lin.png' }], chat: [], chatMetadata: {}, extensionSettings: {} };
    const phone = new Phone(() => ctx);
    const inline = new VoicePlayer(phone), main = new VoicePlayer(phone);
    const calls = [];
    const opts = {
        provider: 'radio', voice: 'voice-a',
        radio: { async synthesize(text) {
            calls.push(text);
            return new Blob([text], { type: 'audio/mpeg' });
        } },
    };
    const play = (n, player = inline, settings = opts, note = '语音' + n) =>
        player.get({ id: String(n), from: phone.main, to: phone.me, note }, settings);
    t.after(() => phone.voiceCache.reset());
    return { phone, ctx, main, inline, calls, opts, play };
}

test('正文与悬浮窗共用六条语音，重听更新顺序，第七条挤掉最久没听的一条', async t => {
    const { main, inline, calls, play } = setup(t);
    const first = await play(1);
    for (let n = 2; n <= 6; n++) await play(n);
    assert.equal(await play(1, main), first);
    await play(7, main);
    assert.equal(await play(1), first);
    assert.equal(await play(1, new VoicePlayer(main.p)), first);
    assert.equal(calls.length, 7);
    await play(2);
    assert.equal(calls.length, 8);
    assert.equal(main.cache.size, 6);
    assert.equal(inline.cache.size, 6);
});

test('打开两个入口只合成一次，取消其中一个不影响另一个，缓存命中不显示合成中', async t => {
    const { main, inline, opts } = setup(t);
    const pending = Promise.withResolvers();
    let requests = 0, starts = 0, signal;
    opts.radio.synthesize = (_, s) => { requests++; signal = s; return pending.promise; };
    const m = { id: 'v', from:'林舟', note: '下楼吧。' };
    const get = player => player.get(m, opts, () => { starts++; });
    const left = get(inline), right = get(main);
    assert.equal(requests, 1);
    inline.cancel();
    assert.equal(signal.aborted, false);
    pending.resolve(new Blob(['clip']));
    await assert.rejects(left, /取消/);
    assert.equal(await right, await get(inline));
    assert.equal(starts, 2);
    assert.equal(requests, 1);
});

test('改音色或消息文字刷新对应记录，重存密钥或切换连接方式不额外占位置', async t => {
    const { main, opts, play, calls } = setup(t);
    const first = await play(1);
    const same = await play(1, main, { ...opts, keyId: 're-saved', relay: true });
    assert.equal(first, same);
    const other = { ...opts, voice: 'voice-b' };
    const next = await play(1, main, other);
    assert.notEqual(next, first);
    assert.notEqual(await play(1, main, other, '改过的原话'), next);
    assert.equal(calls.length, 3);
    assert.equal(main.cache.size, 1);
});

test('失败、空音频和切换聊天后迟到的合成结果都不进缓存', async t => {
    const { main, ctx, phone, play, opts } = setup(t);
    for (let n = 0; n < 6; n++) await play(n);
    const first = await play(0);
    opts.radio.synthesize = async () => { throw Error('合成失败'); };
    await assert.rejects(play(9), /合成失败/);
    opts.radio.synthesize = async () => new Blob([]);
    await assert.rejects(play(9), /未收到语音/);
    assert.equal(await play(0), first);
    assert.equal(main.cache.size, 6);
    const pending = Promise.withResolvers();
    opts.radio.synthesize = () => pending.promise;
    const late = play(8);
    ctx.chatId = '二';
    ctx.chatMetadata = {};
    phone.attach();
    pending.resolve(new Blob(['late']));
    await assert.rejects(late, /已取消/);
    assert.equal(main.cache.size, 0);
});

test('切换机主、角色卡或窗口不会复用上一份内存音频，删除消息会清掉对应语音', async t => {
    const { main, phone, play, calls, ctx } = setup(t);
    await play(1);
    for (const change of [{ name1: '他人' }, { chatId: '二' }, { characterId: 1 }]) {
        Object.assign(ctx, change);
        phone.attach();
        await play(1);
    }
    assert.equal(calls.length, 4);
    phone.voiceCache.remove({ id:'1', from: phone.main });
    assert.equal(main.cache.size, 0);
    await play(1);
    assert.equal(calls.length, 5);
    assert.ok(phone.restart(phone.serial));
    assert.equal(main.cache.size, 0);
});
