import { avatar, btn, esc, icon, photoCredit } from './art.js';
import { photoSubject } from './gallery.js';

// One story event is one read-only page. Never manufacture extra posts or replies.
const back = () => btn('back', '返回', icon('ChevronLeft', 24), '', 'hit');
const stamp = (e) => esc(e.displayTime || e.time);
const likes = (e) => e.likes == null ? '' :
    '<span class="talk-likes" aria-label="' + e.likes + ' 赞">' + icon('Thumb', 15) + e.likes + '</span>';
const quote = (text) => text ? '<blockquote>' + esc(text) + '</blockquote>' : '';

function picture(v, e) {
    if (!e.pic) return '';
    if (!photoSubject(v.p, e)) return e.caption ? '<span class="talk-caption">' + esc(e.pic) + '</span>' : '';
    return '<div class="talk-photo" data-photo="' + esc(e.id) + '"></div>';
}

// Load only the open post. The gallery holds image metadata, not a new story event.
export function showDiscussionPhoto(v) {
    const slot = v.$('.talk-photo');
    if (!slot) return;
    const { p } = v;
    const e = p.timeline.screens.find((r) =>
        r.id === slot.dataset.photo && r.channel === v.channel && r.owner === p.owner);
    if (!e) return;
    const { gallery } = v.apps;
    const serial = p.serial;
    const active = () => slot.isConnected && !v.device.hidden && p.serial === serial && p.current();
    const show = (item) => {
        if (!item || !active()) return;
        const img = new Image();
        img.referrerPolicy = 'no-referrer';
        img.alt = e.pic;
        img.onload = () => {
            if (!active()) return;
            slot.replaceChildren(img);
            slot.insertAdjacentHTML('beforeend', photoCredit(item));
        };
        img.onerror = () => { if (active()) gallery.drop(e); };
        img.src = item.src;
    };
    const cached = gallery.get(e);
    if (cached) return show(cached);
    gallery.enqueue(active, async () => show(await gallery.match(e, () => p.serial === serial && p.current())));
}

function forum(p, e, photo) {
    const replies = e.replies ?? (e.comments?.length || null);
    const stats = [e.views && e.views + ' 浏览', replies != null && replies + ' 回复']
        .filter(Boolean).join('　');
    const head = '<header class="bbs-head">' + back() + '<strong>' + esc(e.board || '论坛') + '</strong></header>';
    const title = (e.title ? '<h1>' + esc(e.title) + '</h1>' : '') +
        (stats ? '<div class="bbs-stats">' + esc(stats) + '</div>' : '');
    const floors = [e, ...(e.comments || [])];
    const thread = floors.map((r, i) => {
        const target = r.replyTo && floors[r.replyTo - 1];
        const ref = target ? '回复 ' + r.replyTo + ' 楼　' + target.from + '　' + target.text : '';
        return '<div class="bbs-floor' + (i ? '' : ' bbs-main') + '"><div class="bbs-author">' + avatar(r.from, p, i ? 32 : 36) +
            '<div><b>' + esc(r.from) + '</b>' + (r.from === e.from ? '<i>楼主</i>' : '') +
            (stamp(r) ? '<time>' + stamp(r) + '</time>' : '') + '</div>' +
            likes(r) + '<span class="bbs-number">' + (i + 1) + ' 楼</span></div>' +
            quote(ref) + (r.text ? '<p>' + esc(r.text) + '</p>' : '') + (i ? '' : photo) + '</div>';
    }).join('');
    return head + '<main class="talk bbs-detail">' + title + thread + '</main>';
}

function douban(p, e, photo) {
    const head = '<header class="db-head">' + back() + '<strong>' + esc(e.board || '豆瓣小组') + '</strong></header>';
    const post = '<div class="db-post">' + (e.title ? '<h1>' + esc(e.title) + '</h1>' : '') +
        '<div class="db-author">' + avatar(e.from, p, 36) + '<div><b>' + esc(e.from) +
        '</b><time>' + stamp(e) + '</time></div>' + likes(e) + '</div>' +
        (e.text ? '<p>' + esc(e.text) + '</p>' : '') + photo + '</div>';
    const replies = e.comments || [];
    const bar = replies.length || e.replies != null
        ? '<div class="db-answers">全部回应 ' + esc(e.replies ?? replies.length) + '</div>' : '';
    const thread = replies.map((r) => {
        const original = r.replyTo === 1 ? e : replies[r.replyTo - 2];
        return '<div class="db-reply">' + avatar(r.from, p, 32) + '<div><div class="db-who"><b>' +
            esc(r.from) + '</b>' + (e.from === r.from ? '<i>楼主</i>' : '') + likes(r) + '</div>' +
            quote(r.quote || original?.text) + '<p>' + esc(r.text) + '</p>' +
            (r.time ? '<time>' + stamp(r) + '</time>' : '') + '</div></div>';
    }).join('');
    return head + '<main class="talk db-detail">' + post + bar + thread + '</main>';
}

export function discussionView(v, e) {
    v.p.seen([e]);
    return (e.channel === '论坛' ? forum : douban)(v.p, e, picture(v, e));
}
