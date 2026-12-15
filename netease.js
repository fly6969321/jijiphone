// Browser-side music sources. Only fixed, public NetEase requests go through
// SillyTavern. The optional loopback service never receives the tavern headers.
import { neteaseURL } from './player.js';

const limit = 30;
const loginRequired = () => Object.assign(Error('请重新扫码登录网易云'), { login: true });
// Never echo arbitrary upstream messages or session details to the user.
export function checkMusicStatus(data) {
    if (Number(data?.code) === -460)
        throw Object.assign(Error('网易云提示网络环境有风险，请稍后再试（-460）'), { musicCode: -460 });
}
const validId = (value) =>
    /^(?:[1-9]\d{0,17})$/.test(String(value)) && ['string', 'number'].includes(typeof value);
export const defaultLocal = 'http://127.0.0.1:3000';

export function localAddress(input) {
    let address;
    try {
        address = new URL(input.trim());
    } catch {}
    if (
        !address ||
        !['http:', 'https:'].includes(address.protocol) ||
        !['127.0.0.1', 'localhost', '[::1]'].includes(address.hostname) ||
        !address.port ||
        address.username ||
        address.password ||
        address.search ||
        address.hash ||
        address.pathname !== '/'
    )
        throw Error('请填写本机地址和端口，例如 ' + defaultLocal);
    if (address.origin === globalThis.location?.origin)
        throw Error('这里填网易云 API 的端口，请和酒馆端口区分开');
    return address.origin;
}

export function songPage(id) {
    return validId(id) ? 'https://music.163.com/m/song?id=' + id : '';
}

// The command never includes free-form input from the address field.
export function termuxCommand(address, origin) {
    let local;
    try {
        local = new URL(localAddress(address));
    } catch {
        return '';
    }
    if (local.protocol !== 'http:' || local.hostname === '[::1]' || Number(local.port) < 1) return '';
    const cors = /^https?:\/\/(?:127\.0\.0\.1|localhost|\[::1\])(?::\d+)?$/.test(origin)
        ? origin
        : 'http://127.0.0.1:8000,http://localhost:8000';
    return (
        'HOST=127.0.0.1 PORT=' +
        local.port +
        ' CORS_ALLOW_ORIGIN=' +
        cors +
        ' npx --yes --ignore-scripts NeteaseCloudMusicApi@4.34.1'
    );
}

// Accept copied share text and mobile/desktop song and playlist links. Never
// follow arbitrary URLs or forward account and tracking parameters.
export function musicQuery(input) {
    const text = input.trim();
    const link = text.match(/https?:\/\/[^\s]+/i)?.[0];
    if (!link) {
        if (!text || text.length > 64) throw Error('请输入 1 到 64 个字的歌名或歌手');
        return { type: 'search', title: text, args: { keywords: text } };
    }
    try {
        const u = new URL(link);
        if (
            ['music.163.com', 'y.music.163.com', 'm.music.163.com'].includes(u.hostname) &&
            !u.username &&
            !u.password &&
            !u.port
        ) {
            const path = u.hash.startsWith('#/') ? new URL(u.hash.slice(1), u.origin) : u;
            const match = /^\/(?:m\/)?(song|playlist)\/?$/i.exec(path.pathname);
            const id = path.searchParams.get('id');
            if (match && validId(id))
                return match[1].toLowerCase() === 'song'
                    ? { type: 'detail', title: '网易云单曲', args: { id } }
                    : { type: 'tracks', title: '网易云歌单', args: { id } };
        }
    } catch {}
    throw Error('请粘贴含有 id 的网易云单曲或歌单链接，也可以直接搜歌名');
}

