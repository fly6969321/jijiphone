import { aperture, avatar, btn, esc, icon } from './art.js';
import { fileUrl, prepareImage, saveFile } from './attachments.js';
import { inboxItems } from './inbox.js';
import { applyPhoto, removeWallpaper, wallpaperAlbum } from './wallpapers.js';

const presets = ['晚霞', '晴海', '月夜'];
const labels = {
    wall: '桌面与锁屏',
    background: '聊天背景',
    groupBackground: '群聊背景',
    avatar: '头像',
    momentCover: '朋友圈封面',
};

function currentPhoto(p, target) {
    if (target) return fileUrl(p.profile(target.who)[target.kind]);
    return p.prefs.wall === 'custom' ? fileUrl(p.prefs.wallpaper) : '';
}

export function albumView(v, header) {
    const { p, albumTarget: target } = v;
    if (p.guest || !p.current())
        return header('相册') + '<main class="empty">请回到自己的手机查看相册</main>';
    const photos = wallpaperAlbum(p);
    const active = currentPhoto(p, target);
    const reset = target && active ? btn('album-reset', '恢复默认', '恢复默认') : '';
    const add = btn('album-add', '添加照片', icon('Plus', 25) + '添加照片', '', 'album-add');
    const progress = v.tools?.albumProgress;
    const heading = target ? (target.who === p.me ? '我的' : target.who + '的') + labels[target.kind] : '我的照片';
    const grid = photos.map((src, i) => btn(
        'album-photo',
        '照片 ' + (i + 1),
        `<img loading="lazy" decoding="async" alt="" src="${esc(src)}">` +
            (src === active ? `<span>${target ? '使用中' : '当前壁纸'}</span>` : ''),
        src,
    )).join('');
    const defaults = presets.map((name, i) => btn(
        'album-preset', name, `<span>${name}</span>` +
            (!active && (p.prefs.wall ?? 0) === i ? '<i aria-label="当前壁纸">' + icon('Check', 13, 3) + '</i>' : ''),
        i, 'wall' + i,
    )).join('');
    return header('相册') + `<main class="album">
        <div class="album-heading"><b>${esc(heading)}</b>${reset || '<small>' + photos.length + ' 张</small>'}</div>
        <div class="album-grid">${progress ? '<div role="status">' + esc(progress) + '</div>' : add}${grid}</div>
        ${photos.length || progress ? '' : '<p>可一次添加多张照片，所有聊天共用</p>'}
        ${target ? '' : '<div class="album-heading"><b>系统壁纸</b></div><div class="album-grid presets">' + defaults + '</div>'}
    </main>`;
}

// A transient picker is opened from the page that will use the photo.
// Return there on success. Browsing from the dock stays in the album.
function apply(tools, src, kind, who) {
    const { p, v } = tools;
    if (!applyPhoto(p, kind, who, src)) return v.tip('照片或对话已变化，请重新选择');
    if (v.albumTarget) v.back();
    else {
        v.dismiss();
        v.paint(true);
    }
    v.tip((src ? '已设置' : '已恢复默认') + labels[kind]);
}

function choosePerson(tools, src, kind) {
    const { p, v } = tools;
    const names = p.contacts();
    const targets = names.map((who) => ({ kind, who }));
    if (kind === 'background') {
        const groups = new Set(inboxItems(p, '微信群').filter((e) => e.member).map((e) => e.title));
        for (const who of groups) targets.push({ kind: 'groupBackground', who });
    } else targets.unshift({ kind, who: p.me });
    if (!targets.length) return v.tip('还没有可设置背景的聊天');
    const rows = targets.map((item, i) => {
        const group = item.kind === 'groupBackground';
        const label = group ? item.who + ' · 群聊' : item.who === p.me ? '我 · ' + p.me : item.who;
        return `<button type="button" class="person" data-person="${i}">
            ${group ? icon('UsersRound', 36) : avatar(item.who, p, 36)}
            <span>${esc(label)}</span>${currentPhoto(p, item) === src ? icon('Check', 19) : ''}
        </button>`;
    });
    tools.sheet('设置' + labels[kind], rows.join(''), 'album-people');
    v.$('.album-people .sheetbody').onclick = (e) => {
        const b = e.target.closest('[data-person]');
        if (!b) return;
        const item = targets[b.dataset.person];
        apply(tools, src, item.kind, item.who);
    };
}

