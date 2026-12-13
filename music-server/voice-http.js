// Shared between the browser client and the optional same-origin server component.
// The remote origin, method and headers are fixed here. No arbitrary URL forwarding.
const value = (x, max = 512) =>
    typeof x === 'string' && x.trim().length <= max && !/[\r\n\x00]/.test(x) ? x.trim() : '';
// A mobile paste may include the header name, typography or invisible spaces.
// Reject multi-line headers and never echo a credential in an error.
export function speechKey(provider, input) {
    const mimo = provider === 'mimo';
    const label = mimo ? '小米 MiMo API Key' : '豆包 API Key 或 Access Token';
    let key = typeof input === 'string' ? input.trim() : '';
    if (/[\r\n\x00]/.test(key)) throw Error(label + ' 应为单行，请只复制密钥');
    if (mimo) {
        key = key
            .replace(/[\u200b-\u200f\u202a-\u202e\u2060\u2066-\u2069\ufeff\u00ad]/gu, '')
            .replace(/[\uff01-\uff5e]/gu, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xfee0))
            .trim()
            .replace(/^(?:(?:x-)?api[-_ ]?key|mimo_api_key|authorization)\s*[:：=]\s*/i, '')
            .replace(/^bearer\s+/i, '')
            .replace(/^(?:"(.+)"|'(.+)'|“(.+)”|‘(.+)’)$/u, '$1$2$3$4')
            .replace(/[\p{Zs}\t]/gu, '');
    }
    if (!key) throw Error('请填写' + label);
    if (key.length > 2048 || !/^[!-~]+$/.test(key)) throw Error(label + ' 含异常字符或过长，请复制完整的密钥原文');
    return key;
}
export function voiceRequest({ provider, key, appId, voice, text, style, resource }, uuid) {
    key = speechKey(provider, key);
    voice = value(voice, 100);
    const phrase = typeof text === 'string' ? text.trim() : '';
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
