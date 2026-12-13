import { stickerSrc } from './sticker-library.js';
import { btn, esc, icon } from './art.js';
import { fileUrl } from './attachments.js';
import { studioAvailable } from './studio.js';

const control = (a, label, glyph, id, cls = '') =>
    btn(a, label, icon(glyph, 22) + '<span>' + label + '</span>', id, cls);
export function photoViewer(tools, e, id) {
    const { v, p } = tools;
    const src = stickerSrc(e);
    const album =
        e.kind === 'msg'
            ? p.history(v.who).filter((x) => x.format === 'photo' && !x.recalled && fileUrl(x.media))
            : [];
    const index = album.findIndex((x) => x.id === id);
    const draw =
        e.format !== 'sticker' &&
        !p.guest &&
        e.note &&
        (e.app || e.kind === 'moment' || (e.to === p.me && e.from !== p.me));
    const waiting = p.studio.jobs.has(e.photoId || id);
    const failed = p.studio.errors.has(e.photoId || id);
    const starred = p.db.stars.includes(id);
    const error = failed ? '生成失败，请重试' : !studioAvailable() ? '请先启用叽叽画室' : '照片待生成';
    const picture = src
        ? '<img referrerpolicy="no-referrer" draggable="false" alt="照片" src="' + esc(src) + '">'
        : '<div class="film-empty">' +
          icon(waiting ? 'Loader' : 'Image', 40) +
          '<span>' +
          (waiting ? '正在生成照片…' : draw ? error : '暂无照片') +
          '</span></div>';
    const actions = [
        draw && !waiting ? control('drawPhoto', src ? '重画' : '生成', 'RefreshCw', id) : '',
        src
            ? '<a referrerpolicy="no-referrer" ' +
              (e.stickerUrl ? 'target="_blank" rel="noopener noreferrer"' : 'download') +
              ' href="' +
              esc(src) +
              '" aria-label="保存到设备">' +
              icon('Download', 22) +
              '<span>保存</span></a>'
            : '',
        src && index >= 0 && !p.guest
            ? control('photoStar', starred ? '已收藏' : '收藏', 'Star', id, starred ? 'marked' : '') +
              control('forward', '转发', 'CornerUpRight', id)
            : '',
    ].join('');
    v.dismiss();
    v.sheet.hidden = false;
    v.sheet.innerHTML =
        '<div class="film" data-photo-id="' +
        esc(id) +
        '" role="dialog" aria-label="查看照片"><div class="film-head">' +
        btn('cancel', '关闭照片', icon('X', 24)) +
        '<span>' +
        (index >= 0 && album.length > 1 ? index + 1 + ' / ' + album.length : '') +
        '</span></div><div class="film-stage">' +
        picture +
        '</div><div class="film-status" role="status">' +
        (src && waiting ? '正在重画…' : src && failed ? '重画失败，已保留原图' : '') +
        '</div><div class="film-controls">' +
        actions +
        '</div><i></i></div>';
    if (!src) return;
    const stage = v.$('.film-stage'),
        img = stage.querySelector('img');
    img.onerror = () => {
        if (stage.isConnected) v.$('.film-status').textContent = '图片已失效';
    };
    const next = (dir) => {
        const item = album[index + dir];
        if (index >= 0 && item) tools.viewMedia(item.id, false);
    };
    stage.tabIndex = 0;
    stage.onkeydown = (ev) => {
        if (ev.key === 'ArrowRight') next(1);
        if (ev.key === 'ArrowLeft') next(-1);
    };
    stage.focus({ preventScroll: true });
    // Bound pan to the bitmap, excluding letterboxing around portrait and landscape photos.
    const points = new Map();
    let z = 1,
        x = 0,
        y = 0,
        start,
        span,
        tap = 0;
    const clamp = (value, r) => Math.min(r, Math.max(-r, value));
    function render() {
        const w = stage.clientWidth,
            h = stage.clientHeight;
        const fit = Math.min(w / img.naturalWidth, h / img.naturalHeight);
        if (!Number.isFinite(fit)) return;
        x = clamp(x, Math.max(0, (fit * img.naturalWidth * z - w) / 2));
        y = clamp(y, Math.max(0, (fit * img.naturalHeight * z - h) / 2));
        img.style.transform = 'translate(' + x + 'px,' + y + 'px) scale(' + z + ')';
    }
    function distance() {
        const [a, b] = points.values();
        return Math.max(1, Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY));
    }
    stage.onpointerdown = (ev) => {
        stage.setPointerCapture(ev.pointerId);
        points.set(ev.pointerId, ev);
        start = points.size === 1 ? ev : null;
        if (points.size === 2) span = distance() / z;
    };
    stage.onpointermove = (ev) => {
        const prior = points.get(ev.pointerId);
        if (!prior) return;
        points.set(ev.pointerId, ev);
        if (points.size === 2) z = Math.min(5, Math.max(1, distance() / span));
        else if (z > 1) {
            x += ev.clientX - prior.clientX;
            y += ev.clientY - prior.clientY;
        }
        render();
    };
    stage.onpointercancel = (ev) => {
        start = null;
        points.delete(ev.pointerId);
    };
    stage.onpointerup = (ev) => {
        points.delete(ev.pointerId);
        if (!start || points.size) return;
        const dx = ev.clientX - start.clientX,
            dy = ev.clientY - start.clientY;
        if (z === 1 && Math.abs(dx) > 55 && Math.abs(dx) > Math.abs(dy)) return next(dx < 0 ? 1 : -1);
        if (z === 1 && dy > 85 && dy > Math.abs(dx)) return v.dismiss();
        if (Math.hypot(dx, dy) > 9) return;
        if (tap && ev.timeStamp - tap < 330) {
            z = z > 1 ? 1 : 2.5;
            const box = stage.getBoundingClientRect();
            x = (box.left + box.width / 2 - ev.clientX) * (z - 1);
            y = (box.top + box.height / 2 - ev.clientY) * (z - 1);
            render();
            tap = 0;
        } else tap = ev.timeStamp;
    };
}
