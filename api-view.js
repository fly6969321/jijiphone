import { btn, esc } from './art.js';
import {
    modes,
    profiles,
    savedKey,
    forgetKey,
    resolveApi,
    saveApi,
    listModels,
    requestReply,
    PhoneApiError,
} from './api.js';

const options = (items, value) =>
    items
        .map(
            ([id, label]) =>
                '<option value="' +
                esc(id) +
                '" ' +
                (value === id ? 'selected' : '') +
                '>' +
                esc(label) +
                '</option>',
        )
        .join('');
export function apiLabel(p) {
    const a = p.prefs.api;
    if (a?.mode === 'custom') return a.model || '自定义';
    if (a?.mode === 'profile') return profiles(p.ctx()).find((x) => x.id === a.profile)?.name || '连接档案';
    return '酒馆主模型';
}
export function openApi(tools) {
    const v = tools.v,
        p = tools.p,
        c = p.ctx();
    const a = p.prefs.api || {};
    const mode = a.mode || 'main';
    if (p.pending) return v.tip('请等这次回复结束再切换');
    const ready = !!savedKey(a);
    const profilesHere = profiles(c).map((x) => [x.id, x.name + (x.model ? ' · ' + x.model : '')]);
    tools.sheet(
        '微信回复 API',
        `
        <div class="apibox">
        <label>回复方式<select id="provider">${options(
            modes.map((k, i) => [k, ['酒馆主模型', '自定义 · OpenAI 兼容', '酒馆连接档案'][i]]),
            mode,
        )}</select></label>
        <p class="hint" id="main-note">确认发送时，沿用酒馆当前模型和预设，单独请求一次。</p>
        <div id="custom">
        <label>API 地址<input type="url" spellcheck="false" autocomplete="off" id="endpoint" value="${esc(a.url)}" placeholder="https://…/v1"></label>
        <label>API 密钥<input id="token" type="password" spellcheck="false" autocomplete="new-password" placeholder="${ready ? '已保存，留空沿用' : '输入密钥'}"></label>
        <div class="api-flags"><label><input id="remember" type="checkbox" ${a.remember ? 'checked' : ''}>在此设备记住</label>
        <label><input id="no-key" type="checkbox" ${a.noKey ? 'checked' : ''}>无需密钥</label></div>
        <p class="hint">经你的酒馆服务器转发。密钥默认仅在此标签页保留，记住后存在本浏览器。${ready ? btn('forgetApi', '忘记密钥', '忘记密钥') : ''}</p>
        <label>模型<div class="model-pick"><input id="model" autocomplete="off" placeholder="输入模型名" value="${esc(a.model)}">${btn('getModels', '拉取模型', '拉取模型')}</div></label>
        <select id="models" aria-label="选择模型" hidden></select>
        </div>
        <div id="profiles">
        <label>连接档案<select id="connection">${options([['', '选择聊天补全档案'], ...profilesHere], a.profile)}</select></label>
        <label>模型覆盖<input id="override" value="${esc(a.override)}" placeholder="留空使用档案模型"></label>
        <p class="hint">${profilesHere.length ? '不会切换正文的连接。' : '请先在酒馆创建聊天补全档案，或选择自定义。'}</p>
        </div>
        <div id="limits"><div class="api-limits">
        <label>上下文（字）<input type="number" id="budget" min="1000" max="24000" value="${esc(a.budget ?? 4800)}"></label>
        <label>回复上限（tokens）<input type="number" id="tokens" min="64" max="8192" value="${esc(a.tokens ?? 600)}"></label>
        </div>
        <p class="hint">确认发送时，所选 API 会收到人物设定、近期正文、当前私聊和待发消息。失败保留草稿，不切回主模型。</p></div>
        <div role="status" id="api-result"></div>
        <div class="api-buttons">${btn('testApi', '测试连接', '测试连接') + btn('saveApi', '保存设置', '保存设置')}</div>
        </div>`,
        'api-sheet',
    );
    const find = (id) => v.sheet.querySelector('#' + id);
    const action = (name) => v.sheet.querySelector('[data-act="' + name + '"]');
    const result = find('api-result');
    let running;
    function display(text, bad = false) {
        result.textContent = text;
        result.classList.toggle('failure', bad);
    }
    const update = () => {
        const mode = find('provider').value;
        find('custom').hidden = mode !== 'custom';
        find('profiles').hidden = mode !== 'profile';
        find('main-note').hidden = mode !== 'main';
        find('limits').hidden = action('testApi').hidden = mode === 'main';
        find('token').disabled = find('remember').disabled = find('no-key').checked;
        display('');
    };
    function fields() {
        return {
            mode: find('provider').value,
            profile: find('connection').value,
            override: find('override').value.trim(),
            model: find('model').value.trim(),
            url: find('endpoint').value.trim(),
            key: find('token').value.trim(),
            keyId: a.keyId,
            remember: find('remember').checked,
            noKey: find('no-key').checked,
            budget: find('budget').value,
            tokens: find('tokens').value,
        };
    }
    const box = v.$('.apibox');
    box.oninput = (e) => {
        running?.abort();
        update();
        if (e.target === find('endpoint')) {
            find('models').hidden = true;
            find('token').value = '';
            find('token').placeholder = '请重新输入密钥';
        }
    };
    find('models').onchange = (e) => {
        if (e.target.value) find('model').value = e.target.value;
    };
    update();
    tools.cancelApi = () => running?.abort();
    box.onclick = async (event) => {
        const button = event.target.closest('button');
        if (!button) return;
        event.stopPropagation();
        if (button.disabled) return;
        const act = button.dataset.act;
        try {
            if (act === 'forgetApi') {
                forgetKey(a);
                button.remove();
                find('token').value = '';
                find('token').placeholder = '请输入密钥';
                display('已清除设备上的密钥');
                return;
            }
            const raw = fields();
            if (!raw.key && raw.url === a.url) raw.key = savedKey(a);
            if (act === 'saveApi') {
                if (p.pending) return display('回复进行中，请稍后保存', true);
                saveApi(p, raw);
                v.dismiss();
                v.paint(true);
                return;
            }
            running?.abort();
            const ctl = (running = new AbortController());
            const timer = setTimeout(() => ctl.abort(), 30000);
            button.disabled = true;
            try {
                if (act === 'getModels') {
                    display('正在拉取模型…');
                    const ids = await listModels(c, raw, ctl.signal);
                    if (!box.isConnected || running !== ctl || ctl.signal.aborted) return;
                    if (!ids.length) return display('没有可选模型，也可以直接填写', true);
                    const el = find('models');
                    el.hidden = false;
                    el.innerHTML = options([['', '选择模型'], ...ids.map((x) => [x, x])], raw.model);
                    display('已获取 ' + ids.length + ' 个模型');
                } else {
                    display('正在发送一条短测试消息…');
                    await requestReply(c, resolveApi(c, raw), '', '请只回复 OK。', null, ctl, true);
                    if (box.isConnected && running === ctl) display('连接成功，点保存设置后生效');
                }
            } finally {
                clearTimeout(timer);
                button.disabled = false;
            }
        } catch (err) {
            if (box.isConnected)
                display(err instanceof PhoneApiError ? err.message : '连接失败，请检查接口设置', true);
        }
    };
}
