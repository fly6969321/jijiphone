import { hash } from './engine.js';
import { fileUrl } from './attachments.js';
import { card, labels } from './messages.js';

// Only user-imported attachments can supply a file. A model can only select a name.
export function webImage(s) {
    if (typeof s !== 'string' || /[\x00-\x1f\x7f]/.test(s) || !/^https?:\/\//i.test(s)) return '';
    try {
        const u = new URL(s);
        if (u.username || u.password || !u.hostname) return '';
        return u.href;
    } catch {
        return '';
    }
}
export function stickerSrc(item) {
    return fileUrl(item?.media) || (item?.format === 'sticker' ? webImage(item.stickerUrl) : '');
}
export function cleanLabel(value) {
    return String(value ?? '')
        .normalize('NFC')
        .replace(/https?:\/\/\S+|data:image\/\S+|\/user\/files\/\S+/gi, '')
        .replace(/[<>\x00-\x1f\x7f{}]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}
export function uniqueName(name, used) {
    const base = cleanLabel(name) || '表情';
    let value = base;
    for (let i = 2; used.has(value); i++) value = base + '（' + i + '）';
    return value;
}
export function customSticker(name, meaning, media) {
    const item = card('sticker', cleanLabel(name), fileUrl(media));
    if (!item.media && webImage(media)) item.stickerUrl = webImage(media);
    const desc = cleanLabel(meaning);
    if (desc) item.meaning = desc;
    return item;
}
// Legacy libraries are read-only. Keep the original chat data intact, even
// when settings and chat metadata are saved by the host at different times.
export function migrateStickers(p) {
    if (!Array.isArray(p.db.stickers) || !p.db.stickers.length) return;
    const seen = new Set(p.prefs.stickers.map(stickerSrc));
    const removed = new Set(p.prefs.removedStickerSources || []);
    let names;
    const additions = [];
    for (const item of p.db.stickers) {
        const src = stickerSrc(item);
        if (!src || seen.has(src) || removed.has(hash(src))) continue;
        names ??= new Set(catalog(p).keys());
        const name = uniqueName(item.note, names);
        additions.push(customSticker(name, item.meaning, src));
        names.add(name);
        seen.add(src);
    }
    if (additions.length) p.setup({ stickers: p.prefs.stickers.concat(additions) });
}

// The imported name stays the same across chats. A locally renamed built-in
// can have the same name in another chat, so disambiguate it only for display.
export function builtInPack(p, used = new Set((p.prefs?.stickers || []).map((x) => x.note))) {
    const db = p.db || {};
    const pack = [];
    for (const key of labels) {
        if (db.hiddenStickers?.includes(key)) continue;
        const name = uniqueName(db.stickerNames?.[key] || key, used);
        used.add(name);
        const item = card('sticker', name);
        item.builtin = key;
        const meaning = cleanLabel(db.stickerNotes?.[key]);
        if (meaning) item.meaning = meaning;
        pack.push(item);
    }
    return pack;
}
export const builtInSticker = (p, key) => builtInPack(p).find((x) => x.builtin === key);

export function catalog(p, stickers = p.prefs?.stickers || []) {
    const items = new Map();
    for (const item of stickers) {
        const name = cleanLabel(item?.note);
        if (name && stickerSrc(item) && !items.has(name)) items.set(name, item);
    }
    for (const item of builtInPack(p, new Set(items.keys()))) items.set(item.note, item);
    return items;
}
export function stickerList(p) {
    const entries = Array.from(catalog(p), ([name, item]) => {
        const desc = cleanLabel(item.meaning);
        return desc ? [name, desc] : [name];
    });
    return JSON.stringify(entries);
}
export function editSticker(p, index, builtIn, name, meaning) {
    if (p.guest || !p.current() || !p.enabled) return false;
    const db = p.db;
    const label = cleanLabel(name);
    const prev = builtIn ? builtInSticker(p, index) : p.prefs.stickers[index];
    if (!prev || !label || (label !== prev.note && catalog(p).has(label))) return false;
    if (builtIn) {
        db.stickerNames ??= {};
        db.stickerNames[index] = label;

        db.stickerNotes ??= {};
        if (cleanLabel(meaning)) db.stickerNotes[index] = cleanLabel(meaning);
        else delete db.stickerNotes[index];
        p.save();
    } else {
        const stickers = p.prefs.stickers.slice();
        stickers[index] = customSticker(label, meaning, stickerSrc(prev));
        p.setup({ stickers });
    }
    return true;
}
export function removeSticker(p, index, builtIn) {
    if (p.guest || !p.current() || !p.enabled) return false;
    if (builtIn) {
        if (!builtInSticker(p, index)) return false;
        (p.db.hiddenStickers ??= []).push(index);
        p.save();
    } else {
        const stickers = p.prefs.stickers.slice();
        if (!Number.isInteger(index) || !stickers[index]) return false;
        const [item] = stickers.splice(index, 1);
        // Opening an old chat must not re-import a deleted image. Explicit
        // imports still work. Never save deleted URLs in the exclusion list.
        const removed = new Set(p.prefs.removedStickerSources || []);
        removed.add(hash(stickerSrc(item)));
        p.setup({ stickers, removedStickerSources: [...removed] });
    }
    return true;
}
export function restoreStickers(p) {
    if (p.guest || !p.current() || !p.enabled) return;
    const db = p.db;
    const used = new Set(catalog(p).keys());
    for (const key of db.hiddenStickers || []) {
        if (!labels.includes(key)) continue;
        const name = uniqueName(db.stickerNames?.[key] || key, used);
        (db.stickerNames ??= {})[key] = name;
        used.add(name);
    }
    db.hiddenStickers = [];
    p.save();
}
// Pin the actual image on first receipt, including messages written by the
// story model. Reusing a name later must not change an old conversation.
export function bindStickers(p) {
    if (!p.current() || !p.enabled) return;
    const { db, timeline, me } = p;
    // An old chat can use a different name or meaning for an image already
    // in the global library. Pin its original choices before resolving future
    // messages by global name. Persist the flag with the next metadata save.
    const legacy = Array.isArray(db.stickers) && !db.stickerHistoryMigrated;
    if (legacy) db.stickerHistoryMigrated = true;
    let originals,
        byName,
        linked,
        changed = false;
    for (const e of timeline.messages.values()) {
        if (e.format !== 'sticker' || e.recalled || e.owner !== me || (e.from === me && !e.source) || stickerSrc(e))
            continue;
        linked ??= new Map((db.stickerLinks || []).map((link) => [link.id, link]));
        const saved = linked.get(e.id);
        if (saved && saved.name === e.note && saved.from === e.from && saved.owner === me && (saved.to ?? me) === e.to) {
            if (fileUrl(saved.media)) e.media = saved.media;
            else if (webImage(saved.media)) e.stickerUrl = saved.media;
            if (saved.meaning) e.meaning = saved.meaning;
            if (saved.builtin) e.builtin = saved.builtin;
            continue;
        }
        const name = cleanLabel(e.note);
        if (legacy) originals ??= catalog(p, db.stickers);
        const item = originals?.get(name) || (byName ??= catalog(p)).get(name);
        if (!item) continue;
        const media = stickerSrc(item);
        const meaning = cleanLabel(item.meaning);
        if (fileUrl(media)) e.media = media;
        else if (media) e.stickerUrl = media;
        if (meaning) e.meaning = meaning;
        if (item.builtin) e.builtin = item.builtin;
        linked.set(e.id, {
            id: e.id,
            owner: me,
            from: e.from,
            to: e.to,
            name: e.note,
            media,
            meaning,
            builtin: item.builtin,
        });
        changed = true;
    }
    if (changed) {
        db.stickerLinks = [...linked.values()];
        p.save();
    }
}
