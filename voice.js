import { uid } from './engine.js';
import { speechKey, voiceRequest } from './music-server/voice-http.js';
import { btn, esc } from './art.js';
import { savedKey, forgetKey } from './api.js';

const voices = {
    doubao: [
        ['zh_male_wenrouxiaoge_uranus_bigtts', '温柔小哥'],
        ['zh_male_dongfanghaoran_uranus_bigtts', '东方浩然'],
        ['zh_female_wenrouxiaoya_uranus_bigtts', '温柔小雅'],
        ['zh_female_tianmeiyueyue_uranus_bigtts', '甜美悦悦'],
        ['zh_female_roumeinvyou_uranus_bigtts', '柔美女友'],
    ],
    mimo: ['mimo_default', '冰糖', '茉莉', '苏打', '白桦', 'Mia', 'Chloe', 'Milo', 'Dean'].map((x) => [
        x,
        x === 'mimo_default' ? '默认音色' : x,
    ]),
};
export const voiceLabels = { local: '系统朗读', doubao: '豆包语音', mimo: '小米 MiMo' };
const safeError = () => Error('合成失败，请检查密钥、音色和额度');
const decode = (data) => {
    try {
        const bytes = atob(data);
        if (bytes.length) return Uint8Array.from(bytes, (ch) => ch.charCodeAt(0));
    } catch {}
    throw safeError();
};
export function decodeVoice(provider, raw) {
    const chunks = [];
    try {
        if (provider === 'mimo') {
            const s = JSON.parse(raw)?.choices?.[0]?.message?.audio?.data;
            if (typeof s === 'string') chunks.push(decode(s));
        } else {
            // HTTP V3 may return NDJSON, adjacent JSON objects or data: lines.
            let depth = 0,
                start = 0,
                quoted = false,
                escape = false;
            for (let i = 0; i < raw.length; i++) {
                const ch = raw[i];
                if (quoted) {
                    if (escape) escape = false;
                    else if (ch === '\\') escape = true;
                    else if (ch === '"') quoted = false;
                } else if (ch === '"' && depth) quoted = true;
                else if (ch === '{') {
                    if (!depth++) start = i;
                } else if (ch === '}' && depth && !--depth) {
                    const packet = JSON.parse(raw.slice(start, i + 1));
                    if (![0, 20000000].includes(Number(packet.code))) throw safeError();
                    if (packet.data) chunks.push(decode(packet.data));
                }
            }
            if (depth) throw safeError();
        }
    } catch {
        throw safeError();
    }
    if (!chunks.length) throw safeError();
    return new Blob(chunks, { type: 'audio/mpeg' });
}
function uuid() {
    return (
        globalThis.crypto?.randomUUID?.() ||
        'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (ch) =>
            (((Math.random() * (ch === 'x' ? 16 : 4)) | 0) + (ch === 'x' ? 0 : 8)).toString(16),
        )
    );
}
export async function synthesize(c, settings, text, signal) {
    const { provider, key, appId, voice, resource, style, relay } = settings;
    const args = { provider, key: speechKey(provider, key), appId, voice, resource, style, text };
    const req = voiceRequest(args, uuid());
    const r = await fetch(relay ? '/api/plugins/jiji-music/speech' : req.url, {
        method: 'POST',
        headers: relay ? c.getRequestHeaders() : req.headers,
        credentials: relay ? 'same-origin' : 'omit',
        redirect: 'error',
        referrerPolicy: 'no-referrer',
        body: JSON.stringify(relay ? args : req.body),
        signal,
    }).catch(() => null);
    if (!r) throw Error(relay ? '酒馆语音组件连接失败' : '直连失败，请检查网络或改用酒馆组件');
    if (relay && r.status === 404) throw Error('请安装或更新咕叽音乐服务端组件');
    if (r.status === 401 || r.status === 403)
        throw Error(voiceLabels[provider] + ' 鉴权失败（' + r.status + '），请检查密钥和服务权限');
    if (r.status === 429) throw Error('语音请求过于频繁或额度不足（429）');
    if (r.status === 400) throw Error('语音请求参数错误（400），请检查音色、文本和服务配置');
    if (!r.ok) throw Error('语音接口返回 ' + r.status + '，请检查密钥、音色和额度');
    return decodeVoice(provider, await r.text());
}
export function voiceProvider(p, name) {
    return p.profile?.(name)?.voicePreset?.provider || p.prefs.speech?.provider || 'local';
}
export function voiceOptions(p, name) {
    const provider = voiceProvider(p, name);
    if (!Object.hasOwn(voices, provider)) return;
    const cfg = p.prefs.speech?.[provider];
    const profile = p.profile(name);
    const preset = profile.voicePreset;
    if (!cfg && !preset) return;
    return {
        ...cfg,
        provider,
        voice: preset?.voice || profile.speakers?.[provider] || cfg?.voice,
        resource: preset?.resource ?? cfg?.resource,
        style: preset?.style ?? cfg?.style,
        key: savedKey(cfg),
    };
}
export function voiceLabel(p, who) {
    const preset = p.profile(who).voicePreset;
    if (!preset) return '跟随全局';
    const label = voices[preset.provider]?.find(([id]) => id === preset.voice)?.[1];
    return [voiceLabels[preset.provider], label || preset.voice].filter(Boolean).join(' · ');
}
export function pinVoice(p, who, provider, form) {
    if (!who || p.guest || !p.current()) throw Error('请回到当前聊天设置语音');
    if (!provider) {
        // Restore the existing global configuration, including any legacy per-contact speaker.
        delete p.profile(who).voicePreset;
    } else {
        if (!Object.hasOwn(voiceLabels, provider)) throw Error('请选择语音模型');
        const voice = String(form.voice || '').trim();
        const preset = { provider, voice };
        if (provider !== 'local' && !voice) throw Error('请选择或填写音色');
        if (provider === 'doubao')
            preset.resource = form.resource === 'seed-tts-1.0' ? 'seed-tts-1.0' : 'seed-tts-2.0';
        if (provider === 'mimo') preset.style = String(form.style || '').slice(0, 100);
        p.profile(who, true).voicePreset = preset;
    }
    p.save();
}
export function saveVoice(p, provider, form, who) {
    const speech = { ...p.prefs.speech, provider };
    if (provider !== 'local') {
        const old = speech[provider],
            key = speechKey(provider, form.key || savedKey(old));
        const { appId, resource, voice, style, remember, relay } = form;
        voiceRequest({ provider, appId, voice, resource, key, style, text: '试听' }, uuid());
        const cfg = {
            url: 'tts-' + provider,
            keyId: uid(),
            appId,
            resource,
            voice: who ? old?.voice || voices[provider][0][0] : voice,
            style,
            remember,
            relay,
        };
        const store = remember ? globalThis.localStorage : globalThis.sessionStorage;
        try {
            store.setItem('jjphone:api:' + cfg.keyId + ':' + cfg.url, key);
        } catch {
            throw Error('浏览器无法保存密钥');
        }
        speech[provider] = cfg;
        if (who) {
            const profile = p.profile(who, true);
            (profile.speakers ??= {})[provider] = voice;
            p.save();
        }
        forgetKey(old);
    }
    p.setup({ speech });
}
export class VoicePlayer {
    constructor(p) {
        this.p = p;
        this.cache = new Map();
    }
    cancel() {
        this.controller?.abort();
        this.controller = null;
    }
    reset() {
        this.cancel();
        for (const url of this.cache.values()) URL.revokeObjectURL(url);
        this.cache.clear();
    }
    async get(message, opts) {
        const cacheId = JSON.stringify([
            this.p.serial,
            message.id,
            message.note,
            opts.keyId,
            opts.provider,
            opts.resource,
            opts.style,
            opts.voice,
        ]);
        if (this.cache.has(cacheId)) return this.cache.get(cacheId);
        this.cancel();
        const controller = (this.controller = new AbortController());
        const expire = setTimeout(() => controller.abort(), 55000);
        try {
            const blob = await synthesize(this.p.ctx(), opts, message.note, controller.signal);
            if (controller.signal.aborted || !this.p.current()) throw Error('已取消');
            const url = URL.createObjectURL(blob);
            this.cache.set(cacheId, url);
            if (this.cache.size > 32) {
                const first = this.cache.keys().next().value;
                URL.revokeObjectURL(this.cache.get(first));
                this.cache.delete(first);
            }
            return url;
        } finally {
            clearTimeout(expire);
        }
    }
}
const options = (items, value) =>
    items
        .map(
            ([id, title]) =>
                '<option value="' +
                esc(id) +
                '" ' +
                (id === value ? 'selected' : '') +
                '>' +
                esc(title) +
                '</option>',
        )
        .join('');
