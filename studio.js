import { photoSubject } from './gallery.js';
import { useGallery } from './social.js';
import { fileUrl, saveFile } from './attachments.js';

// 1.8.61+ resolves saved sites inside DrawGen. Older versions can follow its active site only.
const bridge = () => globalThis.jijiDrawgen;
export const studioAvailable = () =>
    typeof bridge()?.draw === 'function' || typeof globalThis.__sdgDebug?.generateImage === 'function';
export function studioSites() {
    try {
        return (
            bridge()
                ?.listSites()
                .filter((s) => typeof s.id === 'string' && s.id) || []
        );
    } catch {
        return [];
    }
}

function incoming(e, p) {
    return (
        e?.format === 'photo' && e.owner === p.me && e.to === p.me && e.from !== p.me && !e.recalled && !!e.note
    );
}

function drawable(e, p) {
    return incoming(e, p) || ((e?.app || e?.kind === 'moment') && e.owner === p.me && e.from !== p.me && !!e.note);
}
function skipAutomatic(p, e) {
    return (
        e.media ||
        (e.app
            ? !p.prefs.socialDraw || photoSubject(p, e) || useGallery(p, e) || e.coverType === 'text'
            : !p.prefs.autoDraw)
    );
}
function lookup(p, id) {
    return p.timeline.messages.get(id) || p.timeline.appItems.get(id) || p.timeline.moments.get(id);
}
export class Studio {
    constructor(p) {
        this.p = p;
        this.jobs = new Map();
        this.errors = new Set();
        this.chain = Promise.resolve();
    }
    reset() {
        this.jobs.clear();
        this.errors.clear();
    }
    automatic(events) {
        const p = this.p;
        if (!p.enabled || !studioAvailable()) return;
        for (const event of events) {
            if (
                (incoming(event, p) ||
                    ((event?.kind === 'post' || (event?.kind === 'moment' && !event.photoId)) &&
                        drawable(event, p))) &&
                !skipAutomatic(p, event) &&
                !this.errors.has(event.id)
            )
                this.draw(event.id, true);
        }
    }
    draw(id, auto = false) {
        const p = this.p;
        const original = lookup(p, id);
        if (!p.enabled || !p.current() || !drawable(original, p) || (auto ? skipAutomatic(p, original) : p.guest))
            return;
        // A repost and the private image share a single job, even when the render is still running.
        if (original.photoId) return this.draw(original.photoId, auto);
        if (this.jobs.has(id)) return this.jobs.get(id);
        if (!studioAvailable()) {
            if (!auto) p.notify('tip', '请先安装或更新叽叽画室并配置生图');
            return;
        }
        const siteId = (original.app ? p.prefs.socialSite : p.prefs.photoSite) || undefined;
        const serial = p.serial;
        const valid = () => p.current() && p.enabled && p.serial === serial;
        const run = async () => {
            try {
                if (!valid()) return;
                p.refresh();
                const e = lookup(p, id);
                if (!drawable(e, p) || e.note !== original.note || (auto && skipAutomatic(p, e))) return;
                const desc = (/自拍/.test(e.note) ? e.from + '的手机自拍。' : '') + e.note;
                if (siteId && (!bridge()?.draw || !studioSites().some((s) => s.id === siteId))) {
                    if (!auto || !this.errors.has(id))
                        p.notify('tip', '所选站点不可用，请更新画室或重新选择生图站');
                    this.errors.add(id);
                    return;
                }
                const result = bridge()?.draw
                    ? await bridge().draw(desc, siteId)
                    : await globalThis.__sdgDebug.generateImage(desc, null);
                if (!valid()) return;
                // Drawgen normally returns a SillyTavern path. If upload failed,
                // save its inline fallback once, never put a data URL into chat metadata.
                let url = fileUrl(result?.image);
                if (!url && /^data:image\/(png|jpeg|webp|gif);base64,/i.test(result?.image || '')) {
                    const b = await (await fetch(result.image)).blob();
                    if (!valid()) return;
                    url = await saveFile(p, b);
                }
                if (!url) throw Error('missing local image');
                if (!valid()) return;
                p.refresh();
                const current = lookup(p, id);
                if (!drawable(current, p) || current.note !== original.note) return;
                p.db.drawn = p.db.drawn.filter((item) => item.id !== id);
                p.db.drawn.push({ id, owner: p.me, from: e.from, note: e.note, url });
                p.refresh();
                p.save();
                return url;
            } catch {
                if (valid()) {
                    this.errors.add(id);
                    if (!auto) p.notify('tip', '画室生图失败，请检查生图设置后重试');
                }
            } finally {
                if (this.jobs.get(id) === job) {
                    this.jobs.delete(id);
                    if (valid()) p.notify('studio', id);
                }
            }
        };
        this.errors.delete(id);
        const job = this.chain.then(run, run);
        this.chain = job;
        this.jobs.set(id, job);
        p.notify('studio', id);
        return job;
    }
}
