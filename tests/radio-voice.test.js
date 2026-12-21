import test from 'node:test';
import assert from 'node:assert/strict';
import { Phone } from '../phone.js';
import { onlinePrompt } from '../online-rules.js';
import { voiceOptions, voiceLabel, voiceProvider, pinVoice, VoicePlayer } from '../voice.js';

function setup(t) {
    const ctx = {
        chatId: 'one', characterId: 0, name1: '许宁', name2: '林舟',
        characters: [{ name: '林舟', avatar: 'one.png' }],
        extensionSettings: {}, chatMetadata: {}, chat: [],
    };
    const p = new Phone(() => ctx);
    const old = Object.getOwnPropertyDescriptor(globalThis, 'GujiGramophone');
    t.after(() => {
        if (old) Object.defineProperty(globalThis, 'GujiGramophone', old);
        else delete globalThis.GujiGramophone;
    });
    const synthesize = t.mock.fn(async () => new Blob(['audio'], { type: 'audio/mpeg' }));
    const voice = { id: 'first', label: '豆包 3.0 · 陶诚', synthesize };
    const radio = { resolveCharacterVoice: t.mock.fn((name) => name === p.main ? { ...voice } : undefined) };
    globalThis.GujiGramophone = radio;
    const follow = (on) => p.setup({ speech: { ...p.prefs.speech, followRadio: on } });
    return { p, ctx, voice, radio, follow };
}

test('默认独立，跟随时只查角色，提示词和存档不含电台音色信息', (t) => {
    const { p, ctx, radio, voice, follow } = setup(t);
    assert.equal(voiceOptions(p, p.main), undefined);
    assert.equal(voiceLabel(p, p.main), '跟随全局');
    assert.equal(radio.resolveCharacterVoice.mock.callCount(), 0);
    follow(true);
    assert.equal(voiceProvider(p, p.main), 'radio');
    assert.equal(voiceLabel(p, p.main), '电台 · 豆包 3.0 · 陶诚');
    const prompt = onlinePrompt(p, p.main, {});
    assert.match(prompt, /对方想听语音时优先发语音/);
    assert.doesNotMatch(JSON.stringify([prompt, ctx.extensionSettings, ctx.chatMetadata]), /陶诚|豆包 3.0|first/);
    assert.equal(voice.synthesize.mock.callCount(), 0);
    assert.equal(voiceOptions(p, '林'), undefined);
    follow(false);
    assert.equal(voiceProvider(p, p.main), 'local');
});

test('联系人固定音色和旧版单人音色优先，解除后恢复电台，电台不可用时恢复手机原配置', (t) => {
    const { p, ctx, radio, follow } = setup(t);
    p.setup({ speech: { provider: 'mimo', mimo: { voice: '白桦' } } });
    follow(true);
    pinVoice(p, p.main, 'local', { voice: '本机' });
    assert.equal(voiceOptions(p, p.main), undefined);
    assert.equal(voiceLabel(p, p.main, true), '电台 · 豆包 3.0 · 陶诚');
    pinVoice(p, p.main, 'doubao', { voice: 'special', resource: 'seed-tts-1.0' });
    assert.equal(voiceOptions(p, p.main).voice, 'special');
    pinVoice(p, p.main, '', {});
    const profile = p.profile(p.main, true);
    profile.speakers = { mimo: '苏打' };
    assert.equal(voiceOptions(p, p.main).voice, '苏打');
    delete profile.speakers.mimo;
    for (const unavailable of [undefined, {}, { resolveCharacterVoice() { throw Error('旧版'); } }]) {
        globalThis.GujiGramophone = unavailable;
        assert.equal(voiceOptions(p, p.main).voice, '白桦');
    }
    globalThis.GujiGramophone = radio;
    assert.equal(voiceOptions(p, p.main).provider, 'radio');
    assert.equal(voiceOptions(p, '陌生人').voice, '白桦');
    ctx.chatId = 'two';
    assert.equal(voiceOptions(p, p.main).voice, '白桦');
    assert.equal(p.prefs.speech.mimo.voice, '白桦');
});

test('点听才合成，重播使用缓存，切换音色重新合成，失败不重复请求', async (t) => {
    const { p, voice, follow } = setup(t);
    follow(true);
    const player = new VoicePlayer(p);
    t.after(() => player.reset());
    const message = { id: 'one', note: '我在楼下。' };
    const play = () => player.get(message, voiceOptions(p, p.main));
    const fetcher = t.mock.method(globalThis, 'fetch', () => assert.fail('手机不应自行请求 TTS'));
    const first = await play();
    assert.equal(await play(), first);
    assert.equal(voice.synthesize.mock.callCount(), 1);
    const args = voice.synthesize.mock.calls[0].arguments;
    assert.equal(args[0], message.note);
    assert.ok(args[1] instanceof AbortSignal);
    voice.id = 'new-model';
    assert.notEqual(await play(), first);
    assert.equal(voice.synthesize.mock.callCount(), 2);
    voice.id = 'another';
    voice.synthesize = t.mock.fn(async () => { throw Error('额度不足'); });
    await assert.rejects(play(), /额度不足/);
    assert.equal(voice.synthesize.mock.callCount(), 1);
    assert.equal(fetcher.mock.callCount(), 0);
});

test('切换聊天会取消未完成的电台请求，过期音频不进入缓存', async (t) => {
    const { p, voice, follow } = setup(t);
    follow(true);
    const player = new VoicePlayer(p);
    const response = Promise.withResolvers();
    let signal;
    voice.synthesize = (_, s) => {
        signal = s;
        return response.promise;
    };
    const pending = player.get({ id: '1', note: '晚安。' }, voiceOptions(p, p.main));
    player.reset();
    assert.equal(signal.aborted, true);
    response.resolve(new Blob(['late']));
    await assert.rejects(pending, /已取消/);
    assert.equal(player.cache.size, 0);
});