export function openSpeech(tools, fixed = '') {
    const { v, p } = tools;
    if (p.guest) return v.tip('请回到自己的手机设置');
    const speech = p.prefs.speech || {};
    const preset = fixed && p.profile(fixed).voicePreset;
    const providers = Object.entries(voiceLabels);
    if (fixed) providers.unshift(['', '跟随全局设置']);
    const session = p.serial;
    tools.stopPlayback();
    tools.sheet(
        fixed ? '语音设置' : '角色语音',
        `<div class="tts-box">
    ${fixed ? `<p class="hint">仅用于当前聊天中的${esc(fixed)}。固定后不随全局模型和音色切换。</p>` : ''}
    <label>语音服务<select id="tts-provider">${options(providers, fixed ? preset?.provider || '' : speech.provider || 'local')}</select></label>
    <div id="tts-fields"></div>
    <p class="tts-status" role="status"></p>
    ${btn('tts-save', '保存语音设置', '保存设置', '', 'done')}</div>`,
        'tts-dialog',
    );
    const $ = (s) => v.sheet.querySelector(s);
    const status = (msg) => ($('.tts-status').textContent = msg);
    const picker = $('#tts-provider');
    // Keep unsaved edits per service only while this sheet is open.
    const edits = new Map();
    let abort,
        previewURL,
        serial = 0;
    function stop() {
        serial++;
        abort?.abort();
        $('audio')?.pause();
        if (previewURL) URL.revokeObjectURL(previewURL);
        previewURL = '';
    }
    tools.cancelVoice = stop;
    function render() {
        stop();
        status('');
        const provider = picker.value,
            cfg = { ...speech[provider], ...(preset?.provider === provider ? preset : {}) },
            doubao = provider === 'doubao';
        if (!provider) {
            $('#tts-fields').innerHTML =
                '<p class="hint">当前全局服务为' +
                esc(voiceLabels[speech.provider || 'local']) +
                '。保存后沿用「角色语音」中的音色设置。</p>';
            return;
        }
        if (provider === 'local' && fixed) {
            const system = (globalThis.speechSynthesis?.getVoices() || []).filter((x) => x.localService);
            const selected = preset?.provider === 'local' ? preset.voice : '';
            const list = [['', '系统默认中文音色'], ...system.map((x) => [x.voiceURI, x.name])];
            if (selected && !system.some((x) => x.voiceURI === selected))
                list.push([selected, selected + '（当前设备不可用）']);
            $('#tts-fields').innerHTML =
                '<label>音色<select id="tts-local">' + options(list, selected) + '</select></label>';
            return;
        }
        if (provider === 'local') {
            $('#tts-fields').innerHTML =
                '<p class="hint">点开角色语音时使用系统朗读。切换到豆包或小米可配置在线合成。</p>';
            return;
        }
        const saved = !!savedKey(cfg);
        $('#tts-fields').innerHTML = `
        <label>${doubao ? 'API Key 或旧版 Access Token' : 'MiMo API Key'}<input type="password" id="tts-key" autocomplete="new-password" autocapitalize="none" autocorrect="off" spellcheck="false" placeholder="${saved ? '已保存，留空沿用' : '填写对应语音服务的密钥'}"></label>
        ${
            doubao
                ? `<label>旧版 App ID（新版留空）<input id="tts-app" value="${esc(cfg.appId)}" placeholder="仅旧版鉴权填写"></label><label>语音模型<select id="tts-resource">${options(
                      [
                          ['seed-tts-2.0', '豆包语音合成 2.0'],
                          ['seed-tts-1.0', '1.0 · 需手填对应音色'],
                      ],
                      cfg.resource,
                  )}</select></label>`
                : `<label>说话风格 · mimo-v2.5-tts<input id="tts-style" value="${esc(cfg.style)}" maxlength="100" placeholder="如，放松一点，像在发微信"></label>`
        }
        <label>音色作用范围<select id="tts-who">${options([['', '所有角色的默认音色'], ...p.contacts().map((n) => [n, n])], '')}</select></label>
        <label>音色<select id="tts-speaker"></select></label>
        <input hidden id="tts-custom" maxlength="100" placeholder="输入官方音色 ID">
        <label>连接方式<select id="tts-relay">${options(
            [
                ['direct', '浏览器直连'],
                ['relay', '通过咕叽音乐服务端组件'],
            ],
            cfg.relay ? 'relay' : 'direct',
        )}</select></label>
        <label class="tts-remember"><input type="checkbox" id="tts-remember" ${cfg.remember ? 'checked' : ''}>在此浏览器长期记住密钥</label>
        <p class="hint">点击角色语音时才合成，仅发送语音文字和所选参数。试听也会消耗语音额度。直连受限时可用信任的酒馆组件转发。</p>
        <input id="tts-example" maxlength="150" aria-label="试听内容" value="我在呢。刚刚那首歌，再放一遍好不好？">
        <div class="tts-actions">${btn('tts-demo', '试听音色', '试听音色')}${btn('tts-forget', '清除密钥', '清除密钥')}${btn('tts-default', '恢复默认音色', '恢复默认音色')}</div><audio controls hidden></audio>`;
        if (fixed) {
            for (const selector of ['#tts-key', '#tts-app', '#tts-who', '#tts-relay', '#tts-remember']) {
                const label = $(selector)?.closest('label');
                if (label) label.hidden = true;
            }
            $('[data-act="tts-forget"]').hidden = true;
            $('#tts-fields .hint').textContent = saved
                ? '沿用该服务的密钥和连接方式。试听会消耗语音额度。'
                : '可以先保存音色。试听和播放前，请在小手机「设置 → 角色语音」配置该服务的密钥。';
        }
        const input = $('#tts-key');
        input.value = edits.get(provider) || '';
        input.oninput = () => {
            edits.set(provider, input.value);
            status('');
        };
        const speaker = $('#tts-speaker'),
            custom = $('#tts-custom'),
            who = $('#tts-who');
        speaker.onchange = () => (custom.hidden = !!speaker.value);
        who.onchange = () => {
            const value =
                (fixed && preset?.provider === provider
                    ? preset.voice
                    : p.profile(fixed || who.value).speakers?.[provider]) ||
                cfg.voice ||
                voices[provider][0][0];
            const builtin = voices[provider].some(([id]) => id === value);
            const available = $('#tts-resource')?.value === 'seed-tts-1.0' ? [] : voices[provider];
            speaker.innerHTML = options([...available, ['', '自定义音色 ID']], builtin ? value : '');
            custom.value = builtin ? '' : value;
            speaker.onchange();
            $('[data-act="tts-default"]').hidden = !who.value;
        };
        who.onchange();
        if (doubao) $('#tts-resource').onchange = who.onchange;
        $('[data-act="tts-default"]').onclick = () => {
            const profile = p.profile(who.value);
            if (profile.speakers) delete profile.speakers[provider];
            p.save();
            who.onchange();
            status('已恢复默认音色');
        };
        $('[data-act="tts-forget"]').onclick = () => {
            edits.delete(provider);
            forgetKey(cfg);
            tools.cloudVoice.reset();
            render();
            status('当前服务密钥已清除');
        };
        $('[data-act="tts-demo"]').onclick = async (e) => {
            stop();
            const ticket = serial,
                b = e.currentTarget,
                audio = $('audio');
            abort = new AbortController();
            const limit = setTimeout(() => {
                if (serial === ticket) abort.abort();
            }, 55000);
            b.disabled = true;
            status('正在合成试听…');
            try {
                const blob = await synthesize(p.ctx(), read(), $('#tts-example').value, abort.signal);
                if (ticket !== serial) return;
                audio.src = previewURL = URL.createObjectURL(blob);
                audio.hidden = false;
                status('试听已就绪');
                await audio.play().catch(() => status('请点播放器试听'));
            } catch (err) {
                if (ticket === serial) status(err.message);
            } finally {
                clearTimeout(limit);
                b.disabled = false;
            }
        };
    }
    function read() {
        const provider = picker.value;
        if (!provider || provider === 'local') return { voice: $('#tts-local')?.value || '' };
        return {
            provider,
            key: $('#tts-key').value.trim() || savedKey(speech[provider]),
            appId: $('#tts-app')?.value.trim() || '',
            voice: $('#tts-speaker').value || $('#tts-custom').value.trim(),
            style: $('#tts-style')?.value.trim() || '',
            resource: $('#tts-resource')?.value,
            remember: $('#tts-remember').checked,
            relay: $('#tts-relay').value === 'relay',
        };
    }
    picker.onchange = render;
    render();
    $('[data-act="tts-save"]').onclick = () => {
        try {
            if (p.serial !== session || !p.current() || p.guest || (fixed && v.who !== fixed)) return v.dismiss();
            if (fixed) pinVoice(p, fixed, picker.value, read());
            else saveVoice(p, picker.value, read(), $('#tts-who')?.value);
            tools.cloudVoice.reset();
            v.dismiss();
            v.paint(true);
            v.tip('已保存角色语音设置');
        } catch (err) {
            status(err.message);
        }
    };
}
