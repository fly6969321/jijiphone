import { avatar, btn, esc, icon, photoCredit } from './art.js';
import { cover } from './app-art.js';
import { price, market } from './world.js';
import { sceneKey } from './social.js';
import { OnlineGallery, photoSubject } from './gallery.js';
import { deliveryWindow } from './delivery.js';
import { hotScreen } from './weibo-view.js';

const labels = { weibo: '微博', xhs: '小红书', shop: '淘宝', food: '美团外卖' };
const local = new Set('alley blush books breakfast cafe cake camera clothes coffee desk dog dumpling kitchen night puppy record room sea shanghai tea tokyo train'.split(' '));
const thumb = (key) => new URL('./social/' + key + '.jpg', import.meta.url).href;
export function localPicture(e) {
    const key = sceneKey(e);
    return local.has(key) ? '<img alt="配图" loading="lazy" src="' + esc(thumb(key)) + '">' : '';
}
function picture(e) {
    if (e.coverType === 'text' || (!market(e.app) && !e.note && !e.media)) return '';
    // Never load model-supplied URLs. Prefer a real saved photo, then a
    // matching bundled illustration while the existing image service works.
    const image = cover(e) || localPicture(e);
    return '<div class="reader-picture" data-reader-image="' + esc(e.id) + '">' +
        (image || '<div class="reader-caption">' + icon('Image', 20) + esc(e.note) + '</div>') + '</div>';
}
function post(p, e) {
    const state = e.deviceName ? { comments: e.comments || [], liked: false } : p.world.state(e);
    const rows = state.comments;
    const red = e.app === 'xhs';
    const photo = picture(e);
    const author = '<div class="reader-author">' + avatar(e.from, p, 40) +
        '<div><b>' + esc(e.from) + '</b><small>' + esc(e.time) + '</small></div></div>';
    const copy = (e.title ? '<h2>' + esc(e.title) + '</h2>' : '') +
        (e.topic && !e.text?.includes(e.topic) ? '<b class="reader-topic">#' + esc(e.topic) + '#</b>' : '') +
        (e.text && e.text !== e.title ? '<p>' + esc(e.text) + '</p>' : '');
    const counts = '<div class="reader-counts"><span>' + icon('Heart', 17) + '赞 ' +
        ((e.likes || 0) + Number(state.liked)) + '</span><span>' + icon('MessageCircle', 17) +
        '评论 ' + Math.max(e.commentCount || 0, rows.length) + '</span>' +
        (e.saves != null ? '<span>' + icon('Star', 16) + '收藏 ' + e.saves + '</span>' : '') +
        (e.reposts != null ? '<span>' + icon('ArrowLeftRight', 16) + '转发 ' + e.reposts + '</span>' : '') + '</div>';
    const comments = rows.map((x) =>
        '<div class="reader-comment' + (x.parent ? ' nested' : '') + '">' + avatar(x.from, p, x.parent ? 26 : 33) +
        '<div><b>' + esc(x.from) + '</b>' + (x.from === e.from ? '<em>作者</em>' : '') +
        '<p>' + (x.replyTo ? '<span>回复 @' + esc(x.replyTo) + '　</span>' : '') + esc(x.text) + '</p>' +
        '<small>' + esc(x.time) + '</small></div><span>' + icon('Heart', 14) +
        ((x.likes || 0) + Number(!!x.liked)) + '</span></div>').join('');
    return '<main class="reader reader-' + e.app + '">' + author + (red ? photo + copy : copy + photo) +
        counts + comments + '</main>';
}
function listing(p, e) {
    const detail = (key, value) => value ?
        '<div class="reader-info"><span>' + key + '</span><b>' + esc(value) + '</b></div>' : '';
    const vendor = e.store || e.from;
    const estimate = e.estimate && deliveryWindow(e, e, 0).label;
    return '<main class="reader reader-' + e.app + '">' +
        (e.status ? '<div class="reader-state">' + icon('Receipt', 21) + esc(e.status) + '</div>' : '') +
        '<div class="reader-author">' + avatar(vendor, p, 34) + '<b>' + esc(vendor) + '</b></div>' +
        picture(e) + '<h2>' + esc(e.title) + '</h2><strong class="reader-price">' + price(e.cents) + '</strong>' +
        (e.text && e.text !== e.title ? '<p>' + esc(e.text) + '</p>' : '') +
        detail('下单人', e.status && e.from !== vendor && e.from) + detail('收件人', e.recipient) +
        detail('配送骑手', e.rider) + detail('预计送达', estimate) + detail('收货地址', e.place) +
        detail('备注', e.memo) + detail('时间', e.time) + detail('订单编号', e.orderKey) + '</main>';
}

