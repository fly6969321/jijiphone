// DrawGen 1.8.61 can draw at any site but accepts only its default model.
// For a different model, build one request from that site's settings without writing them back.
import { endpoint, listModels } from './api.js';

export class StudioError extends Error {}

const xiadeng = /^https:\/\/ai01\.teleapi\.top\/draw-api\/v1(?:\/images\/generations)?\/*$/i;
export function builtInModels(url) {
    return xiadeng.test(String(url || '').trim()) ? ['xiadeng-image-1', 'agnes-image-2.5-flash'] : null;
}

function root(site) {
    if (!site.endpoint) throw new StudioError('请先在画室填写这个站点的生图地址');
    if (/[\r\n]/.test(site.key || '')) throw new StudioError('请检查画室中的站点密钥');
    return endpoint(site.endpoint).replace(/\/images\/generations$/i, '');
}
const versioned = (url) => (/\/v\d+$/i.test(url) ? url : url + '/v1');

async function request(ctx, site, url, signal, body) {
    const proxy = site.proxy === true;
    const headers = { Accept: 'application/json' };
    if (body) headers['Content-Type'] = 'application/json';
    if (site.key) headers.Authorization = 'Bearer ' + site.key;
    if (proxy) {
        if (!ctx.getRequestHeaders) throw new StudioError('请检查酒馆代理设置');
        const token = new Headers(ctx.getRequestHeaders()).get('x-csrf-token');
        if (token) headers['X-CSRF-Token'] = token;
        url = '/proxy/' + encodeURIComponent(url);
    }
    return fetch(url, {
        method: body ? 'POST' : 'GET',
        headers,
        signal,
        body: body && JSON.stringify(body),
        cache: 'no-store',
        redirect: 'error',
        credentials: proxy ? 'same-origin' : 'omit',
    });
}

export async function modelList(ctx, site, signal) {
    const fixed = builtInModels(site.endpoint);
    if (fixed) return fixed;
    const base = versioned(root(site));
    // Use the host's custom connection for proxy chat sites. Only the image-specific
    // proxy uses /proxy/ and forwards the key in the Authorization header.
    if (
        site.proxy === true &&
        new URL(base).origin !== 'https://demo.yeelo.fun' &&
        site.channel !== 'images' &&
        !/\/images\/generations\/*$/i.test(site.endpoint)
    ) {
        const models = await listModels(
            ctx,
            { mode: 'custom', url: base, key: site.key, noKey: !site.key },
            signal,
        );
        return cleanModels(models, site.key);
    }
    const res = await request(ctx, site, base + '/models', signal);
    if (!res.ok) throw new StudioError('拉取失败（HTTP ' + res.status + '），可手动填写');
    const data = await res.json();
    const items = [data?.data, data?.models, data].find((v) => Array.isArray(v) && v.length) || [];
    return cleanModels(items, site.key);
}

function cleanModels(items, key) {
    const models = [
        ...new Set(
            items
                .map((m) => (typeof m === 'string' ? m : m?.id || m?.name || m?.model || m?.value))
                .filter((m) => typeof m === 'string')
                .map((m) => m.trim())
                .filter((m) => m && m.length <= 512 && !/[\r\n]/.test(m) && (!key || m !== key)),
        ),
    ];
    if (!models.length) throw new StudioError('站点没有返回模型列表，可手动填写');
    return models;
}

// Some chat relays stream chunks even with stream disabled.
async function readResult(res) {
    if (!res.ok) throw new StudioError('生图失败（HTTP ' + res.status + '），请检查所选站点和模型');
    const raw = await res.text();
    if (!/^\s*data:/m.test(raw)) return JSON.parse(raw);
    let text = '';
    const parts = [],
        images = [];
    for (const line of raw.split(/\r?\n/)) {
        const match = line.match(/^\s*data:\s*(\{.*\})\s*$/);
        if (!match) continue;
        const event = JSON.parse(match[1]);
        if (event.data?.[0]?.b64_json || event.data?.[0]?.url) return event;
        const choice = event.choices?.[0];
        const msg = choice?.delta || choice?.message;
        if (typeof msg?.content === 'string') text += msg.content;
        if (Array.isArray(msg?.content)) parts.push(...msg.content);
        if (Array.isArray(msg?.reasoning_details?.images)) images.push(...msg.reasoning_details.images);
    }
    const message = { content: parts.length ? parts : text, reasoning_details: { images } };
    return { choices: [{ message }] };
}

function taskImage(obj, key = '', depth = 0) {
    if (!obj || depth > 6) return '';
    if (typeof obj === 'string') {
        if (/^data:image\//.test(obj)) return obj;
        if (/^(b64_json|b64|base64|image_base64)$/i.test(key)) return 'data:image/png;base64,' + obj;
        if (
            /^(url|image_?url|output_?url|images?|data|output|results?)$/i.test(key) &&
            /^https?:\/\//.test(obj) &&
            !obj.includes('/images/tasks/')
        )
            return obj;
    } else if (typeof obj === 'object') {
        for (const [name, item] of Object.entries(obj)) {
            const image = taskImage(item, Array.isArray(obj) ? key : name, depth + 1);
            if (image) return image;
        }
    }
    return '';
}

async function taskResult(ctx, site, base, data, signal, valid) {
    const id = [data, data?.data, data?.task, data?.result]
        .map((v) => v?.task_id || v?.taskId || v?.id)
        .find(Boolean);
    const url = base + '/images/tasks/' + encodeURIComponent(id);
    // Only poll the original task. A second submission could be billed again.
    let first = true;
    while (valid() && !signal.aborted) {
        const image = taskImage(data);
        if (image) return image;
        const failed = [data, data?.data, data?.task, data?.result, data?.output].some(
            (v) =>
                v?.error ||
                /fail|error|cancel|reject|timeout|expired|abort|success|complete|done|finish|succeed/i.test(
                    v?.status || v?.state || v?.task_status || v?.taskStatus || v?.phase,
                ),
        );
        if (!id || failed) break;
        if (!first) await new Promise((resolve) => setTimeout(resolve, 2000));
        if (!valid() || signal.aborted) break;
        first = false;
        const res = await request(ctx, site, url, signal);
        if (res.status === 429 || res.status >= 500) continue;
        data = await readResult(res);
    }
    throw new StudioError('未取得生图结果，请先检查站点任务记录');
}

export async function renderModel(ctx, site, model, prompt, d, valid) {
    const fixed = builtInModels(site.endpoint);
    if (fixed && !fixed.includes(model)) throw new StudioError('该站不支持此模型，请重新选择');
    const url = root(site);
    const asyncSite = new URL(url).origin === 'https://demo.yeelo.fun' && model === 'gpt-image-2.6';
    const base = asyncSite ? versioned(url) : url;
    const images =
        !!fixed || asyncSite || site.channel === 'images' || /\/images\/generations\/*$/i.test(site.endpoint);
    const size = d.normalizeGenSize(site.size, !!fixed);
    const quality = site.quality || undefined;
    const seconds = Number(ctx.extensionSettings?.['st-drawgen']?.genTimeout) || 300;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), Math.max(30, seconds) * 1000);
    const { signal } = controller;
    try {
        let response;
        if (images) {
            const body = fixed
                ? { prompt, size, model: model === fixed[0] ? undefined : model }
                : {
                      model,
                      prompt,
                      size,
                      n: 1,
                      quality,
                      response_format: site.responseFormat === 'url' ? 'url' : 'b64_json',
                  };
            if (asyncSite)
                Object.assign(body, {
                    async: true,
                    output_format: 'png',
                    quality: quality || 'auto',
                    response_format: 'url',
                });
            response = await request(ctx, site, base + '/images/generations', signal, body);
        } else {
            const messages = [{ role: 'user', content: [{ type: 'text', text: prompt }] }];
            if (site.proxy === true) {
                response = await fetch('/api/backends/chat-completions/generate', {
                    method: 'POST',
                    headers: ctx.getRequestHeaders(),
                    signal,
                    redirect: 'error',
                    body: JSON.stringify({
                        chat_completion_source: 'custom',
                        custom_url: base,
                        secret_id: 'jjphone-independent',
                        custom_include_headers:
                            'Authorization: ' + JSON.stringify(site.key ? 'Bearer ' + site.key : ''),
                        model,
                        messages,
                        stream: false,
                    }),
                });
            } else {
                response = await request(ctx, site, base + '/chat/completions', signal, {
                    model,
                    messages,
                    size,
                    quality,
                });
            }
        }
        const data = await readResult(response);
        const src =
            d.imgUrlFromGen(data) ||
            d.imgUrlFromChat(data) ||
            (asyncSite && (await taskResult(ctx, site, base, data, signal, valid)));
        if (!src || !/^(https?:\/\/|data:image\/(jpeg|png|gif|webp);base64,)/i.test(src))
            throw new StudioError('模型没有返回可用图片，请检查是否为生图模型');
        if (valid()) return await d.normalizeImageToDataUrl(src, signal);
    } finally {
        clearTimeout(timer);
    }
}
