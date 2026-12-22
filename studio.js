import { photoSource } from './photo-source.js';
import { fileUrl, saveFile } from './attachments.js';
import { drawPhoto, studioAvailable, studioChoice, StudioError } from './studio-bridge.js';

export { studioAvailable, studioSites } from './studio-bridge.js';

export function drawable(e, p) {
    if (!e?.note || e.owner !== p.me || e.from === p.me || e.recalled) return false;
    if (e.kind === 'post') return (e.app === 'xhs' || e.app === 'weibo') && e.coverType !== 'text';
    return e.kind === 'moment' || (e.format === 'photo' && e.to === p.me);
}
function skipAutomatic(p, e) {
    return e.media || photoSource(p, e) !== 'studio';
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
        // A new session must not wait on the previous card's image provider.
        this.chain = Promise.resolve();
        this.jobs.clear();
        this.errors.clear();
    }
    automatic(events) {
        const p = this.p;
        if (!p.enabled || !studioAvailable()) return;
        for (const event of events) {
            if (
                drawable(event, p) &&
                !event.photoId &&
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
            if (!auto) p.notify('tip', '请先安装或更新咕叽画室并配置生图');
            return;
        }
        const choice = studioChoice(p.prefs, original.app ? 'social' : 'photo');
        const serial = p.serial;
        const valid = () => this.jobs.get(id) === job && p.current() && p.enabled && p.serial === serial;
        // Only a job already requested for the original photo can finish on
        // its archived posts. The deleted chat bubble stays inaccessible.
        const target = () => lookup(p, id) || [...p.timeline.moments.values()].find(
            (post) => post.archivedPhotoId === id && post.from === original.from && post.note === original.note,
        );
        const run = async () => {
            try {
                if (!valid()) return;
                p.refresh();
                const e = target();
                if (!drawable(e, p) || e.note !== original.note || (auto && skipAutomatic(p, e))) return;
                const desc = (/自拍/.test(e.note) ? e.from + '的手机自拍。' : '') + e.note;
                const result = await drawPhoto(p.ctx(), desc, choice, valid);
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
                const current = target();
                if (!drawable(current, p) || current.note !== original.note) return;
                p.db.drawn = p.db.drawn.filter((item) => item.id !== id);
                p.db.drawn.push({ id, owner: p.me, from: e.from, note: e.note, url });
                p.refresh();
                p.save();
                return url;
            } catch (error) {
                if (valid()) {
                    this.errors.add(id);
                    if (error instanceof StudioError) p.notify('tip', error.message);
                    else if (!auto) p.notify('tip', '画室生图失败，请检查生图设置后重试');
                }
            } finally {
                if (this.jobs.get(id) === job) {
                    const refresh = valid();
                    this.jobs.delete(id);
                    if (refresh) p.notify('studio', id);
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
