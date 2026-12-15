import { esc } from './art.js';
import { prepareImage, saveFile } from './attachments.js';
import { stickerArt } from './stickers.js';
import { readStickerFiles } from './sticker-files.js';
import {
    builtInSticker,
    catalog,
    cleanLabel,
    customSticker,
    editSticker,
    removeSticker,
    stickerSrc,
    uniqueName,
} from './sticker-library.js';

export function openStickerEditor(tools, id, builtIn) {
    const { p, v } = tools;
    const serial = p.serial,
        index = builtIn ? id : Number(id);
    const item = builtIn ? builtInSticker(p, index) : p.prefs.stickers[index];
    if (!item || p.guest || !p.enabled) return;
    const image = builtIn
        ? stickerArt(id)
        : '<img alt="" referrerpolicy="no-referrer" src="' + esc(stickerSrc(item)) + '">';
    const hint = builtIn ? '你和角色共用这张表情，释义帮助角色选图。' : '所有聊天共用这张表情，修改后全局生效。';
    tools.sheet(
        '编辑表情',
        `
        <div class="sticker-preview">${image}</div>
        <label>名称<input id="sticker-name" autocomplete="off" placeholder="给表情起个名字"></label>
        <label>释义<textarea id="sticker-meaning" placeholder="例如，看似微笑，其实有点无语"></textarea></label>
        <p class="hint" role="status">${hint}</p>
        <button type="button" id="sticker-save" class="done">保存</button>
        <button type="button" id="sticker-delete">删除表情</button>`,
        'sticker-edit',
    );
    const find = (q) => v.sheet.querySelector(q);
    const name = find('#sticker-name'),
        meaning = find('#sticker-meaning'),
        del = find('#sticker-delete');
    name.value = item.note;
    meaning.value = item.meaning || '';
    const valid = () => serial === p.serial && p.current() && (builtIn || p.prefs.stickers[index] === item);
    const close = () => {
        v.dismiss();
        v.paint(true);
    };
    let deleting = false;
    const reset = () => {
        deleting = false;
        del.textContent = '删除表情';
        find('.hint').textContent = hint;
    };
    name.oninput = meaning.oninput = reset;
    find('#sticker-save').onclick = () => {
        if (!valid()) return close();
        if (editSticker(p, index, builtIn, name.value, meaning.value)) return close();
        find('.hint').textContent = '请输入有效且不重名的表情名称';
        name.focus();
    };
    del.onclick = () => {
        if (!valid()) return close();
        if (deleting) {
            removeSticker(p, index, builtIn);
            return close();
        }
        deleting = true;
        del.textContent = '确认删除';
        find('.hint').textContent = builtIn ? '从本聊天移除，已发送的消息会保留。' : '从所有聊天的表情库删除，已发送的消息会保留。';
    };
}

async function store(p, item, linkOnly, signal) {
    let file;
    if (item.url) {
        if (linkOnly) {
            const img = new Image();
            img.referrerPolicy = 'no-referrer';
            const stop = () => img.removeAttribute('src');
            signal.addEventListener('abort', stop, { once: true });
            const timer = setTimeout(stop, 30000);
            try {
                img.src = item.url;
                await img.decode();
                return item.url;
            } catch {
                throw Error('图片无法打开，请检查原链接');
            } finally {
                clearTimeout(timer);
                signal.removeEventListener('abort', stop);
            }
        }
        const controller = new AbortController();
        const stop = () => controller.abort();
        signal.addEventListener('abort', stop, { once: true });
        const timer = setTimeout(stop, 30000);
        try {
            const response = await fetch(item.url, {
                credentials: 'omit',
                referrerPolicy: 'no-referrer',
                signal: controller.signal,
            });
            if (!response.ok) throw Error();
            file = await response.blob();
        } catch {
            throw Error('下载失败，可改用原链接重试');
        } finally {
            clearTimeout(timer);
            signal.removeEventListener('abort', stop);
        }
    } else file = await item.load();
    signal.throwIfAborted();
    const image = await prepareImage(file, 'sticker');
    signal.throwIfAborted();
    return saveFile(p, image);
}

// Display only visible local thumbnails. Remote links require an explicit
// preview or import, so opening a list cannot silently contact image hosts.
function thumbnails(list, rows, signal) {
    const urls = new Map();
    const show = async (row) => {
        const img = row.el.querySelector('img');
        try {
            const file = await row.item.load();
            if (signal.aborted || !row.visible || urls.has(row)) return;
            const url = URL.createObjectURL(file);
            urls.set(row, url);
            img.src = url;
        } catch {
            img.alt = '读取失败';
        }
    };
    const hide = (row) => {
        const url = urls.get(row);
        if (!url) return;
        URL.revokeObjectURL(url);
        urls.delete(row);
        row.el.querySelector('img').removeAttribute('src');
    };
    const observer = new IntersectionObserver(
        (entries) => {
            for (const entry of entries) {
                const row = rows[entry.target.dataset.index];
                row.visible = entry.isIntersecting;
                if (row.visible) show(row);
                else hide(row);
            }
        },
        { root: list, rootMargin: '100px' },
    );
    for (const row of rows) {
        if (!row.item.url) observer.observe(row.el);
        else {
            const button = row.el.querySelector('button');
            button.onclick = () => {
                const img = row.el.querySelector('img');
                img.src = row.item.url;
                img.hidden = false;
                button.hidden = true;
            };
        }
    }
    signal.addEventListener(
        'abort',
        () => {
            observer.disconnect();
            for (const row of urls.keys()) hide(row);
        },
        { once: true },
    );
}

