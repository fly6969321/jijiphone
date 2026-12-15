import { voiceRequest } from './voice-http.js';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';

export const info = {
    id: 'jiji-music',
    name: '咕叽Phone · 网易云音乐',
    description: '为当前酒馆会话提供扫码登录、个人歌单、搜索与播放。',
};

const pageSize = 30;
const isId = (id) => /^[1-9]\d{0,18}$/.test(String(id)) && ['string', 'number'].includes(typeof id);
function musicUrl(value) {
    try {
        const u = new URL(value);
        if (
            !/^https?:$/.test(u.protocol) ||
            u.username ||
            u.password ||
            u.port ||
            !/(^|\.)music\.(126\.net|127\.net|163\.com)$/.test(u.hostname)
        )
            return '';
        u.protocol = 'https:';
        return u.href;
    } catch {
        return '';
    }
}
function track(t) {
    return {
        id: String(t.id),
        title: String(t.name || '未知曲目').slice(0, 128),
        artist: (t.ar || t.artists || [])
            .map((x) => x.name)
            .join(' / ')
            .slice(0, 128),
        cover: musicUrl(t.al?.picUrl || t.album?.picUrl),
    };
}

// Only an opaque random reference goes in the signed SillyTavern session.
// No public HTTP proxy, passwords, browser-supplied account IDs or cookies.
export function register(router, api, now = Date.now) {
    const sessions = new Map();
    // Optional same-origin transport for providers that don't allow browser CORS.
    // Do not forward arbitrary URLs, headers, upstream errors or ST cookies.
    router.post('/speech', async (req, res) => {
        res.set('Cache-Control', 'no-store');
        if (!req.user?.profile?.handle || !req.session) return res.status(401).json({ error: 'user' });
        let request;
        try {
            request = voiceRequest(req.body, randomUUID());
        } catch {
            return res.status(400).json({ error: 'input' });
        }
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 50000);
        res.on('close', () => controller.abort());
        try {
            const response = await fetch(request.url, {
                method: 'POST',
                headers: request.headers,
                body: JSON.stringify(request.body),
                redirect: 'error',
                signal: controller.signal,
            });
            if (!response.ok)
                return res.status(response.status >= 400 ? response.status : 502).json({ error: 'speech' });
            const raw = await response.text();
            if (!res.destroyed) res.type('text/plain').send(raw);
        } catch {
            if (!res.destroyed) res.status(502).json({ error: 'speech' });
        } finally {
            clearTimeout(timer);
        }
    });
    const sweep = setInterval(() => {
        for (const [id, s] of sessions) if (s.expires <= now()) sessions.delete(id);
    }, 60000);
    sweep.unref();
    const call = async (method, args) => {
        const { body } = await api[method]({ timeout: 12000, randomCNIP: false, cookie: { os: 'pc' }, ...args });
        if (Number(body?.code) === -460 || (method === 'song_url_v1' && Number(body?.data?.[0]?.code) === -460))
            throw { body: { code: -460 } };
        if (body?.code === 301) throw { status: 301 };
        return body;
    };
    function route(name, fn) {
        router.post('/' + name, async (req, res) => {
            res.set('Cache-Control', 'no-store');
            const user = req.user?.profile?.handle;
            if (!user || !req.session) return res.status(401).json({ error: 'user' });
            const id = req.session.jijiMusic;
            const live = () => {
                const s = sessions.get(id);
                return s && s.user === user && s.expires > now() ? s : null;
            };
            const session = live();
            try {
                if (!['status', 'logout', 'qr', 'check'].includes(name) && !session?.uid)
                    return res.status(401).json({ error: 'login' });
                const result = await fn(session, req.body || {}, req.session, user);
                if (!['logout', 'qr'].includes(name) && session && session !== live())
                    return res.status(401).json({ error: 'login' });
                if (!result) return res.status(400).json({ error: 'input' });
                res.json(result);
            } catch (err) {
                if (session && (err?.status === 301 || err?.body?.code === 301)) {
                    sessions.delete(id);
                    return res.status(401).json({ error: 'login' });
                }
                // Preserve only the known refusal code, never the upstream payload.
                if (Number(err?.body?.code) === -460)
                    return res.status(400).json({ error: 'music', code: -460 });
                // SDK exceptions can contain headers and response bodies.
                res.status(502).json({ error: 'music' });
            }
        });
    }
    const status = (s) => ({ loggedIn: Boolean(s?.uid), nickname: s?.nickname || '' });
    route('status', status);
    route('logout', (s, _, session) => {
        if (s) sessions.delete(session.jijiMusic);
        delete session.jijiMusic;
        return status(null);
    });
    route('qr', async (s, _, session, user) => {
        if (s?.uid) return status(s);
        const key = (await call('login_qr_key', {})).data?.unikey;
        if (!key) throw Error();
        const qr = (await call('login_qr_create', { key, qrimg: true })).data?.qrimg;
        if (!qr?.startsWith('data:image/png;base64,')) throw Error();
        if (s) sessions.delete(session.jijiMusic);
        const id = (session.jijiMusic = randomUUID());
        sessions.set(id, { user, key, expires: now() + 180000 });
        return { qr };
    });
    route('check', async (s) => {
        if (!s) return { code: 800 };
        if (s.uid) return { code: 803, ...status(s) };
        const result = await call('login_qr_check', { key: s.key });
        const code = Number(result?.code);
        if ([800, 801, 802].includes(code)) return { code };
        if (code !== 803 || !result.cookie) throw Error();
        const profile = (await call('user_account', { cookie: result.cookie })).profile;
        if (!isId(profile?.userId) || s.expires <= now()) throw Error();
        Object.assign(s, {
            cookie: result.cookie,
            uid: profile.userId,
            nickname: String(profile.nickname || '云音乐用户').slice(0, 60),
            expires: now() + 12 * 3600000,
        });
        delete s.key;
        return { code, ...status(s) };
    });
    for (const type of ['lists', 'tracks', 'search'])
        route(type, async (s, { id, keywords, offset = 0 }) => {
            if (!Number.isSafeInteger(offset) || offset < 0 || offset > 30000) return;
            const options = { cookie: s.cookie, limit: pageSize, offset };
            if (type === 'lists') {
                const result = await call('user_playlist', { ...options, uid: s.uid });
                const items = result.playlist
                    .filter((t) => isId(t.id))
                    .map((t) => ({
                        id: String(t.id),
                        title: String(t.name).slice(0, 128),
                        artist: (Number(t.trackCount) || 0) + ' 首',
                        cover: musicUrl(t.coverImgUrl),
                    }));
                return { items, more: result.more ?? items.length === pageSize };
            }
            let songs, more;
            if (type === 'tracks') {
                if (!isId(id)) return;
                songs = (await call('playlist_track_all', { ...options, id })).songs;
            } else {
                if (typeof keywords !== 'string' || !keywords.trim() || keywords.length > 64) return;
                const { result } = await call('cloudsearch', { ...options, keywords, type: 1 });
                songs = result.songs || [];
                more = offset + pageSize < result.songCount;
            }
            return { items: songs.filter((t) => isId(t.id)).map(track), more: more ?? songs.length === pageSize };
        });
    route('url', async (s, { id }) => {
        if (!isId(id)) return;
        const t = (await call('song_url_v1', { id, level: 'standard', cookie: s.cookie })).data?.[0];
        return { url: String(t?.id) === String(id) ? musicUrl(t?.url) : '', trial: Boolean(t?.freeTrialInfo) };
    });
    return () => {
        clearInterval(sweep);
        sessions.clear();
    };
}
let dispose;
export async function init(router) {
    const require = createRequire(import.meta.url);
    const sdk = require('NeteaseCloudMusicApi');
    // The plugin has its own private dependency tree. Suppress raw upstream errors.
    require('NeteaseCloudMusicApi/util/logger.js').error = () => {};
    dispose = register(router, sdk);
}
export async function exit() {
    dispose?.();
}
