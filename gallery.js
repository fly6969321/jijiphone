import { photoSource } from './photo-source.js';
import { hash } from './engine.js';
import { market, isApp } from './world.js';
import { privatePhoto, sceneKey } from './social.js';

// Existing cards and old posts may not contain a photoQuery. Translate the
// subject locally. Never send the post, search box, store name or order notes.
const items = [
    [/溏心蛋拌面/, 'egg noodles'],
    [/吐司早餐/, 'egg toast'],
    [/杂粮欧包/, 'wholegrain bread'],
    [/护肤旅行/, 'skin care'],
    [/短袖/, 'cotton shirt'],
    [/虾饺/, 'shrimp dumplings'],
    [/烧卖/, 'siu mai'],
    [/叉烧包/, 'char siu bao'],
    [/早茶|点心/, 'dim sum'],
    [/鸡腿饭|照烧鸡/, 'teriyaki chicken rice'],
    [/拿铁/, 'coffee latte'],
    [/草莓.*(?:蛋糕|奶油切块)/, 'strawberry cake'],
    [/饺子/, 'jiaozi'],
    [/馄饨|云吞/, 'wonton soup'],
    [/包子|小笼包/, 'baozi'],
    [/奶茶/, 'bubble tea'],
    [/寿司/, 'sushi'],
    [/披萨|比萨/, 'pizza'],
    [/汉堡/, 'hamburger'],
    [/炸鸡/, 'fried chicken'],
    [/火锅/, 'hot pot'],
    [/拉面/, 'ramen'],
    [/牛肉面/, 'beef noodle soup'],
    [/炒饭/, 'fried rice'],
    [/麻辣烫/, 'malatang'],
    [/咖喱/, 'curry rice'],
    [/沙拉/, 'vegetable salad'],
    [/米粉/, 'rice noodles'],
    [/烤鸭/, 'peking duck'],
    [/耳机/, 'headphones'],
    [/托特包|帆布包/, 'canvas tote bag'],
    [/床头灯/, 'bedside lamp'],
    [/台灯/, 'desk lamp'],
    [/手账|笔记本子/, 'notebook stationery'],
    [/口红|唇釉/, 'lipstick'],
    [/眼影盘/, 'eye shadow palette'],
    [/眼影/, 'eye shadow'],
    [/香水/, 'perfume bottle'],
    [/运动鞋|跑鞋/, 'sneakers'],
    [/连衣裙/, 'dress'],
    [/卫衣/, 'hoodie'],
    [/手机壳/, 'phone case'],
    [/键盘/, 'computer keyboard'],
    [/水杯|保温杯/, 'water bottle'],
    [/相机/, 'camera'],
    [/充电宝/, 'power bank'],
    [/自行车/, 'bicycle'],
    [/背包/, 'backpack'],
    [/手表/, 'wristwatch'],
    [/柯基/, 'corgi'],
    [/小猫|猫咪/, 'kitten'],
    [/小狗|狗狗/, 'puppy'],
    [/樱花/, 'cherry blossoms'],
    [/日落|晚霞/, 'sunset'],
];
const sceneTerms = {
    palette: 'eye shadow',
    blush: 'blush cosmetics',
    makeup: 'cosmetics',
    skincare: 'skin care products',
    nails: 'nail art',
    love: 'heart shape',
    hearts: 'heart shape',
    tapes: 'cassette tapes',
    coffeeshop: 'coffee shop',
    sky: 'starry sky',
    night: 'city night',
    clothes: 'clothing',
    room: 'living room',
    music: 'concert stage',
    live: 'music concert',
    running: 'running shoes',
    bloom: 'tulips',
    cherry: 'cherry blossoms',
    record: 'guitar',
    kitchen: 'salad',
    hills: 'mountains',
    water: 'ocean waves',
    cloud: 'clouds',
    sea: 'beach',
    rain: 'rainy street',
};
const unsafeSubject =
    /\b(?:selfie|portrait|screenshots?|password|secret|message|chat|location|phone number|address|email|private|token|nude|naked|nsfw|porn|sex|gore|dead|corpse|blood|injury|surgery|api|http|https|www|com|org)\b/i;