export async function openStickerImport(tools, files) {
    const { p, v } = tools;
    if (!p.current() || !p.enabled || p.guest) return;
    tools.sheet('导入表情包', '<p class="hint" role="status">正在读取文件…</p>', 'sticker-batch');
    const stamp = tools.epoch,
        serial = p.serial;
    const controller = new AbortController();
    tools.cancelStickers = () => controller.abort();
    const active = () => stamp === tools.epoch && serial === p.serial && p.current() && p.enabled && !p.guest;
    const body = v.sheet.querySelector('.sheetbody');
    let parsed;
    try {
        parsed = await readStickerFiles(files);
    } catch {
        if (active()) body.textContent = '读取失败，请检查文件后重试';
        return;
    }
    if (!active()) return;
    const { items, errors } = parsed;
    const warnings = errors.length
        ? '<details class="hint"><summary>有 ' +
          errors.length +
          ' 项未识别</summary>' +
          errors.map(esc).join('<br>') +
          '</details>'
        : '';
    if (!items.length) {
        body.innerHTML = '<p class="hint">没有找到可导入的图片。请检查图片或链接格式。</p>' + warnings;
        return;
    }
    const remote = items.some((item) => item.url);
    body.innerHTML = `<div class="sticker-count"><span role="status"></span><button type="button" id="sticker-all"></button></div>
        <div class="sticker-list">${warnings}</div>
        ${remote ? '<label class="vision"><input id="sticker-link" type="checkbox">仅保留原链接，显示时访问图床</label>' : ''}
        <button type="button" class="done" id="sticker-import"></button>`;
    const find = (q) => body.querySelector(q);
    const list = find('.sticker-list'),
        status = find('[role=status]'),
        all = find('#sticker-all'),
        submit = find('#sticker-import'),
        link = find('#sticker-link');
    const used = new Set(catalog(p).keys());
    const rows = items.map((item, i) => {
        const el = document.createElement('div');
        el.className = 'sticker-entry';
        el.dataset.index = i;
        el.innerHTML = `<input type="checkbox" aria-label="选择表情" checked>
            <div class="sticker-mini"><img referrerpolicy="no-referrer" alt="无法预览" ${item.url ? 'hidden' : ''}>${item.url ? '<button type="button">预览</button>' : ''}</div>
            <div class="sticker-fields">
                <input class="sn" aria-label="表情名称" placeholder="表情名称">
                <input class="sm" aria-label="表情释义" placeholder="添加释义（可选）">
                <small></small>
            </div>`;
        const check = el.querySelector('input'),
            name = el.querySelector('.sn'),
            meaning = el.querySelector('.sm'),
            tip = el.querySelector('small');
        name.value = uniqueName(item.name, used);
        used.add(name.value);
        meaning.value = item.meaning;
        tip.textContent = item.url ? new URL(item.url).host : item.source;
        list.append(el);
        return { item, el, check, name, meaning, tip };
    });
    thumbnails(list, rows, controller.signal);
    const pending = () => rows.filter((row) => !row.done);
    const selected = () => pending().filter((row) => row.check.checked);
    function update() {
        const count = selected().length;
        status.textContent = '已选 ' + count + ' / ' + pending().length + ' 张';
        all.textContent = count === pending().length ? '取消全选' : '全选';
        submit.textContent = '导入 ' + count + ' 张';
        submit.disabled = !count;
    }
    list.onchange = update;
    all.onclick = () => {
        const checked = selected().length !== pending().length;
        for (const row of pending()) row.check.checked = checked;
        update();
    };
    update();
    submit.onclick = async () => {
        const batch = selected();
        if (!active() || submit.disabled || !batch.length) return;
        const names = new Set(catalog(p).keys());
        all.disabled = submit.disabled = true;
        if (link) link.disabled = true;
        list.inert = true;
        let failed = 0;
        for (const [i, row] of batch.entries()) {
            if (!active()) return;
            submit.textContent = '导入中 ' + (i + 1) + ' / ' + batch.length;
            try {
                const label = cleanLabel(row.name.value);
                if (!label) throw Error('请填写表情名称');
                const name = uniqueName(label, names);
                const src = await store(p, row.item, link?.checked, controller.signal);
                if (!active()) return;
                p.prefs.stickers.push(customSticker(name, row.meaning.value, src));
                names.add(name);
                p.setup({ stickers: p.prefs.stickers });
                row.done = true;
                row.el.remove();
            } catch (err) {
                if (!active()) return;
                failed++;
                row.el.classList.add('import-error');
                row.tip.textContent = err.message || '导入失败';
            }
        }
        if (!active()) return;
        v.panel = 'custom';
        const summary = '已导入 ' + (batch.length - failed) + ' 张';
        if (!failed) {
            v.dismiss();
            v.paint(true);
            v.tip(summary);
            return;
        }
        v.paint(true);
        list.inert = false;
        all.disabled = false;
        if (link) link.disabled = false;
        update();
        status.textContent = summary + '，' + failed + ' 张失败';
        submit.textContent = '重试失败的 ' + failed + ' 张';
        list.querySelector('.import-error')?.scrollIntoView({ block: 'nearest' });
    };
}