function showPhoto(tools, src) {
    const { p, v } = tools;
    const target = v.albumTarget;
    if (!wallpaperAlbum(p).includes(src)) return;
    const current = currentPhoto(p, target) === src;
    const actions = target
        ? `<button type="button" class="album-apply" ${current ? 'disabled' : ''}>
            ${current ? '使用中' : '设为' + labels[target.kind]}</button>`
        : '<div class="album-uses">' + [
            ['wall', icon('Smartphone')],
            ['background', icon('MessagesSquare')],
            ['momentCover', aperture],
            ['avatar', icon('UserRound')],
        ].map(([kind, mark]) => `<button type="button" data-use="${kind}">${mark}${labels[kind]}</button>`).join('') + '</div>';
    tools.sheet(target ? labels[target.kind] : '照片',
        `<img class="album-preview ${target?.kind || ''}" alt="照片预览" src="${esc(src)}">${actions}`,
        'album-sheet');
    const panel = v.$('.album-sheet');
    if (!target) panel.querySelector('header span').innerHTML =
        '<button type="button" class="hit album-delete" aria-label="移出相册">' + icon('Trash2', 18) + '</button>';
    panel.onclick = (e) => {
        const b = e.target.closest('button');
        if (!b || b.disabled) return;
        if (b.matches('.album-delete')) {
            tools.sheet('移出相册', '<p>已设置的背景、头像和酒馆中的文件都会保留。</p>' +
                '<button type="button" class="album-apply danger">确认移出</button>');
            v.$('.album-apply').onclick = () => {
                removeWallpaper(p, src);
                v.dismiss();
                v.paint(true);
            };
        } else if (b.matches('.album-apply')) apply(tools, src, target.kind, target.who);
        else if (b.dataset.use === 'wall') apply(tools, src, 'wall');
        else if (b.dataset.use) choosePerson(tools, src, b.dataset.use);
    };
}

export function albumAction(tools, action, id) {
    const { v, p } = tools;
    if (v.route !== 'album' || !p.enabled || p.guest || !p.current() || tools.albumProgress) return;
    if (action === 'album-add') tools.choose('album');
    if (action === 'album-photo') showPhoto(tools, id);
    if (action === 'album-reset' && v.albumTarget) apply(tools, '', v.albumTarget.kind, v.albumTarget.who);
    if (action === 'album-preset' && !v.albumTarget && presets[Number(id)]) {
        p.setup({ wall: Number(id) });
        v.paint(true);
        v.tip('已设置桌面与锁屏');
    }
}

export async function importPhotos(tools, files) {
    const { v, p, epoch } = tools;
    const { serial } = p;
    const valid = () => v.route === 'album' && tools.epoch === epoch && p.serial === serial &&
        p.enabled && !p.guest && p.current();
    if (!valid() || !files.length || tools.albumProgress) return;
    let added = 0, failure = '';
    // Android devices can run out of memory decoding several camera images
    // concurrently. Only store verified file paths, never the image bytes.
    for (const [i, file] of files.entries()) {
        tools.albumProgress = `正在添加 ${i + 1}/${files.length}`;
        if (!i) v.paint(true);
        else v.$('.album-grid [role="status"]').textContent = tools.albumProgress;
        try {
            const blob = await prepareImage(file, 'wallpaper');
            if (!valid()) return;
            const src = await saveFile(p, blob);
            if (!valid()) return;
            const photos = wallpaperAlbum(p);
            photos.splice(added++, 0, src);
            p.setup({ wallpapers: photos });
        } catch (e) {
            if (!valid()) return;
            failure = e.message || '图片保存失败';
        }
    }
    tools.albumProgress = '';
    v.paint();
    if (failure) v.tip(added ? `已添加 ${added} 张，${files.length - added} 张失败` : failure);
}