// Read-only story screens can ask for a scene, never supply a remote URL or
// a search string. Only local vocabulary can leave the device.
export function photoSubject(p, e) {
    if (e?.kind === 'record') {
        if (p.guest || e.owner !== p.owner || photoSource(p, e) !== 'gallery' ||
            privatePhoto.test(e.pic) || unsafeSubject.test(e.pic) ||
            /私照|私信|身份证|人脸|对镜|结婚证|受伤|血腥|裸照|通知|聊天|收据|门票|海报|菜单|聊天截屏/.test(e.pic)) return '';
        const term = items.find(([pattern]) => pattern.test(e.pic));
        if (term) return term[1];
        const key = sceneKey({ app: 'xhs', id: e.id, note: e.pic });
        return sceneTerms[key] || key || '';
    }
    if (
        !e ||
        !isApp(e.app) ||
        photoSource(p, e) !== 'gallery' ||
        e.coverType === 'text' ||
        e.media ||
        p.guest ||
        !['post', 'product', 'order'].includes(e.kind)
    )
        return '';
    const product = market(e.app);
    if (!product && (e.from === p.me || !(e.note || e.photoQuery || e.subject))) return '';
    const text = [e.note, e.title, e.text].filter(Boolean).join(' ');
    if (
        !product &&
        (privatePhoto.test(text) ||
            /私照|私信|身份证|聊天截屏|人脸|对镜|结婚证|自拍照|受伤|血腥|裸照|selfie|screenshot|portrait/i.test(
                text,
            ))
    )
        return '';
    let query = String(e.photoQuery || '')
        .trim()
        .toLowerCase();
    const terms = product ? e.title : e.note || e.title;
    if (/眼影盘/.test(terms) && query === 'eye shadow') query = 'eye shadow palette';
    if (/床头灯/.test(terms) && query === 'table lamp') query = 'bedside lamp';
    if (/^[a-z]{2,24}(?: [a-z]{2,24}){0,3}$/.test(query) && !unsafeSubject.test(query)) {
        const excluded = [p.me, p.main, e.owner, e.from, e.store, ...(p.contacts?.() || [])].flatMap(
            (s) =>
                String(s || '')
                    .toLowerCase()
                    .match(/[a-z]{2,}/g) || [],
        );
        if (!query.split(' ').some((word) => excluded.includes(word))) return query;
    }
    const fallback = items.find(([pattern]) => pattern.test(terms || ''));
    if (fallback) return fallback[1];
    const key = sceneKey(product ? { app: 'xhs', id: e.id, background: true, note: terms } : e);
    return sceneTerms[key] || key || '';
}
export function searchUrl(query, offset = 0) {
    const params = new URLSearchParams({
        origin: '*',
        action: 'query',
        format: 'json',
        formatversion: '2',
        generator: 'search',
        gsrsearch: query + ' filetype:bitmap',
        gsrnamespace: '6',
        gsrlimit: '6',
        prop: 'imageinfo',
        iiprop: 'url|extmetadata|size|mime',
        iiextmetadatafilter: 'Artist|LicenseShortName|LicenseUrl|Attribution',
        iiurlwidth: '500',
    });
    if (offset) params.set('gsroffset', String(offset));
    return 'https://commons.wikimedia.org/w/api.php?' + params;
}
const plain = (value) =>
    String(value || '')
        .replace(/<[^>]*>/g, ' ')
        .replace(/&(?:nbsp|#160);/gi, ' ')
        .replace(/&amp;/g, '&')
        .replace(/\s+/g, ' ')
        .trim();
const valid = (item) =>
    item &&
    Number.isSafeInteger(item.id) &&
    item.id > 0 &&
    typeof item.src === 'string' &&
    /^https:\/\/(?:thumb|upload)\.wikimedia\.org\/wikipedia\/commons\/thumb\/[0-9a-f]\/[0-9a-f]{2}\/[^\s\\?#]+\/\d+px-[^\s\\?#]+\.(?:jpe?g|webp|png)(?:\?[^\s\\#]*)?$/i.test(
        item.src,
    ) &&
    typeof item.title === 'string' &&
    typeof item.artist === 'string' &&
    ((item.license === 'Public domain' && !item.link) ||
        (/^(?:CC0|CC BY(?:-SA)? [1-4]\.0)$/i.test(item.license) &&
            /^https:\/\/creativecommons\.org\/(?:licenses|publicdomain)\/[a-z0-9./-]+$/i.test(item.link))) &&
    (item.artist || item.license === 'Public domain' || item.license === 'CC0');
export function commonsResults(data, query) {
    const hits = [];
    const words = query.toLowerCase().split(' ');
    for (const page of data?.query?.pages || []) {
        const info = page.imageinfo?.[0],
            meta = info?.extmetadata;
        if (
            !meta ||
            !/^image\/(?:jpeg|webp|png)$/.test(info.mime) ||
            !(info.width >= 300 && info.height >= 220) ||
            info.width / info.height > 2.5 ||
            info.height / info.width > 2
        )
            continue;
        const title = plain(page.title).replace(/^File:/, '');
        if (
            unsafeSubject.test(title) ||
            /\b(?:logo|icon|diagram|flag|map|vector|illustration|drawing|advertisement|poster|scan|painting|museum|statue|grave|war|accident|rally|protest|anatomy|dissection|autopsy|disease|shattered|ceiling|wholesale|banner|blueprint)\b/i.test(
                title,
            )
        )
            continue;
        const item = {
            id: page.pageid,
            src: info.thumburl,
            title,
            artist: plain(meta.Attribution?.value || meta.Artist?.value),
            license: plain(meta.LicenseShortName?.value),
            link:
                meta.LicenseShortName?.value === 'Public domain'
                    ? ''
                    : plain(meta.LicenseUrl?.value).replace(/^http:/, 'https:'),
        };
        if (!valid(item)) continue;
        const terms = words.filter((w) => title.toLowerCase().includes(w)).length;
        const phrase = title.toLowerCase().includes(query) ? 1 : 0;
        hits.push({
            item,
            terms,
            score: phrase + terms * 4 - (page.index || 1) + (info.mime === 'image/jpeg' ? 2 : 0),
        });
    }
    // Many Commons pages mention a term only in the background description.
    // Prefer files whose titles actually name the subject.
    const best = hits.some((x) => x.terms === words.length) ? words.length : 1;
    return hits
        .filter((x) => x.terms >= best)
        .sort((a, b) => b.score - a.score)
        .map((x) => x.item);
}
async function search(query, offset) {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 18000);
    try {
        const res = await fetch(searchUrl(query, offset), {
            signal: ctl.signal,
            credentials: 'omit',
            referrerPolicy: 'no-referrer',
            redirect: 'error',
        });
        if (!res.ok) throw Error('Gallery unavailable');
        return commonsResults(await res.json(), query);
    } finally {
        clearTimeout(timer);
    }
}
function preload(src) {
    return new Promise((resolve) => {
        const img = new Image();
        const finish = (ok) => {
            clearTimeout(timer);
            img.onload = img.onerror = null;
            resolve(ok);
        };
        const timer = setTimeout(() => finish(false), 12000);
        img.referrerPolicy = 'no-referrer';
        img.onload = () => finish(img.naturalWidth > 0);
        img.onerror = () => finish(false);
        img.src = src;
    });
}
// Only public photo metadata is cached. Nothing is written into the story.
export class OnlineGallery {
    constructor(p, lookup = search, load = preload) {
        this.p = p;
        this.lookup = lookup;
        this.load = load;
        this.cache = new Map();
        this.used = new Set();
        this.pool = new Map();
        this.pending = new Map();
        this.queue = [];
        this.running = 0;
    }
    key(e) {
        return (
            'jiji-photo-v1-' +
            hash(JSON.stringify([this.p.chatKey, e.app || e.channel, e.id, e.title, e.note || e.pic, e.photoQuery, e.coverType]))
        );
    }
    get(e) {
        if (!e || photoSource(this.p, e) !== 'gallery' || e.media || this.p.guest || e.coverType === 'text') return;
        const key = this.key(e);
        if (e.kind === 'record' && !photoSubject(this.p, e)) return;
        if (!this.cache.has(key)) {
            try {
                const stored = JSON.parse(globalThis.sessionStorage?.getItem(key) || 'null');
                if (valid(stored) && photoSubject(this.p, e)) {
                    this.cache.set(key, stored);
                    this.used.add(stored.id);
                }
            } catch {}
        }
        return this.cache.get(key);
    }
    drop(e) {
        const key = this.key(e);
        this.cache.set(key, null);
        try {
            globalThis.sessionStorage?.removeItem(key);
        } catch {}
    }
    results(q, offset = 0) {
        const key = q + '|' + offset;
        const hit = this.pool.get(key);
        if (hit && Date.now() < hit.until) return hit.promise;
        const promise = this.lookup(q, offset).catch(() => []);
        const entry = { promise, until: Date.now() + 1800000 };
        this.pool.set(key, entry);
        promise.then((list) => {
            if (!list.length) entry.until = Date.now() + 60000;
        });
        return promise;
    }
    async match(e, active = () => true, change = false) {
        const current = this.get(e);
        if (current && !change) return current;
        const q = photoSubject(this.p, e);
        if (!q || !active() || this.cache.get(this.key(e)) === null) return;
        const key = this.key(e);
        if (this.pending.has(key)) return this.pending.get(key);
        const task = (async () => {
            let list = await this.results(q);
            if (current) {
                if (!active()) return;
                if (list.every((x) => x.id === current.id)) list = await this.results(q, 6);
                const index = list.findIndex((x) => x.id === current.id);
                if (index >= 0) list = [...list.slice(index + 1), ...list.slice(0, index)];
            }
            // Preserve the relevance order within unused and previously seen files.
            const choices = [...list].sort((a, b) => Number(this.used.has(a.id)) - Number(this.used.has(b.id)));
            for (const item of choices) {
                if (item.id === current?.id) continue;
                if (!active() || photoSource(this.p, e) !== 'gallery') return;
                this.used.add(item.id);
                if (!(await this.load(item.src))) continue;
                if (!active() || photoSource(this.p, e) !== 'gallery') return;
                this.cache.set(key, item);
                try {
                    globalThis.sessionStorage?.setItem(key, JSON.stringify(item));
                } catch {}
                return item;
            }
        })();
        this.pending.set(key, task);
        try {
            return await task;
        } finally {
            this.pending.delete(key);
        }
    }
    // Stale cards in the queue are discarded when the phone changes screens.
    enqueue(active, run) {
        this.queue.push({ active, run });
        this.next();
    }
    next() {
        while (this.running < 2 && this.queue.length) {
            const job = this.queue.shift();
            if (!job.active()) continue;
            this.running++;
            job.run()
                .catch(() => {})
                .finally(() => {
                    this.running--;
                    this.next();
                });
        }
    }
}
