// Voice messages belong to a chat, not to the particular paragraph which
// happened to play them. Keep the bytes on this device, outside chat history.
import { hash, uid } from './engine.js';

const capacity = 6;
let opening;
function database() {
    if (!opening) opening = new Promise((resolve, reject) => {
        const request = indexedDB.open('jiji-phone-voice', 1);
        request.onupgradeneeded = () => {
            request.result.createObjectStore('recent');
            request.result.createObjectStore('audio');
        };
        request.onerror = request.onblocked = () => reject(Error('语音缓存不可用'));
        request.onsuccess = () => {
            const db = request.result;
            db.onversionchange = db.onclose = () => {
                db.close();
                opening = null;
            };
            resolve(db);
        };
    }).catch(error => {
        opening = null;
        throw error;
    });
    return opening;
}

// Read just one recording. Update its position and evict the oldest clip
// in the same transaction, including when two windows play different messages.
async function access(room, action, id, tag, blob) {
    const db = await database();
    return new Promise((resolve, reject) => {
        const tx = db.transaction(['recent', 'audio'], 'readwrite');
        const recent = tx.objectStore('recent'), audio = tx.objectStore('audio');
        let result;
        tx.oncomplete = () => resolve(result);
        tx.onabort = () => reject(tx.error);
        const request = recent.get(room);
        request.onsuccess = () => {
            const rows = request.result || [];
            if (action === 'clear') {
                for (const row of rows) audio.delete([room, row.id]);
                recent.delete(room);
                return;
            }
            const index = rows.findIndex(row => row.id === id);
            if (action === 'remove') {
                if (index < 0 || (tag && rows[index].tag !== tag)) return;
                audio.delete([room, id]);
                rows.splice(index, 1);
            } else {
                if (action === 'put') {
                    audio.put(blob, [room, id]);
                } else {
                    if (rows[index]?.tag !== tag) return;
                    if (action === 'read') {
                        const file = audio.get([room, id]);
                        file.onsuccess = () => { result = file.result; };
                    }
                    if (index === rows.length - 1) return;
                }
                if (index >= 0) rows.splice(index, 1);
                rows.push({ id, tag });
                while (rows.length > capacity) audio.delete([room, rows.shift().id]);
            }
            if (rows.length) recent.put(rows, room);
            else recent.delete(room);
        };
    });
}

function roomKey(p, create) {
    try {
        if (!globalThis.indexedDB || !p.ready || !p.current()) return;
        // Only this random namespace is kept in the account's settings.
        if (!p.prefs.voiceCacheScope && create) p.setup({ voiceCacheScope: uid() });
        if (!p.prefs.voiceCacheScope) return;
        const c = p.ctx();
        return hash(JSON.stringify([p.prefs.voiceCacheScope, c.groupId ?? null,
            c.characters?.[c.characterId]?.avatar || c.characterId, c.chatId ?? c.getCurrentChatId?.()]));
    } catch {
        return;
    }
}

const messageKey = (p, m) => hash(JSON.stringify([p.me, m.from, m.id]));
// Credentials, routing and the transient chat serial don't change the sound.
const voiceTag = (m, opts) => hash(JSON.stringify([m.note, opts.provider, opts.voice,
    opts.provider === 'doubao' ? opts.resource || 'seed-tts-2.0' : null,
    opts.provider === 'mimo' ? opts.style || '' : null]));
const valid = blob => blob instanceof Blob && blob.size > 0;

export class RecentVoices {
    constructor(phone) {
        this.p = phone;
        this.urls = new Map();
        this.jobs = new Map();
    }
    drop(id) {
        const entry = this.urls.get(id);
        if (entry) URL.revokeObjectURL(entry.url);
        this.urls.delete(id);
    }
    // Switching chats only releases the current tab's playback resources.
    reset() {
        for (const job of this.jobs.values()) job.controller.abort();
        this.jobs.clear();
        for (const id of this.urls.keys()) this.drop(id);
    }
    clear() {
        this.reset();
        const room = roomKey(this.p, false);
        if (room) return access(room, 'clear').catch(() => {});
    }
    remove(message, url) {
        const id = messageKey(this.p, message);
        const entry = this.urls.get(id);
        if (url && entry?.url !== url) return;
        this.jobs.get(id)?.controller.abort();
        this.jobs.delete(id);
        this.drop(id);
        const room = roomKey(this.p, false);
        if (room) return access(room, 'remove', id, url ? entry.tag : undefined).catch(() => {});
    }
    async get(message, opts, signal, produce, onStart) {
        const p = this.p;
        if (!p.current() || p.guest || signal.aborted) throw Error('已取消');
        const id = messageKey(p, message), tag = voiceTag(message, opts);
        const room = roomKey(p, true);
        const entry = this.urls.get(id);
        if (entry?.tag === tag) {
            this.urls.delete(id);
            this.urls.set(id, entry);
            if (room) void access(room, 'touch', id, tag).catch(() => {});
            return entry.url;
        }

        // The launcher and one or more paragraphs can ask for the same clip.
        // Cancelling one view must not cancel another view's pending playback.
        let job = this.jobs.get(id);
        if (!job || job.tag !== tag || job.controller.signal.aborted) {
            job?.controller.abort();
            job = { id, tag, room, serial: p.serial, controller: new AbortController(), listeners: new Map() };
            this.jobs.set(id, job);
        }
        job.listeners.set(signal, onStart);
        const leave = () => {
            job.listeners.delete(signal);
            if (!job.listeners.size) job.controller.abort();
        };
        signal.addEventListener('abort', leave, { once: true });
        try {
            if (job.synthesizing) onStart?.();
            job.promise ??= this.load(job, produce).finally(() => {
                if (this.jobs.get(id) === job) this.jobs.delete(id);
            });
            const url = await job.promise;
            if (signal.aborted || job.serial !== p.serial || !p.current()) throw Error('已取消');
            return url;
        } finally {
            signal.removeEventListener('abort', leave);
            job.listeners.delete(signal);
        }
    }
    async load(job, produce) {
        const { id, tag, room, controller, serial } = job;
        const active = () => {
            if (controller.signal.aborted || serial !== this.p.serial || !this.p.current() || this.p.guest)
                throw Error('已取消');
        };
        let blob;
        if (room) blob = await access(room, 'read', id, tag).catch(() => null);
        active();
        if (!valid(blob)) {
            job.synthesizing = true;
            for (const notify of job.listeners.values()) notify?.();
            const expire = setTimeout(() => controller.abort(), 55000);
            try {
                blob = await produce(controller.signal);
            } finally {
                clearTimeout(expire);
            }
            active();
            if (!valid(blob)) throw Error('未收到语音，请稍后重试');
            // A blocked or full browser store may not prevent playback.
            if (room) await access(room, 'put', id, tag, blob).catch(() => {});
            active();
        }
        const url = URL.createObjectURL(blob);
        this.drop(id);
        this.urls.set(id, { tag, url });
        if (this.urls.size > capacity) this.drop(this.urls.keys().next().value);
        return url;
    }
}
