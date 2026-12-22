import { uid } from './engine.js';
import { fileUrl, asData } from './attachments.js';

export class PhoneApiError extends Error {}
const problem = (text) => {
    throw new PhoneApiError(text);
};
export const historyDefaults = { storyFloors: 12, phoneMessages: 48 };
export const modes = ['main', 'custom', 'profile'];
export const independent = (p) => !!p.prefs.api?.mode && p.prefs.api.mode !== 'main';
export function profiles(c) {
    return (c.extensionSettings.connectionManager?.profiles || []).filter((profile) => {
        const route = c.CONNECT_API_MAP?.[profile.api];
        return profile.id && (route ? route.selected === 'openai' : profile.mode === 'cc');
    });
}
export function endpoint(value) {
    let url;
    try {
        url = new URL(String(value).trim());
    } catch {
        problem('请填写完整的 API 地址');
    }
    if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password || url.search || url.hash)
        problem('地址只填 API 根路径，密钥请单独填写');
    return url.href.replace(/\/+$/, '').replace(/\/(?:chat\/completions|models)$/i, '');
}

// Each browser stores only explicitly supplied custom keys, bound to one
// account-specific random ID and endpoint. Neither settings nor chat contains the key.
function vault(opts) {
    if (!opts?.keyId || !opts.url) return null;
    try {
        const storage = opts.remember ? globalThis.localStorage : globalThis.sessionStorage;
        return { storage, key: 'jjphone:api:' + opts.keyId + ':' + opts.url };
    } catch {
        return null;
    }
}
export function savedKey(opts) {
    const item = vault(opts);
    try {
        return item?.storage.getItem(item.key) || '';
    } catch {
        return '';
    }
}
export function forgetKey(opts) {
    const item = vault(opts);
    try {
        item?.storage.removeItem(item.key);
    } catch {
        /* storage disabled */
    }
}
export function resolveApi(c, raw, listing = false) {
    const api = { ...raw };
    if (!modes.includes(api.mode)) problem('请在手机设置中选择回复 API');
    // An empty output setting delegates the choice to the host/provider.
    for (const field of ['socialTokens', 'tokens']) {
        if (api[field] == null || api[field] === '') {
            delete api[field];
            continue;
        }
        api[field] = Number(api[field]);
        if (!Number.isSafeInteger(api[field]) || api[field] < 1) problem('输出长度请留空或填写正整数');
    }
    // The old shared character budget could silently remove entire settings.
    // Output token controls are separate from history selection.
    delete api.budget;
    for (const [key, fallback] of Object.entries(historyDefaults)) {
        const n = api[key] == null || api[key] === '' ? fallback : Number(api[key]);
        if (!Number.isSafeInteger(n) || n < 0) problem('最近楼层和微信条数请填非负整数，0 表示全部');
        api[key] = n;
    }
    if (api.mode === 'main') return api;
    if (api.mode === 'profile') {
        if (!c.ConnectionManagerRequestService?.sendRequest) problem('酒馆的连接管理器不可用');
        const profile = profiles(c).find((x) => x.id === api.profile);
        if (!profile) problem('请选择有效的聊天补全档案');
        if (!listing && !api.override?.trim() && !profile.model) problem('请指定档案使用的模型');
    } else {
        api.url = endpoint(api.url);
        api.model = String(api.model || '').trim();
        if (!listing && !api.model) problem('请填写或拉取模型名称');
        api.key = api.noKey ? '' : String(api.key || savedKey(api)).trim();
        if (!api.noKey && !api.key) problem('请在手机设置中填写独立 API 密钥');
        if (/[\r\n]/.test(api.key)) problem('请检查密钥格式');
    }
    return api;
}
export function saveApi(p, raw) {
    const old = p.prefs.api;
    const next = resolveApi(p.ctx(), raw);
    // Ignore edits to hidden connection fields when switching away.
    if (next.mode !== 'custom') {
        for (const k of ['url', 'model', 'keyId', 'remember', 'noKey']) {
            if (old && k in old) next[k] = old[k];
            else delete next[k];
        }
    }
    if (next.mode === 'custom') {
        next.keyId = uid();
        if (!next.noKey) {
            const item = vault(next);
            try {
                item.storage.setItem(item.key, next.key);
            } catch {
                problem('浏览器无法保存密钥，可改用连接档案');
            }
        }
        forgetKey(old);
    }
    delete next.key;
    p.setup({ api: next });
}
async function customRequest(c, api, signal, params) {
    // Explicit header and non-active secret_id prevent using the main custom connection's key.
    const route = params ? 'generate' : 'status';
    const response = await fetch('/api/backends/chat-completions/' + route, {
        method: 'POST',
        headers: c.getRequestHeaders(),
        signal,
        body: JSON.stringify({
            chat_completion_source: 'custom',
            custom_url: api.url,
            secret_id: 'jjphone-independent',
            custom_include_headers: 'Authorization: ' + JSON.stringify(api.noKey ? '' : 'Bearer ' + api.key),
            ...params,
        }),
    });
    if (!response.ok) problem('独立 API 返回 HTTP ' + response.status + '，请检查地址和权限');
    const body = await response.json();
    if (body?.error) problem('独立 API 返回错误，请检查模型和密钥');
    return body;
}
// These chat providers ship their lists in the host's provider-specific selects.
// Never reuse the custom or OpenRouter dropdown from the currently active connection.
const localCatalog = new Set(['claude', 'ai21', 'vertexai', 'perplexity', 'zai', 'minimax']);
const reverseProxySources = new Set(['openai', 'mistralai', 'makersuite', 'deepseek', 'xai', 'moonshot']);
function profileSource(c, profile) {
    return c.CONNECT_API_MAP?.[profile.api]?.source || profile.api;
}
export function builtinCatalog(c, profile) {
    return localCatalog.has(profileSource(c, profile));
}
async function profileCatalog(c, profile, signal) {
    const source = profileSource(c, profile);
    if (!source) problem('该档案缺少接口类型，请检查酒馆连接档案');
    if (localCatalog.has(source)) {
        const select = globalThis.document?.getElementById('model_' + source + '_select');
        return Array.from(select?.options || [])
            .filter((o) => !o.disabled)
            .map((o) => o.value);
    }
    // Mirror ConnectionManagerRequestService without activating the profile.
    // Only the selected profile's secret ID goes to SillyTavern, never an unrelated key.
    const body = { chat_completion_source: source };
    if (profile['secret-id']) body.secret_id = profile['secret-id'];
    const url = profile['api-url'];
    if (source === 'custom') {
        if (!url) problem('该档案没有保存 API 地址，请先在酒馆更新档案');
        body.custom_url = url;
    }
    if (source === 'siliconflow' && url) body.siliconflow_endpoint = url;
    if (source === 'pollinations' && url) body.pollinations_endpoint = url;
    if (source === 'workers_ai' && profile.workers_ai_account_id)
        body.workers_ai_account_id = profile.workers_ai_account_id;
    if (source === 'azure_openai') {
        for (const key of ['azure_base_url', 'azure_api_version', 'azure_deployment_name'])
            if (profile[key]) body[key] = profile[key];
    }
    if (reverseProxySources.has(source) && profile.proxy && profile.proxy !== 'None') {
        const { proxies } = await import('/scripts/openai.js');
        const proxy = proxies?.find((x) => x.name === profile.proxy);
        if (!proxy) problem('找不到该档案的代理预设，请检查酒馆连接档案');
        body.reverse_proxy = proxy.url;
        body.proxy_password = proxy.password;
    }
    const response = await fetch('/api/backends/chat-completions/status', {
        method: 'POST',
        headers: c.getRequestHeaders(),
        cache: 'no-store',
        signal,
        body: JSON.stringify(body),
    });
    if (!response.ok) problem('拉取模型失败（HTTP ' + response.status + '），请检查档案或手动填写');
    const data = await response.json();
    if (data?.error) problem('该档案未返回模型列表，请检查连接或手动填写');
    return data;
}
export async function listModels(c, raw, signal) {
    const api = resolveApi(c, raw, true);
    if (api.mode === 'main') problem('请先选择酒馆连接档案或自定义 API');
    const body =
        api.mode === 'profile'
            ? await profileCatalog(
                  c,
                  profiles(c).find((p) => p.id === api.profile),
                  signal,
              )
            : await customRequest(c, api, signal);
    const entries = body?.data || body?.models || body;
    if (!Array.isArray(entries)) problem('此接口无法拉取模型，请手填');
    return [
        ...new Set(
            entries
                .map((x) => (typeof x === 'string' ? x : (x?.id ?? x?.name ?? x?.value ?? x?.model)))
                .filter((x) => typeof x === 'string')
                .map((x) => x.trim())
                .filter(Boolean),
        ),
    ].sort();
}
async function inlineImage(src, signal) {
    if (/^data:image\/jpeg;base64,/.test(src)) return src;
    if (!fileUrl(src)) problem('请重新选择图片');
    const r = await fetch(src, { signal, redirect: 'error' });
    if (!r.ok) problem('待发图片读取失败');
    return asData(await r.blob());
}
export async function requestReply(c, api, context, question, image, controller, test = false, instruction = '', stats) {
    const signal = controller.signal;
    const timeout = setTimeout(() => controller.abort(), test ? 25000 : 100000);
    try {
        const messages = [];
        if (context)
            messages.push({
                role: 'system',
                content: instruction + context,
            });
        messages.push({
            role: 'user',
            content: image
                ? [
                      { type: 'text', text: question },
                      { type: 'image_url', image_url: { url: await inlineImage(image, signal) } },
                  ]
                : question,
        });
        const tokens = test ? 32 : api.tokens;
        // A compatible host can extract the reply locally from the same
        // response. This preserves reported usage without another request.
        const rawProfile = api.mode === 'profile' && stats && typeof c.extractMessageFromData === 'function';
        let data;
        if (api.mode === 'profile') {
            const override = api.override?.trim() ? { model: api.override.trim() } : {};
            data = await c.ConnectionManagerRequestService.sendRequest(
                api.profile,
                messages,
                tokens,
                { stream: false, signal, extractData: !rawProfile, includePreset: false, includeInstruct: false },
                override,
            );
        } else if (api.mode === 'custom') {
            data = await customRequest(c, api, signal, {
                messages,
                model: api.model,
                ...(tokens ? { max_tokens: tokens } : {}),
                stream: false,
            });
        } else problem('请先选择独立 API');
        if (signal.aborted) problem('独立 API 请求已取消');
        if (stats) {
            const count = data?.usage?.prompt_tokens ?? data?.usage?.input_tokens ?? data?.usageMetadata?.promptTokenCount;
            if (Number.isSafeInteger(count) && count >= 0) stats.tokens = count;
        }
        let content = rawProfile && !data?.content ? c.extractMessageFromData(data, 'openai') : null;
        content ||= data?.choices?.[0]?.message?.content ?? data?.content;
        if (Array.isArray(content)) content = content.map((x) => x?.text || '').join('');
        if (typeof content !== 'string' || !content.trim()) problem('独立 API 没有返回文字，请检查模型或回复上限');
        return content;
    } catch (e) {
        if (e instanceof PhoneApiError) throw e;
        if (signal.aborted) problem('独立 API 请求超时或已取消');
        problem('独立 API 请求失败，请在手机设置中测试连接');
    } finally {
        clearTimeout(timeout);
    }
}
