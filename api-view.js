import { btn, esc } from './art.js';
import {
    modes,
    historyDefaults,
    profiles,
    savedKey,
    forgetKey,
    resolveApi,
    saveApi,
    listModels,
    builtinCatalog,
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
    if (a?.mode === 'profile') {
        const selected = profiles(p.ctx()).find((x) => x.id === a.profile);
        return selected ? [selected.name, a.override || selected.model].filter(Boolean).join(' · ') : '请选择档案';
    }
    return '酒馆主模型';
}
function inputDetails(stats) {
    if (!stats) return '';
    const { total, sizes, source } = stats;
    const rows = Object.entries(sizes).map(([label, value]) =>
        '<div><span>' + esc(label) + '</span><b>' + value.toLocaleString() + '</b></div>').join('');
    const note = source === '酒馆主模型' ? '总数含酒馆预设、世界书等。分项按插件选取的资料统计，重合内容可能被去重。'
        : source === '插件补充内容' ? '当前酒馆只提供插件补充部分的字数。' : '总数含格式和分隔符。';
    const reported = Number.isSafeInteger(stats.tokens);
    const headline = reported ? stats.tokens.toLocaleString() + ' tokens' : total.toLocaleString() + ' 字符';
    return '<details class="input-details"><summary>上次微信输入 · ' + headline +
        '</summary><p class="hint">' + esc(source) + ' · 共 ' + total.toLocaleString() + ' 字符</p>' +
        rows + '<p class="hint">表情包库仅在本地匹配。已发出的表情随对应消息计入。</p><p class="hint">' + note + '分项单位为字符，图片另计。' +
        (reported ? '顶部显示接口返回的输入 token。' : '当前请求没有返回输入 token 数。') + '</p></details>';
}
export function openApi(tools) {
    const v = tools.v,
        p = tools.p,
        c = p.ctx();
    const a = p.prefs.api || {};
    const mode = a.mode || 'main';
    if (p.pending) return v.tip('请等这次回复结束再切换');
    const ready = !!savedKey(a);
    const profilesHere = profiles(c).map((x) => [x.id, x.name || x.id]);
    const initialId = a.profile || c.extensionSettings.connectionManager?.selectedProfile || '';
    const picks = new Map([[a.profile, a.override || '']]);
    let profileId = '',
        catalog = [];
    const manual = '__jj_manual__';
    tools.sheet(
        '微信 API',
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
        <label>连接档案<select id="connection">${options([['', '选择聊天补全档案'], ...profilesHere], initialId)}</select></label>
        <label for="profile-models">手机模型</label>
        <input id="model-filter" type="search" placeholder="搜索模型名称" aria-label="搜索模型名称" hidden>
        <div class="model-pick"><select id="profile-models" aria-label="手机模型"></select>${btn('getProfileModels', '拉取模型', '拉取模型')}</div>
        <input id="override" autocomplete="off" spellcheck="false" aria-label="手动填写手机模型" placeholder="手动填写模型 ID" hidden>
        <p class="hint">${profilesHere.length ? '用于单独发送微信，保留正文和档案原设置。' : '请先在酒馆创建聊天补全档案，或选择自定义。'}</p>
        </div>
        <div class="api-limits">
        <label>最近正文（楼）<input type="number" id="story-floors" min="0" step="1" value="${esc(a.storyFloors ?? historyDefaults.storyFloors)}"></label>
        <label>最近微信（条）<input type="number" id="phone-messages" min="0" step="1" value="${esc(a.phoneMessages ?? historyDefaults.phoneMessages)}"></label>
        </div>
        <p class="hint">填 0 读取全部。微信读取人设、已激活的世界书资料、近期正文和相关私聊。应用画面由正文主模型生成。</p>
        ${inputDetails(p.lastInput)}
        <div id="limits"><label>微信回复（tokens，可选）<input type="number" id="tokens" min="1" placeholder="留空跟随接口" value="${esc(a.tokens)}"></label></div>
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
    const picker = find('profile-models'),
        filter = find('model-filter'),
        override = find('override');
    function renderModels(selected = override.value.trim()) {
        const profile = profiles(c).find((x) => x.id === profileId);
        picker.disabled = action('getProfileModels').disabled = !profile;
        const label = !profile ? '先选择连接档案' : profile.model ? '跟随档案 · ' + profile.model : '请选择模型';
        filter.hidden = catalog.length < 12;
        const query = filter.value.trim().toLowerCase();
        const ids = catalog.filter((id) => id.toLowerCase().includes(query));
        const matches = ids.length;
        if (selected && selected !== manual && !ids.includes(selected)) ids.unshift(selected);
        picker.innerHTML = options([['', label], ...ids.map((id) => [id, id]), [manual, '手动填写…']], selected);
        override.hidden = selected !== manual;
        if (query) display('匹配到 ' + matches + ' 个模型');
    }
    function switchProfile() {
        const next = find('connection').value;
        if (profileId) picks.set(profileId, override.value.trim());
        profileId = next;
        catalog = [];
        filter.value = '';
        override.value = picks.get(profileId) || '';
        renderModels();
    }
    switchProfile();
    find('connection').onchange = switchProfile;
    picker.onchange = () => {
        override.hidden = picker.value !== manual;
        if (override.hidden) override.value = picker.value;
        else {
            override.focus();
            override.select();
        }
        if (filter.value) {
            filter.value = '';
            renderModels(picker.value);
        }
    };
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
            storyFloors: find('story-floors').value,
            phoneMessages: find('phone-messages').value,
            tokens: find('tokens').value,
            socialTokens: a.socialTokens,
        };
    }
    const box = v.$('.apibox');
    box.oninput = (e) => {
        running?.abort();
        running = null;
        update();
        if (e.target === filter) renderModels(picker.value);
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
    tools.cancelApi = () => {
        running?.abort();
        running = null;
    };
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
            if (raw.mode === 'custom' && !raw.key && raw.url === a.url) raw.key = savedKey(a);
            if (raw.mode === 'profile' && picker.value === manual && !raw.override && act !== 'getProfileModels')
                return display('请填写模型 ID 或选择跟随档案', true);
            if (act === 'saveApi') {
                if (p.pending) return display('回复进行中，请稍后保存', true);
                saveApi(p, raw);
                v.dismiss();
                v.paint(true);
                return;
            }
            running?.abort();
            const ctl = (running = new AbortController());
            const listing = act === 'getModels' || act === 'getProfileModels';
            // requestReply handles the shorter test timeout itself.
            const timer = listing ? setTimeout(() => ctl.abort(), 30000) : null;
            button.disabled = true;
            try {
                if (listing) {
                    display('正在拉取模型…');
                    const ids = await listModels(c, raw, ctl.signal);
                    if (!box.isConnected || running !== ctl || ctl.signal.aborted) return;
                    if (!ids.length) return display('没有可选模型，可以手动填写', true);
                    if (act === 'getProfileModels') {
                        const profile = profiles(c).find((x) => x.id === raw.profile);
                        if (!profile || profile.id !== find('connection').value) return;
                        catalog = ids;
                        filter.value = '';
                        renderModels();
                        const origin = builtinCatalog(c, profile) ? '酒馆内置' : '已拉取';
                        display(origin + ' ' + ids.length + ' 个模型，点「手机模型」选择');
                        return;
                    }
                    const el = find('models');
                    el.hidden = false;
                    el.innerHTML = options([['', '选择模型'], ...ids.map((x) => [x, x])], raw.model);
                    display('已获取 ' + ids.length + ' 个模型');
                } else {
                    display('正在发送一条短测试消息…');
                    await requestReply(c, resolveApi(c, raw), '', '请只回复 OK。', null, ctl, true);
                    if (box.isConnected && running === ctl) display('连接成功，点保存设置后生效');
                }
            } catch (err) {
                if (running !== ctl || !box.isConnected) return;
                if (listing && ctl.signal.aborted) return display('拉取超时，请重试或手动填写', true);
                throw err;
            } finally {
                clearTimeout(timer);
                if (running === ctl) running = null;
                button.disabled = act === 'getProfileModels' && !find('connection')?.value;
            }
        } catch (err) {
            if (box.isConnected)
                display(err instanceof PhoneApiError ? err.message : '连接失败，请检查档案或接口设置', true);
        }
    };
}
