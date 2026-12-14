import { btn, esc, icon } from './art.js';
import {
    fetchStudioModels,
    savedModels,
    studioAvailable,
    studioChoice,
    studioSites,
    studioStyles,
    supportsModels,
    StudioError,
} from './studio-bridge.js';

const tabs = { photo: '微信照片', social: '应用配图' };
const manual = '__jj_manual__';
const option = (value, label, current) =>
    `<option value="${esc(value)}" ${current === value ? 'selected' : ''}>${esc(label)}</option>`;
const follow = (name) => '跟随画室' + (name ? ' · ' + name : '');

export function siteLabel(p) {
    const a = studioChoice(p.prefs, 'photo'),
        b = studioChoice(p.prefs, 'social');
    if (a.site !== b.site || a.model !== b.model || a.style !== b.style) return '分别设置';
    if (a.model || a.style) return '独立设置';
    return a.site ? studioSites().find((s) => s.id === a.site)?.name || '需重选' : '跟随画室';
}

function choices(items, current, noun) {
    const groups = new Map();
    for (const item of items) {
        const key = item.group || '';
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push(option(item.id, item.name, current));
    }
    let html = option('', follow(items.find((s) => s.active)?.name), current);
    if (current && !items.some((s) => s.id === current))
        html += option(current, '原' + noun + '不可用，请重选', current);
    for (const [name, entries] of groups)
        html += name ? `<optgroup label="${esc(name)}">${entries.join('')}</optgroup>` : entries.join('');
    return html;
}

