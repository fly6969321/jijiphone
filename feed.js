import { photoSubject } from './gallery.js';
import { actor, clean, uid, hash } from './engine.js';
import { parseApp } from './world.js';
import { feedGoal } from './feed-count.js';
import { socialPrompt, topicKey, notePlan, useGallery } from './social.js';

// If the provider cut off an array, retain only complete top-level objects.
// A nested comment must never become a post.
export function readBatch(raw, limit = 8) {
    const s = String(raw || '')
        .replace(/<think>[\s\S]*?<\/think>/gi, '')
        .trim()
        .replace(/^\x60{3}(?:json)?\s*|\s*\x60{3}$/gi, '');
    try {
        const data = JSON.parse(s);
        const items = data?.items ?? data?.posts ?? data?.comments ?? data;
        return Array.isArray(items) ? items.slice(0, limit) : [];
    } catch {
        const items = [];
        if (!s.startsWith('[')) return items;
        let level = 0,
            quoted = false,
            start = -1;
        for (let i = 0; i < s.length && items.length < limit; i++) {
            const c = s[i];
            if (quoted && c === '\\') {
                i++;
                continue;
            }
            if (c === '"') quoted = !quoted;
            if (quoted) continue;
            if (c === '{' && level++ === 0) start = i;
            if (c === '}' && --level === 0) {
                try {
                    items.push(JSON.parse(s.slice(start, i + 1)));
                } catch {}
            }
            if (level < 0 || (!level && c === ']')) break;
        }
        return items;
    }
}

const unsafe = /<!--|<\/?(?:script|iframe|style)\b|(?:https?:\/\/|data:image)/i;
const number = (n, fallback) => Math.min(9999999, Math.max(0, Math.round(Number(n) || fallback)));
const fingerprint = (text) => topicKey(String(text || '')).replace(/[！!?.，。~～…\s]+/g, '');
export function participant(name, p) {
    const value = actor(name);
    if (!value || [p.me, '我', '用户', '{{user}}', '玩家'].includes(value) || unsafe.test(value)) return '';
    return value === '{{char}}' ? p.main : value;
}

export function response(post, raw, previous, p) {
    let from = participant(raw?.from || raw?.author, p);
    if (['作者', '楼主', '博主', '原po'].includes(from.toLowerCase())) from = post.from;
    const text = clean(raw?.text, 400);
    if (
        !from ||
        from === p.me ||
        !text ||
        unsafe.test(text) ||
        previous.some((c) => fingerprint(c.text) === fingerprint(text))
    )
        return;
    const replyTo = actor(raw.replyTo);
    const target = replyTo && previous.findLast((c) => c.from === replyTo);
    return {
        from,
        text,
        likes: number(raw.likes, 0),
        ...(target ? { replyTo: target.from, parent: target.id } : {}),
    };
}

// One model response per refresh. Store only its complete, unique posts and their discussions.
export class FeedBatch {
    constructor(world, app, query, topic) {
        this.context = world.p;
        this.app = app;
        this.query = query;
        this.topic = topic;
        this.goal = feedGoal(world.p, app, query, topic);
        this.requested = this.goal.min + Math.floor(Math.random() * (this.goal.max - this.goal.min + 1));
        this.entries = [];
        this.gallery = app === 'xhs' && world.p.prefs.xhsGallery !== false;
        this.galleryBatch = app === 'xhs' ? uid() : '';
        this.date = app === 'xhs' ? [world.p.date(), world.p.time()].filter(Boolean).join(' ') : '';
        this.existing = new Set(world.catalog(app).map((e) => fingerprint(e.text || e.title)));
        this.seen = world
            .catalog(app)
            .slice(0, 10)
            .map((e) => clean(e.title || e.text, 44));
    }
    prompt() {
        return socialPrompt(
            this.app,
            this.query,
            this.seen,
            this.topic,
            this.requested,
            this.context,
            this.app === 'xhs' && notePlan(this.galleryBatch, this.date, this.context, this.requested, this.query),
        );
    }
    add(world, raw) {
        const p = this.context;
        for (const d of readBatch(raw, Math.max(8, this.goal.max))) {
            if (this.entries.length >= this.goal.max) break;
            const from = participant(d?.from || d?.author, p);
            if (!from) continue;
            const item = parseApp(d, p.me, from, p.time(), this.app);
            if (!item?.text || unsafe.test(item.text + item.title) || !Array.isArray(d.comments)) continue;
            const key = fingerprint(item.text);
            if (!key || this.existing.has(key)) continue;
            const seed = parseInt(hash(from + key), 36);
            const post = {
                ...item,
                id: uid(),
                background: true,
                likes: Math.max(1, number(d.likes, (seed % 351) + 5)),
                age: Math.min(1440, Math.max(1, number(d.minutesAgo, (seed % 170) + 1))),
            };
            if (this.galleryBatch) post.galleryBatch = this.galleryBatch;
            if (this.gallery && from !== p.main) {
                if (d.subject === 'text' || d.coverType === 'text') post.coverType = 'text';
                else if (typeof d.subject === 'string' && /^[a-z]+$/.test(d.subject)) post.subject = d.subject;
            }
            if (this.app === 'xhs' && !post.title) post.title = post.text.split(/[。！？\n]/)[0].slice(0, 28);
            if (this.topic) post.topic = this.topic;
            else if (!this.query) post.feed = true;
            const comments = [];
            for (const r of d.comments.slice(0, 8)) {
                const c = response(post, r, comments, p);
                if (!c) continue;
                comments.push({
                    ...world.interaction(post, 'comment', c.text, c.from),
                    ...c,
                    background: true,
                    age: Math.max(1, Math.floor(post.age * (0.83 - comments.length * 0.1))),
                });
            }
            if (comments.length < 2 || !comments.some((x) => x.from !== from)) continue;
            this.entries.push({ post, comments });
            this.existing.add(key);
        }
    }
    commit() {
        if (!this.entries.length) {
            this.context.notify('tip', '这次没有新的完整动态，已保留原列表');
            return;
        }
        const events = this.entries.flatMap(({ post, comments }) => [post, ...comments]);
        this.context.record(events);
        if (this.context.prefs.socialDraw)
            for (const { post } of this.entries)
                if (
                    post.note &&
                    !photoSubject(this.context, post) &&
                    !useGallery(this.context, post) &&
                    post.coverType !== 'text'
                )
                    this.context.studio.draw(post.id, true);
        return this.entries.map(({ post }) => post.id);
    }
}