const mediaURL = (src) => neteaseURL(String(src || '').replace(/^http:\/\//i, 'https://'));
function tracks(songs, more) {
    if (!Array.isArray(songs)) throw Error('暂时没有取到歌曲，请换个关键词或检查音乐来源');
    const items = songs
        .filter((t) => validId(t?.id))
        .slice(0, limit)
        .map((t) => ({
            id: String(t.id),
            title: String(t.name || '未知曲目').slice(0, 128),
            artist: (Array.isArray(t.ar) ? t.ar : Array.isArray(t.artists) ? t.artists : [])
                .map((a) => a?.name)
                .filter(Boolean)
                .join(' / ')
                .slice(0, 128),
            cover: mediaURL(t.al?.picUrl || t.album?.picUrl),
        }));
    return { items, more: !!items.length && (more ?? items.length === limit) };
}

function parse(action, body, id, offset) {
    if (action === 'search') {
        const r = body?.result;
        if (!r || typeof r !== 'object') throw Error('搜歌暂时不可用，请试试网易云链接或本机 API');
        return tracks(r.songs || [], r.songCount == null ? r.hasMore : offset + limit < r.songCount);
    }
    if (action === 'detail')
        return tracks(
            Array.isArray(body.songs) ? body.songs.filter((t) => String(t?.id) === String(id)) : null,
            false,
        );
    if (action === 'tracks') return tracks(body.songs);
    if (action === 'lists') {
        if (!Array.isArray(body.playlist)) throw Error('无法读取个人歌单，请重新扫码');
        const items = body.playlist
            .filter((t) => validId(t?.id))
            .slice(0, limit)
            .map((t) => ({
                id: String(t.id),
                title: String(t.name).slice(0, 128),
                artist: (Number(t.trackCount) || 0) + ' 首',
                cover: mediaURL(t.coverImgUrl),
            }));
        return { items, more: body.more ?? items.length === limit };
    }
    if (action === 'url') {
        const song = body.data?.[0];
        checkMusicStatus(song);
        return {
            url: String(song?.id) === String(id) ? mediaURL(song.url) : '',
            trial: !!song?.freeTrialInfo,
        };
    }
    throw Error('请选择音乐来源');
}

function validate(action, { id, offset = 0, keywords }) {
    if (!Number.isSafeInteger(offset) || offset < 0 || offset > 30000) throw Error('页码无效');
    if (['url', 'tracks', 'detail'].includes(action) && !validId(id)) throw Error('歌曲或歌单编号无效');
    if (action === 'search' && (typeof keywords !== 'string' || !keywords.trim() || keywords.length > 64))
        throw Error('请检查搜索关键词');
}

export async function publicMusic(ctx, action, args = {}) {
    if (action === 'status') return { loggedIn: false };
    validate(action, args);
    const { id, keywords, offset = 0 } = args;
    async function read(path, params) {
        const url = 'https://music.163.com/api/' + path + '?' + new URLSearchParams(params);
        const r = await fetch('/api/search/visit', {
            method: 'POST',
            credentials: 'same-origin',
            redirect: 'error',
            headers: { 'Content-Type': 'application/json', ...ctx.getRequestHeaders?.() },
            body: JSON.stringify({ url, html: false }),
            signal: AbortSignal.timeout?.(18000),
        }).catch(() => null);
        const data = await r?.json().catch(() => null);
        checkMusicStatus(data);
        if (!r?.ok || !data || Number(data.code) !== 200)
            throw Error('酒馆未能读取网易云公开曲库，请检查网络或改用本机 API');
        return data;
    }
    let body;
    if (action === 'search') body = await read('cloudsearch/pc', { s: keywords, type: 1, limit, offset });
    else if (action === 'detail') body = await read('song/detail/', { id, ids: '[' + id + ']' });
    else if (action === 'url')
        body = await read('song/enhance/player/url', { ids: '[' + id + ']', br: 128000 });
    else if (action === 'tracks') {
        const { playlist } = await read('v6/playlist/detail', { id, n: limit });
        if (!playlist || String(playlist.id) !== String(id))
            throw Error('请检查歌单是否公开，私人歌单需要扫码登录');
        const refs = Array.isArray(playlist.trackIds) ? playlist.trackIds : [];
        if (!offset && (!refs.length || playlist.tracks?.length >= Math.min(limit, refs.length)))
            return tracks(playlist.tracks, refs.length > limit);
        const ids = refs
            .slice(offset, offset + limit)
            .map((t) => t?.id)
            .filter(validId);
        if (!ids.length) return tracks([], false);
        const songs = (await read('song/detail/', { ids: '[' + ids.join(',') + ']' })).songs;
        if (!Array.isArray(songs)) throw Error('暂时无法读取歌单');
        const byId = new Map(songs.map((t) => [String(t?.id), t]));
        return tracks(
            ids.map((id) => byId.get(String(id))),
            offset + limit < refs.length,
        );
    } else throw Error('请先连接本机 API 或酒馆组件再扫码');
    return parse(action, body, id, offset);
}

// A login is local to this tab and this API instance. Do not persist a QR
// key, nickname or cookie in extension settings, a chat or browser storage.
export class LocalMusic {
    #session;
    #key;
    #base;
    constructor(address) {
        this.#base = localAddress(address);
    }
    get address() {
        return this.#base;
    }
    async #call(endpoint, params = {}, cookie = '') {
        const response = await fetch(this.#base + '/' + endpoint + '?timestamp=' + Date.now(), {
            method: 'POST',
            credentials: 'omit',
            cache: 'no-store',
            referrerPolicy: 'no-referrer',
            redirect: 'error',
            body: new URLSearchParams({ ...params, noCookie: 'true', ...(cookie ? { cookie } : {}) }),
            signal: AbortSignal.timeout?.(18000),
        }).catch(() => null);
        if (!response) throw Error('连不上本机 API，请检查服务、端口和跨域设置');
        const data = await response.json().catch(() => null);
        checkMusicStatus(data);
        if (endpoint === 'login/status' && response.ok && Number(data?.data?.code) === 200) return data;
        if (Number(data?.code) === 301 || response.status === 401) {
            if (cookie && this.#session?.cookie === cookie) this.#session = null;
            throw loginRequired();
        }
        if (!response.ok || !data || ![200, 800, 801, 802, 803].includes(Number(data.code))) {
            const code = Number.isSafeInteger(Number(data?.code)) ? Number(data.code) : response.status;
            const message =
                endpoint === 'song/url/v1'
                    ? '获取播放地址失败（' + code + '），请稍后再试'
                    : '本机 API 返回异常（' + code + '），请检查服务';
            throw Object.assign(Error(message), { status: response.status });
        }
        return data;
    }
    async test() {
        let version;
        try {
            version = (await this.#call('inner/version')).data?.version;
        } catch (err) {
            if (err.status !== 404) throw err;
            // Older builds lack /inner/version. Check the anonymous response shape only.
            const { data } = await this.#call('login/status');
            if (data && typeof data === 'object' && ('account' in data || 'profile' in data)) return '兼容版';
            throw err;
        }
        if (!/^\d+\.\d+(?:\.\d+)?/.test(version)) throw Error('此端口没有返回网易云 API 版本');
        return String(version).slice(0, 32);
    }
    async request(action, args = {}, current = () => true) {
        validate(action, args);
        if (action === 'logout' || this.#session?.expires <= Date.now()) {
            this.#session = null;
            this.#key = '';
            if (!['logout', 'status', 'qr'].includes(action)) throw loginRequired();
        }
        const session = this.#session;
        const status = { loggedIn: !!session, nickname: session?.nickname || '' };
        if (['status', 'logout'].includes(action)) return status;
        if (action === 'qr') {
            if (session) return status;
            this.#key = '';
            const key = (await this.#call('login/qr/key')).data?.unikey;
            if (!key || !current()) throw Error('无法获取登录码');
            const data = await this.#call('login/qr/create', { key, qrimg: true });
            if (current()) this.#key = key;
            return { qr: data.data?.qrimg };
        }
        if (action === 'check') {
            const key = this.#key;
            if (!key) return { code: 800 };
            const state = await this.#call('login/qr/check', { key });
            const code = Number(state.code);
            if ([800, 801, 802].includes(code)) return { code };
            if (
                code !== 803 ||
                !current() ||
                key !== this.#key ||
                typeof state.cookie !== 'string' ||
                !state.cookie
            )
                throw Error('请重新扫码');
            const { profile } = await this.#call('user/account', {}, state.cookie);
            if (!validId(profile?.userId) || !current() || key !== this.#key)
                throw Error('未能确认账号，请重新扫码');
            const nickname = String(profile.nickname || '云音乐用户').slice(0, 60);
            this.#key = '';
            this.#session = {
                cookie: state.cookie,
                uid: profile.userId,
                nickname,
                expires: Date.now() + 12 * 3600000,
            };
            return { code, loggedIn: true, nickname };
        }
        const { id, keywords, offset = 0 } = args;
        const page = { limit, offset };
        if (action === 'lists' && !session) throw loginRequired();
        const request = {
            search: ['cloudsearch', { keywords, type: 1, ...page }],
            tracks: ['playlist/track/all', { id, ...page }],
            detail: ['song/detail', { ids: id }],
            lists: ['user/playlist', { uid: session?.uid, ...page }],
            url: ['song/url/v1', { id, level: 'standard' }],
        }[action];
        if (!Array.isArray(request)) throw Error('不支持的音乐操作');
        const data = await this.#call(...request, session?.cookie);
        if (this.#session !== session) throw Error('登录状态已变化，请重新选择');
        return parse(action, data, id, offset);
    }
}
