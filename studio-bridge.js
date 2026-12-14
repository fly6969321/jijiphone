// DrawGen 1.8.61 exposes site selection publicly. Isolate access to its version-specific
// helpers here. Never switch the active profile, change a preset or patch global fetch.
import { modelList, renderModel, builtInModels, StudioError } from './studio-client.js';

export { StudioError };

const helpers = () => globalThis.__sdgDebug;
export const studioAvailable = () =>
    typeof globalThis.jijiDrawgen?.draw === 'function' || typeof helpers()?.generateImage === 'function';

export function studioChoice(prefs, kind) {
    const get = (key) => String(prefs[kind + key] || '').trim();
    return { site: get('Site'), model: get('Model'), style: get('Style') };
}

export function studioSites() {
    try {
        return (globalThis.jijiDrawgen?.listSites() || [])
            .filter((s) => typeof s?.id === 'string' && s.id)
            .map(({ id, name, model, active }) => ({ id, name: name || '未命名站点', model, active }));
    } catch {
        return [];
    }
}

export function studioStyles() {
    try {
        const d = helpers();
        const active = d.activePreset('style')?.id;
        return d
            .getPresets('style')
            .filter((s) => typeof s?.id === 'string' && s.id)
            .map((s) => ({
                id: s.id,
                name: s.name || '未命名画风',
                group: d.styleGroupOf?.(s) || '',
                active: s.id === active,
            }));
    } catch {
        return [];
    }
}

export function supportsModels() {
    const d = helpers();
    return [
        'getProfiles',
        'buildFinalPrompt',
        'normalizeGenSize',
        'imgUrlFromGen',
        'imgUrlFromChat',
        'normalizeImageToDataUrl',
        'persistGenImage',
    ].every((key) => typeof d?.[key] === 'function');
}

function profile(id) {
    const site = helpers()
        ?.getProfiles?.('gen')
        ?.find((s) => s.id === id);
    if (!site || !studioSites().some((s) => s.id === id))
        throw new StudioError('所选站点不可用，请重新选择生图站');
    return site;
}

export function savedModels(id) {
    try {
        const site = profile(id);
        return (
            builtInModels(site.endpoint) || [
                ...new Set(
                    [site.model, ...(site.models || [])].filter((m) => typeof m === 'string' && m.trim()),
                ),
            ]
        );
    } catch {
        return [];
    }
}

export async function fetchStudioModels(ctx, id, signal) {
    const site = profile(id);
    const models = await modelList(ctx, site, signal);
    const current = profile(id);
    if (current.key !== site.key || current.endpoint !== site.endpoint || current.proxy !== site.proxy)
        throw new StudioError('画室中的站点已修改，请重新拉取');
    return models;
}

// Keep each preset's own common block and the same placeholder rules as DrawGen.
function photoPrompt(d, desc, styleId) {
    if (!styleId) return d.buildFinalPrompt(desc, null);
    const preset = d.getPresets?.('style')?.find((s) => s.id === styleId);
    if (!preset) throw new StudioError('所选画风已移除，请重新选择画风');
    const raw = String(preset.value || '').trim() || '{Description}';
    const common = d.styleCommonText(preset, raw);
    const template = d
        .applyCommonPlaceholder(raw, common)
        .replace(/^\s*<([A-Za-z][\w-]*)\s*>([\s\S]*)<\/\1\s*>\s*$/, '$2');
    const core = d.buildStyleCore(template, desc.trim(), null).trim();
    return common && !raw.includes('{Common}') ? [core, common].filter(Boolean).join('\n\n') : core;
}

export async function drawPhoto(ctx, desc, { site, model, style }, valid = () => true) {
    const bridge = globalThis.jijiDrawgen;
    const d = helpers();
    const selected = studioSites().find((s) => s.id === site);
    if (site && (!selected || !bridge?.draw))
        throw new StudioError('所选站点不可用，请更新画室或重新选择生图站');
    if (model && !site) throw new StudioError('请为手机模型重新指定生图站');
    const override = model && model !== selected?.model;
    if (!override && !style)
        return bridge?.draw ? bridge.draw(desc, site || undefined) : d.generateImage(desc, null);

    if (!supportsModels() || (style && !studioStyles().some((s) => s.id === style)))
        throw new StudioError('画室或所选画风不可用，请检查生图设置');
    const prompt = photoPrompt(d, desc, style);
    if (!prompt) throw new StudioError('所选画风没有可用的生图提示词');

    // If only the style differs, let DrawGen handle the entire site protocol.
    const image = override
        ? await renderModel(ctx, profile(site), model, prompt, d, valid)
        : (await d.genImageUnified(prompt, site || undefined)).image;
    if (!valid()) return;
    return { image: await d.persistGenImage(image) };
}
