// Shared between the browser client and the optional same-origin server component.
// The remote origin, method and headers are fixed here. No arbitrary URL forwarding.
const value = (x, max = 512) =>
    typeof x === 'string' && x.trim().length <= max && !/[\r\n\x00]/.test(x) ? x.trim() : '';
export function voiceRequest({ provider, key, appId, voice, text, style, resource }, uuid) {
    key = value(key, 2048);
    voice = value(voice, 100);
    const phrase = typeof text === 'string' ? text.trim() : '';
    if (!key || !/^[!-~]+$/.test(key)) throw Error('请填写语音 API Key 或 Access Token');
    if (!voice || !phrase || phrase.length > 500) throw Error('请检查音色和朗读文字长度');
    const headers = { 'Content-Type': 'application/json' };
    if (provider === 'mimo') {
        headers['api-key'] = key;
        const messages = [];
        if (value(style, 100)) messages.push({ role: 'user', content: value(style, 100) });
        messages.push({ role: 'assistant', content: phrase });
        return {
            url: 'https://api.xiaomimimo.com/v1/chat/completions',
            headers,
            body: {
                model: 'mimo-v2.5-tts',
                stream: false,
                messages,
                audio: { format: 'mp3', voice },
            },
        };
    }
    if (provider !== 'doubao') throw Error('请选择语音服务');
    if (appId) {
        if (!/^[a-zA-Z0-9_-]{1,80}$/.test(value(appId))) throw Error('请检查豆包 App ID');
        headers['X-Api-App-Key'] = value(appId);
        headers['X-Api-Access-Key'] = key;
    } else headers['X-Api-Key'] = key;
    headers['X-Api-Resource-Id'] = resource === 'seed-tts-1.0' ? 'seed-tts-1.0' : 'seed-tts-2.0';
    headers['X-Api-Request-Id'] = uuid;
    return {
        url: 'https://openspeech.bytedance.com/api/v3/tts/unidirectional',
        headers,
        body: {
            user: { uid: 'jiji-iphone' },
            req_params: { text: phrase, speaker: voice, audio_params: { format: 'mp3', sample_rate: 24000 } },
        },
    };
}
