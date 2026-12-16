// The label and the text travel to the model. Only the local UI needs the
// reference and presentation fields. Never put a media URL into a message.
import { apps, isApp, market, price } from './world.js';

export const shareNames = { ...apps, food: '美团外卖', shop: '淘宝', music: '网易云音乐' };
const legacyNames = {
    小红书: 'xhs',
    微博: 'weibo',
    外卖: 'food',
    美团: 'food',
    美团外卖: 'food',
    购物: 'shop',
    淘宝: 'shop',
};
const parts = (entry) =>
    [entry.store || entry.from, entry.title, entry.text, entry.cents ? price(entry.cents) : '', entry.status]
        .filter(Boolean)
        .join(' · ');

export function appShare(entry) {
    const { app, kind, id, title, text, store, from, cents, status } = entry;
    const by = store || from;
    return {
        format: 'share',
        text: '【' + shareNames[app] + '】' + parts(entry).slice(0, 1190),
        share: {
            app,
            kind,
            ref: id,
            by,
            title: title || text || by || shareNames[app],
            ...(cents ? { amount: price(cents) } : {}),
            ...(status ? { status } : {}),
        },
    };
}

export function songTitle(track) {
    const label = (s) => (typeof s === 'string' ? s.trim().slice(0, 100) : '').replace(/[\r\n<>]/g, ' ').trim();
    return '《' + label(track.title) + '》' + (track.artist ? ' · ' + label(track.artist) : '');
}

export function musicShare(track) {
    const title = songTitle(track);
    const id = String(track.id || '');
    return {
        format: 'share',
        text: '[音乐] ' + title,
        share: {
            app: 'music',
            title: track.title,
            by: track.artist || '',
            ...(track.local ? { local: true } : /^\d{1,18}$/.test(id) ? { trackId: id } : {}),
        },
    };
}

export function songIndex(player, share) {
    return (
        player?.queue?.findIndex((t) =>
            share.trackId
                ? String(t.id) === share.trackId
                : (!share.local || t.local) && t.title === share.title && (!share.by || share.by === t.artist),
        ) ?? -1
    );
}

// v0.14.0 sent formatted strings. Resolve only unique exact matches within
// this owner and branch. Never let an old message open a similarly named post.
function legacySource(world, app, body) {
    if (!world) return;
    const pool = world.catalog(app);
    if (market(app)) pool.push(...world.events(app).filter((e) => e.kind === 'order'));
    const matches = pool.filter(
        (e) =>
            parts(e)
                .slice(0, 1200 - apps[app].length - 2)
                .trimEnd() === body,
    );
    if (matches.length === 1) return matches[0];
}
export function readShare(e, world) {
    if (!e || e.recalled) return;
    if (e.format === 'share' && Object.hasOwn(shareNames, e.share?.app) && typeof e.share.title === 'string')
        return e.share;
    if (e.format || typeof e.text !== 'string') return;
    const song = /^[【\[](?:音乐|网易云音乐|网易云)[】\]]\s*《([^》]+)》(?:\s*·\s*(.+))?$/.exec(e.text);
    if (song) return { app: 'music', title: song[1], by: song[2] || '' };
    const match = /^[【\[](微博|小红书|美团外卖|外卖|美团|淘宝|购物)[】\]]\s*([\s\S]+)$/.exec(e.text);
    if (!match || !match[2].includes(' · ')) return;
    const app = legacyNames[match[1]];
    const body = match[2].trim();
    const entry = legacySource(world, app, body);
    if (entry) return appShare(entry).share;
    const [by, ...fields] = body.split(' · ');
    if (!by || !fields[0]) return;
    if (!market(app)) return { app, by, title: fields[0], kind: 'post' };
    const priced = fields.findIndex((s) => /^[¥￥]\d+(?:\.\d+)?$/.test(s));
    const status = priced > 0 ? fields[priced + 1] : undefined;
    const title =
        priced > 0
            ? fields
                  .slice(0, priced)
                  .join(' · ')
                  .match(/^.*?×\d+(?= · |$)/)?.[0]
            : '';
    return {
        app,
        by,
        title: title || fields[0],
        amount: fields[priced],
        status,
        kind: status ? 'order' : 'product',
    };
}
export function shareSource(world, share) {
    if (!world || !share?.ref || !isApp(share.app)) return;
    const e = world.find(share.app, share.ref);
    if (!e || e.kind !== share.kind) return;
    // Resolve a progress event back to the order with the original line items.
    if (e.orderKey) {
        const original = world.find(share.app, e.orderKey);
        if (original?.kind === 'order') return original;
    }
    return e;
}
export function sharedItem(world, app, id) {
    const e = world.find(app, id);
    if (e?.privateOrder) return;
    if (e?.kind !== 'order') return e;
    return world.orders(app).find((x) => (x.orderKey || x.id) === (e.orderKey || e.id));
}