export function openSites(tools) {
    const { p, v } = tools;
    if (p.guest) return v.tip('请回到自己的手机设置');
    const sites = studioSites(),
        styles = studioStyles();
    const active = sites.find((s) => s.active);
    const canPick = supportsModels() && !!sites.length;
    const draft = { photo: studioChoice(p.prefs, 'photo'), social: studioChoice(p.prefs, 'social') };
    const lists = new Map();
    let tab = 'photo',
        pending;
    tools.sheet(
        '画室生图站',
        `<div class="studio-sites">
        <div class="studio-tabs">${Object.entries(tabs)
            .map(
                ([key, title]) =>
                    `<button type="button" data-tab="${key}">${icon(key === 'photo' ? 'Camera' : 'Image', 16)}${title}</button>`,
            )
            .join('')}</div>
        <p class="studio-scope"></p>
        <div class="studio-fields"></div>
        <p class="studio-info"></p>
        ${btn('sites-save', '保存设置', '保存设置', '', 'done')}</div>`,
    );
    const box = v.sheet.querySelector('.studio-sites');
    const find = (selector) => box.querySelector(selector);
    const fields = find('.studio-fields');
    find('.studio-info').textContent = canPick
        ? '两页一起保存，不影响画室的生图设置。'
        : studioAvailable()
          ? '请更新咕叽画室至 1.8.61 或以上并刷新酒馆，才能独立选择模型和画风。'
          : '请先启用咕叽画室并配置生图站。';
    const cancel = () => {
        pending?.abort();
        pending = null;
    };
    tools.cancelApi = cancel;
    function render() {
        cancel();
        const a = draft[tab];
        for (const button of box.querySelectorAll('[data-tab]'))
            button.setAttribute('aria-pressed', String(tab === button.dataset.tab));
        find('.studio-scope').textContent =
            tab === 'photo' ? '用于微信私聊和朋友圈照片' : '用于微博、小红书等应用的画室配图';
        const site = a.site ? sites.find((s) => s.id === a.site) : active;
        const id = site?.id;
        fields.innerHTML = `
          <div><label for="${tab}Site">生图站</label>
          <select id="${tab}Site">${choices(sites, a.site, '站点')}</select></div>
          <div><div class="studio-line"><label for="${tab}Model">生图模型</label>
          <button type="button" class="studio-fetch" ${canPick && id ? '' : 'disabled'}>${icon('RefreshCw', 13)}<span>拉取模型</span></button></div>
          <input class="studio-filter" type="search" placeholder="搜索模型" aria-label="搜索模型" hidden>
          <select id="${tab}Model" ${canPick && id ? '' : 'disabled'}></select>
          <input class="studio-manual" placeholder="填写模型 ID" aria-label="填写模型 ID" autocomplete="off" spellcheck="false" maxlength="512" hidden>
          <small role="status" hidden></small></div>
          <div><label for="${tab}Style">画风</label>
          <input type="search" class="studio-style-filter" placeholder="搜索画风或分组" aria-label="搜索画风或分组" ${styles.length > 12 ? '' : 'hidden'}>
          <select id="${tab}Style" ${(canPick && styles.length) || a.style ? '' : 'disabled'}>${choices(styles, a.style, '画风')}</select></div>`;
        const station = find('#' + tab + 'Site'),
            model = find('#' + tab + 'Model'),
            style = find('#' + tab + 'Style');
        const input = find('.studio-manual'),
            filter = find('.studio-filter'),
            pull = find('.studio-fetch');
        const status = find('small');
        function note(message, error = false) {
            status.hidden = !message;
            status.textContent = message;
            status.classList.toggle('is-error', error);
        }
        const models = () => {
            const list = lists.get(id) || (id ? savedModels(id) : []);
            filter.hidden = list.length <= 12;
            const current = a.manual ? manual : a.model;
            const search = filter.value.trim().toLowerCase();
            const matches = list.filter((m) => m.toLowerCase().includes(search));
            const fallback = site?.model ? '站点默认 · ' + site.model : '跟随站点默认模型';
            model.innerHTML =
                option('', fallback, current) +
                (a.model && !matches.includes(a.model) ? option(a.model, a.model, current) : '') +
                matches.map((m) => option(m, m, current)).join('') +
                option(manual, '手动填写…', current);
            input.hidden = !a.manual;
            if (a.manual) input.value = a.model;
            if (a.model && (!canPick || !id)) {
                model.disabled = false;
                model.querySelector('option:last-child').disabled = true;
            }
        };
        models();
        station.onchange = () => {
            a.site = station.value;
            a.model = '';
            a.manual = false;
            render();
        };
        model.onchange = () => {
            a.manual = model.value === manual;
            if (!a.manual) a.model = model.value;
            if (model.value && !a.site) {
                a.site = id;
                station.value = id;
                note('已固定使用「' + site.name + '」的模型');
            } else {
                note('');
            }
            input.hidden = !a.manual;
            if (a.manual) {
                input.value = a.model;
                input.focus();
            }
        };
        input.oninput = () => {
            a.model = input.value;
        };
        filter.oninput = models;
        find('.studio-style-filter').oninput = (event) => {
            const query = event.target.value.trim().toLowerCase();
            style.innerHTML = choices(
                styles.filter(
                    (s) =>
                        s.id === a.style ||
                        s.active ||
                        (s.group + ' ' + s.name).toLowerCase().includes(query),
                ),
                a.style,
                '画风',
            );
        };
        style.onchange = () => {
            a.style = style.value;
        };
        pull.onclick = async () => {
            const task = (pending = new AbortController());
            const timer = setTimeout(() => task.abort(), 30000);
            pull.disabled = true;
            pull.querySelector('span').textContent = '拉取中…';
            note('');
            try {
                const found = await fetchStudioModels(p.ctx(), id, task.signal);
                if (pending !== task) return;
                if (task.signal.aborted) return note('拉取超时，请重试或手动填写', true);
                lists.set(id, found);
                filter.value = '';
                models();
                if (a.model && !a.manual && !found.includes(a.model))
                    note('当前模型未出现在新列表中，已保留原选择', true);
                else note('共 ' + found.length + ' 个模型，请从列表选择');
            } catch (error) {
                if (pending !== task) return;
                note(
                    error instanceof StudioError
                        ? error.message
                        : task.signal.aborted
                          ? '拉取超时，请重试或手动填写'
                          : '拉取失败，请检查画室站点或手动填写',
                    true,
                );
            } finally {
                clearTimeout(timer);
                if (pending === task) {
                    pending = null;
                    pull.disabled = false;
                    pull.querySelector('span').textContent = '拉取模型';
                }
            }
        };
    }
    for (const button of box.querySelectorAll('[data-tab]'))
        button.onclick = () => {
            if (tab === button.dataset.tab) return;
            tab = button.dataset.tab;
            render();
        };
    find('[data-act="sites-save"]').onclick = () => {
        const opts = {};
        for (const [key, a] of Object.entries(draft)) {
            const missing =
                (a.site && !studioSites().some((s) => s.id === a.site) && '站点不可用，请重选') ||
                (a.style && !studioStyles().some((s) => s.id === a.style) && '画风不可用，请重选') ||
                (a.manual && !a.model.trim() && '请填写模型 ID');
            if (missing) {
                tab = key;
                render();
                return v.tip(tabs[key] + ' · ' + missing);
            }
            opts[key + 'Site'] = a.site;
            opts[key + 'Model'] = a.model.trim();
            opts[key + 'Style'] = a.style;
        }
        p.setup(opts);
        v.dismiss();
        v.paint(true);
        v.tip('已保存生图设置');
    };
    render();
}
