import { hash } from './engine.js';
import { esc, icon } from './art.js';
import { fileUrl, prepareImage, saveFile } from './attachments.js';

const list = (value) => (Array.isArray(value) ? value : []);

// Old chats only know their own backgrounds. Collect them as their owner visits
// the album, without restoring pictures the owner has removed in another chat.
export function wallpaperAlbum(p) {
    if (p.guest || !p.current()) return [];
    const { wallpaper, removedWallpapers } = p.prefs;
    const wallpapers = list(p.prefs.wallpapers);
    const removed = new Set(list(removedWallpapers));
    const paths = new Set();
    const add = (src) => {
        const path = typeof src === 'string' && fileUrl(src);
        if (path && !removed.has(hash(path))) paths.add(path);
    };
    wallpapers.forEach(add);
    add(wallpaper);
    for (const profile of p.db.profiles) if (profile?.owner === p.me) add(profile.background);
    const photos = [...paths];
    if (photos.length !== wallpapers.length || photos.some((src, i) => src !== wallpapers[i]))
        p.setup({ wallpapers: photos });
    return photos;
}

export function removeWallpaper(p, src) {
    if (p.guest || !p.current() || !src) return;
    const photos = wallpaperAlbum(p);
    if (!photos.includes(src)) return;
    p.setup({
        wallpapers: photos.filter((path) => path !== src),
        removedWallpapers: [...list(p.prefs.removedWallpapers), hash(src)],
    });
}

export function applyWallpaper(p, who, src) {
    if (p.guest || !p.current() || (src && !wallpaperAlbum(p).includes(src))) return;
    if (who) {
        const profile = p.profile(who, true);
        if (src) profile.background = src;
        else delete profile.background;
        p.save();
    } else {
        p.setup(src ? { wall: 'custom', wallpaper: src } : { wall: 0, wallpaper: '' });
    }
}

export function openWallpapers(tools, who = '') {
    const { p, v } = tools;
    if (p.guest || !p.current()) return;
    const title = who ? '聊天背景' : '手机壁纸';
    const active = fileUrl(
        who ? p.profile(who).background : p.prefs.wall === 'custom' ? p.prefs.wallpaper : '',
    );
    let photos = wallpaperAlbum(p);
    let selected = photos.includes(active) ? active : '';
    tools.sheet(
        title,
        `
        <input type="file" id="wall-input" accept="image/*" multiple hidden>
        <div class="wall-grid"></div>`,
        'wall-picker',
    );
    const panel = v.sheet.querySelector('.wall-picker');
    const find = (selector) => panel.querySelector(selector);
    const input = find('#wall-input'),
        grid = find('.wall-grid');
    const { epoch } = tools,
        { serial } = p;
    const valid = () =>
        epoch === tools.epoch &&
        serial === p.serial &&
        p.current() &&
        !p.guest &&
        panel.isConnected &&
        (!who || v.who === who);
    panel.insertAdjacentHTML('beforeend', '<div class="wall-actions"></div>');
    const actions = find('.wall-actions');
    let busy = false;
    function select(src) {
        selected = src;
        grid.querySelectorAll('[data-photo]').forEach((b) =>
            b.setAttribute('aria-pressed', String(photos[b.dataset.photo] === src)),
        );
        if (!active && !photos.length) {
            actions.textContent = '照片可多选，所有聊天窗口共用这个相册';
            return;
        }
        actions.innerHTML = `
            <button class="wall-reset" ${active ? '' : 'disabled'}>恢复默认</button>
            <button class="wall-remove" aria-label="移出相册" ${src ? '' : 'disabled'}>${icon('Trash2', 18)}</button>
            <button class="wall-apply" ${src && src !== active ? '' : 'disabled'}>${src && src === active ? '使用中' : who ? '设为聊天背景' : '设为壁纸'}</button>`;
    }
    function render() {
        grid.innerHTML =
            `<button class="wall-add">${icon('Plus', 24)}添加照片</button>` +
            photos
                .map(
                    (src, i) => `<button data-photo="${i}" aria-label="照片 ${i + 1}">
            <img loading="lazy" decoding="async" src="${esc(src)}" alt="">
            ${src === active ? '<span>使用中</span>' : ''}
            <i>${icon('Check', 13, 3)}</i></button>`,
                )
                .join('');
        select(selected);
    }
    render();
    grid.onclick = (e) => {
        const b = e.target.closest('button');
        if (!b || busy || !valid()) return;
        if (b.matches('.wall-add')) input.click();
        else select(photos[b.dataset.photo]);
    };
    actions.onclick = (e) => {
        const b = e.target.closest('button');
        if (!b || b.disabled || busy || !valid()) return;
        if (b.matches('.wall-remove')) {
            actions.innerHTML =
                '<button class="wall-cancel">取消</button><span>保留已设置的背景</span><button class="wall-confirm">移出相册</button>';
        } else if (b.matches('.wall-confirm')) {
            removeWallpaper(p, selected);
            photos = wallpaperAlbum(p);
            selected = photos.includes(active) ? active : '';
            render();
        } else if (b.matches('.wall-cancel')) select(selected);
        else if (b.matches('.wall-reset, .wall-apply')) {
            applyWallpaper(p, who, b.matches('.wall-reset') ? '' : selected);
            v.dismiss();
            v.paint(true);
        }
    };
    input.onchange = async () => {
        const files = [...input.files];
        input.value = '';
        if (!files.length || busy || !valid()) return;
        busy = true;
        let added = 0,
            failure = '';
        // Decode one photo at a time on mobile. Keep only the resulting file
        // paths in settings, and never apply a batch to the current wallpaper.
        for (const [i, file] of files.entries()) {
            actions.textContent = `正在添加 ${i + 1} / ${files.length}`;
            try {
                const blob = await prepareImage(file, 'wallpaper');
                if (!valid()) return;
                const src = await saveFile(p, blob);
                if (!valid()) return;
                const paths = list(p.prefs.wallpapers);
                photos = [...paths.slice(0, added), src, ...paths.slice(added)];
                p.setup({ wallpapers: photos });
                if (!added) selected = src;
                added++;
            } catch (e) {
                if (!valid()) return;
                failure = e.message || '图片保存失败';
            }
        }
        busy = false;
        render();
        find('.sheetbody').scrollTop = 0;
        if (failure) v.tip(added ? `已添加 ${added} 张，${files.length - added} 张失败` : failure);
    };
}
