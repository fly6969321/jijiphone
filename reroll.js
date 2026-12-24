import { project, uid } from './engine.js';
import { cash, decode } from './messages.js';
import { socialRound } from './world.js';

// Use the stored send boundary, never the clock or the number of adjacent bubbles.
export function replyTurn(p, who, id) {
    if (p.timeline.relations?.has(who) || p.guest || !who || who === p.me || !p.enabled) return;
    const last = p.history(who).at(-1);
    if (!last || last.from !== who || last.source || last.musicId) return;
    const turn = p.db.turns.findLast((t) => t.owner === p.me && t.items.some((e) => e.id === last.id));
    if (!turn) return;
    const sent = turn.items.filter((e) => e.kind === 'msg' && e.from === p.me && e.to === who);
    if (
        !sent.length ||
        sent.some((e) => {
            const input = p.timeline.messages.get(e.id);
            return !input || input.recalled;
        })
    )
        return;
    const replies = turn.items.filter((e) => e.kind === 'msg' && e.from === who && e.to === p.me);
    const visible = replies.filter((e) => p.timeline.messages.has(e.id));
    if (id && !visible.some((e) => e.id === id)) return;
    // A completed payment and a forwarded app card are already separate facts.
    const replace = visible.filter((e) => !e.share && !p.timeline.messages.get(e.id).receipt);
    if (!replace.length) return;
    return { turn, sent, who, last: last.id, replace: new Set(replace.map((e) => e.id)) };
}

// Bind snapshots to the source turn. Swiping away from that branch removes
// them too. A later post with a different ID still resolves the current photo.
function publishedPhotos(p, { turn, replace }) {
    const photos = new Map((turn.momentPhotos || []).map((post) => [post.id, post]));
    const sameTurn = new Set(turn.items.filter((e) => e.kind === 'moment' && e.reuse).map((e) => e.id));
    for (const { id, owner, from, note, media, photoId } of p.timeline.moments.values()) {
        if (photos.has(id) || (!replace.has(photoId) && !sameTurn.has(id))) continue;
        photos.set(id, { id, owner, from, note, media, photoId });
    }
    return [...photos.values()];
}

// Build the prompt against a separate projection. The live exchange remains
// readable and durable until a complete new reply has passed validation.
export function retryContext(p, plan) {
    const { turn, sent, replace } = plan;
    const omit = new Set([...replace, ...sent.map((e) => e.id)]);
    const retry = {
        ...turn,
        items: turn.items.filter((e) => !omit.has(e.id)),
        momentPhotos: publishedPhotos(p, plan),
    };
    const turns = p.db.turns.map((t) => t === turn ? retry : t);
    const timeline = project(p.ctx().chat, { ...p.db, turns }, p.me, p.storySender);
    const ids = new Set(turn.socialIds || []);
    for (const e of timeline.stream) e.nextSocial = ids.has(e.id);
    const social = ids.size ? socialRound(timeline, p.me) : null;
    return { context: Object.assign(Object.create(p), { timeline }), social };
}

export function replaceReply(p, plan, messages) {
    const { turn, replace, who, last } = plan;
    const active = replyTurn(p, who, last);
    if (
        active?.turn !== turn ||
        active.last !== last ||
        !p.enabled ||
        p.guest ||
        active.replace.size !== replace.size ||
        [...replace].some((id) => !active.replace.has(id))
    )
        throw Error('剧情已变化');
    const settled = turn.items.some((e) => e.from === who && p.timeline.payments.get(e.id)?.receipt);
    const time = turn.items.find((e) => replace.has(e.id)).time;
    const incoming = messages
        .filter((s) => typeof s !== 'string' || (!/^\[(领取|退回)\]/.test(s) && !(settled && cash(decode(s)))))
        .map((value) => ({ id: uid(), kind: 'msg', owner: p.me, from: who, to: p.me,
            ...(typeof value === 'string' ? { text: value } : value), time }));
    if (!incoming.length) throw Error('回复格式不完整');

    const items = [];
    let added = false;
    for (const e of turn.items) {
        if (replace.has(e.id)) {
            if (!added) items.push(...incoming);
            added = true;
        } else items.push(e);
    }
    const photos = publishedPhotos(p, plan);
    if (photos.length) turn.momentPhotos = photos;
    turn.items = items;
    turn.rerolled = true;
    const db = p.db;
    db.turns = db.turns.filter((t) => {
        if (t.owner !== p.me || !t.items.some((e) => e.kind === 'action' && replace.has(e.target)))
            return true;
        t.items = t.items.filter((e) => e.kind !== 'action' || !replace.has(e.target));
        return t.items.length > 0;
    });
    for (const key of ['stars', 'read']) db[key] = db[key].filter((id) => !replace.has(id));
    for (const key of ['drawn', 'stickerLinks'])
        if (db[key]) db[key] = db[key].filter((entry) => !replace.has(entry.id));
    const draft = p.draft(who);
    for (const entry of [draft, ...draft.queue]) {
        if (replace.has(entry.quote)) {
            delete entry.quote;
            delete entry.quotePreview;
        }
    }
    p.refresh();
    p.save();
    p.studio.automatic(incoming.map((e) => p.timeline.messages.get(e.id)));
    return p.timeline.messages.get(incoming.at(-1).id);
}