export function readerScreen(p, page, back = '') {
    const e = page.event;
    if (e.kind === 'trend') return hotScreen(page.items, back);
    const app = e.app;
    const title = e.kind === 'post' ? (app === 'xhs' ? '笔记详情' : '微博正文') : labels[app];
    const head = '<header class="reader-head ' + app + '">' + (back || '<span></span>') +
        '<strong>' + esc(title) + '</strong></header>';
    return head + (market(app) ? listing(p, e) : post(p, e));
}

export function readerView(v, header, extra = '') {
    const { p, route } = v;
    const pages = [...(p.timeline.currentPages.get(route) || [])];
    if (route === 'weibo') pages.push(...(p.timeline.currentPages.get('hot') || []));
    const selected = pages.find((s) => s.items.some((e) => e.id === v.readerId));
    const page = selected || (!extra && pages.length === 1 && pages[0]);
    if (page) {
        const related = p.timeline.stream.filter((e) => e.reaction && e.post === page.id);
        p.seen([...page.items, ...related].filter((e) => !e.silent));
        return readerScreen(p, page, btn('back', '返回', icon('ChevronLeft'), '', 'hit'));
    }
    return header(labels[route]) + '<main class="pad">' +
        (pages.length || extra ? '<section>' + extra + pages.map(({ event: e }) => {
            const label = e.kind === 'trend' ? '微博热搜榜' : e.title || e.text || e.from;
            return btn('readerItem', label, avatar(e.store || e.from, p, 36) +
                '<span>' + esc(label.slice(0, 42)) + '</span><small>' + esc(e.time) + '</small>' +
                icon('ChevronRight', 15), e.id, 'row reader-row');
        }).join('') + '</section>' : '<div class="empty">剧情里暂时没有' + labels[route] + '内容</div>') + '</main>';
}

// Both surfaces share the gallery and in-flight requests. Only visible
// images request a public subject. Never send whole posts or authors.
export class ReaderImages {
    constructor(p) {
        this.p = p;
        this.gallery = new OnlineGallery(p);
        this.jobs = new Map();
    }
    stock(e) { return this.gallery.get(e)?.src || ''; }
    watch(root, events) {
        const { p, gallery, jobs } = this;
        const serial = p.serial;
        const slots = root.querySelectorAll('[data-reader-image], .talk-photo[data-photo]');
        for (const slot of slots) {
            if (slot.observed) continue;
            const id = slot.dataset.readerImage || slot.dataset.photo;
            const e = events.find((e) => e.id === id);
            if (!e || !photoSubject(p, e)) continue;
            slot.observed = true;
            if (e.pic && !slot.childElementCount) {
                const key = sceneKey({ id: e.id, app: 'xhs', note: e.pic });
                if (local.has(key)) {
                    const preview = new Image();
                    preview.alt = '配图';
                    preview.loading = 'lazy';
                    preview.src = thumb(key);
                    slot.append(preview);
                }
            }
            const current = () => slot.isConnected && p.enabled && p.serial === serial && p.current();
            const show = (photo) => {
                if (!current() || !photo) return;
                const img = new Image();
                img.referrerPolicy = 'no-referrer';
                img.alt = '配图';
                img.onload = () => {
                    if (!current()) return;
                    slot.replaceChildren(img);
                    slot.insertAdjacentHTML('beforeend', photoCredit(photo));
                };
                img.onerror = () => { if (current()) gallery.drop(e); };
                img.src = photo.src;
            };
            const run = () => {
                if (!current()) return;
                const cached = gallery.get(e);
                if (cached) return show(cached);
                const key = serial + ':' + id;
                if (jobs.has(key)) return jobs.get(key).add(show);
                const listeners = new Set([show]);
                jobs.set(key, listeners);
                const active = () => p.enabled && p.serial === serial && p.current();
                gallery.enqueue(() => true, async () => {
                    try {
                        if (!active()) return;
                        const photo = await gallery.match(e, active);
                        for (const render of listeners) render(photo);
                    } finally { jobs.delete(key); }
                });
            };
            if (!globalThis.IntersectionObserver) run();
            else {
                const observer = new IntersectionObserver(([entry]) => {
                    if (!current() || entry.isIntersecting) observer.disconnect();
                    if (entry.isIntersecting) run();
                });
                observer.observe(slot);
            }
        }
    }
}

// Clicking a photo only enlarges the existing image. No drawing or extra
// user action enters the story. Click again (or use Android Back) to return.
export function zoomPicture(target) {
    if (!target.matches('.reader-picture img, .talk-photo img')) return false;
    const viewer = document.createElement('dialog');
    viewer.className = 'reader-photo';
    viewer.append(target.cloneNode());
    target.closest('.screen').append(viewer);
    viewer.onclick = () => viewer.close();
    viewer.onclose = () => viewer.remove();
    viewer.showModal();
    return true;
}
