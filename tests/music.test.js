import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Phone } from '../phone.js';
import { view } from '../views.js';
import { showAvatar } from '../chat-view.js';
import { conversationContext } from '../context.js';
import { register } from '../music-server/index.mjs';
import { Player, neteaseURL } from '../player.js';

function fixture() {
    const moments = ['沈砚', '南风'].map((from) => ({ type: 'moment', from, text: from + '在海边' }));
    const ctx = {
        chatMetadata: {},
        extensionSettings: {},
        chatId: 'a',
        name1: '阿迟',
        name2: '沈砚',
        chat: [
            { name: '沈砚', mes: '出门散步。<!--JJPHONE ' + JSON.stringify(moments) + '-->', send_date: 'today' },
        ],
    };
    const p = new Phone(() => ctx);
    const audio = {
        paused: true,
        play() {
            this.paused = false;
        },
        pause() {
            this.paused = true;
            this.onpause();
        },
        load() {},
        getAttribute(k) {
            return this[k];
        },
        removeAttribute(k) {
            delete this[k];
        },
    };
    const errors = [];
    const player = new Player(
        p,
        async () => ({ url: 'https://m8.music.126.net/song.mp3?key=private' }),
        () => {},
        (msg) => errors.push(msg),
        audio,
    );
    return { ctx, p, player, audio, errors };
}

test('点角色头像只读该作者的朋友圈，保留自己的头像入口和其他人未读', () => {
    const { p } = fixture();
    assert.match(showAvatar(p, p.main), /data-act="profileMoments"/);
    assert.match(showAvatar(p, p.me), /data-act="avatar"/);
    const html = view({ p, route: 'profileMoments', momentName: p.main });
    assert.match(html, /沈砚在海边/);
    assert.doesNotMatch(html, /南风在海边|data-act="publish"/);
    assert.deepEqual(
        p.unbox().map((e) => e.from),
        ['南风'],
    );
    assert.match(view({ p, route: 'moments' }), /南风在海边/);
    assert.deepEqual(p.unbox(), []);
});

test('开始播放后才记入一起听，暂停继续不重复，曲名只进对应微信和本分支剧情', async () => {
    const { ctx, p, player, audio } = fixture();
    player.join('沈砚');
    await player.replace([{ id: '123', title: '微光', artist: '阿晓', cover: 'private' }], 0);
    assert.equal(p.db.turns.length, 0);
    audio.onplaying();
    player.toggle();
    await player.toggle();
    audio.onplaying();
    assert.equal(p.db.turns.length, 1);
    assert.doesNotMatch(JSON.stringify(ctx.chatMetadata), /private|126.net/);
    assert.match(conversationContext(p, '沈砚'), /一起听了《微光》 · 阿晓/);
    assert.doesNotMatch(conversationContext(p, '南风'), /微光/);
    const prompt = (type, who) => {
        const rows = structuredClone(ctx.chat);
        p.pending = who ? { who } : null;
        p.intercept(rows, 4096, type);
        return rows[0].mes;
    };
    assert.match(prompt('quiet', '沈砚'), /微光/);
    assert.doesNotMatch(prompt('quiet', '南风'), /微光/);
    assert.match(prompt('normal'), /微光/);
    const old = ctx.chat[0].mes;
    ctx.chat[0].mes = '另一个分支。';
    p.sync();
    player.sync();
    assert.equal(player.partner, '');
    assert.doesNotMatch(prompt('normal'), /微光/);
    ctx.chat[0].mes = old;
    p.sync();
    assert.match(prompt('normal'), /微光/);
});

test('独自播放、退出、失效链接或切换聊天后迟到的结果都不写入剧情', async () => {
    const { ctx, p, player, audio, errors } = fixture();
    const tracks = [
        { id: '1', title: '橙色' },
        { id: '2', title: '蓝色' },
    ];
    await player.replace(tracks, 0);
    audio.onplaying();
    assert.equal(p.db.turns.length, 0);
    player.join('沈砚');
    player.join('沈砚');
    assert.equal(p.db.turns.length, 1);
    player.leave();
    await player.step(1);
    audio.onplaying();
    assert.equal(p.db.turns.length, 1);
    player.request = async () => ({ url: '' });
    await player.step(1);
    assert.equal(errors.length, 1);
    assert.equal(player.playing, false);
    player.join('沈砚');
    let resolve;
    player.request = () => new Promise((r) => (resolve = r));
    const running = player.step(1);
    ctx.chatId = 'b';
    player.reset();
    resolve({ url: 'https://m8.music.126.net/old.mp3' });
    await running;
    assert.equal(audio.src, undefined);
    assert.equal(player.partner, '');
    assert.equal(p.db.turns.length, 1);
    for (const url of [
        'http://m8.music.126.net/m',
        'https://music.126.net.fake.org/',
        'https://user:pw@p1.music.126.net/',
        'blob:abc',
        'javascript:foo',
    ])
        assert.equal(neteaseURL(url), '');
});

function service(t) {
    const handlers = {};
    const response = (body) => async () => ({ body });
    const taken = [];
    const api = {
        login_qr_key: response({ data: { unikey: 'secret' } }),
        login_qr_create: response({ data: { qrimg: 'data:image/png;base64,AAAA' } }),
        login_qr_check: response({ code: 803, cookie: 'private-session' }),
        user_account: response({ profile: { userId: 303, nickname: '听众', private: 'secret' } }),
        user_playlist: async (opts) => {
            taken.push(opts);
            return {
                body: {
                    playlist: [
                        { id: 4, name: '收藏', trackCount: 8, coverImgUrl: 'http://p1.music.126.net/cover.jpg' },
                    ],
                },
            };
        },
        playlist_track_all: response({
            songs: [
                { id: 8, name: '月亮', ar: [{ name: '星河' }], al: { picUrl: 'https://not-music.example/photo' } },
            ],
        }),
        cloudsearch: response({ result: { songs: [{ id: 1, name: '微光' }], songCount: 1 } }),
        song_url_v1: response({
            data: [{ id: 8, url: 'http://m8.music.126.net/audio.mp3', freeTrialInfo: { start: 0, end: 30 } }],
        }),
    };
    let clock = 100;
    const dispose = register(
        {
            post(path, fn) {
                handlers[path] = fn;
            },
        },
        api,
        () => clock,
    );
    t.after(dispose);
    const session = {};
    async function post(path, body = {}, browser = session, handle = 'A') {
        const result = { code: 200 };
        const res = {
            set(k, v) {
                assert.equal(v, 'no-store');
            },
            status(n) {
                result.code = n;
                return res;
            },
            json(data) {
                result.data = data;
            },
        };
        await handlers['/' + path]({ session: browser, body, user: { profile: { handle } } }, res);
        assert.doesNotMatch(JSON.stringify([result, browser]), /secret|private-session/);
        return result;
    }
    return {
        post,
        api,
        taken,
        session,
        advance(ms) {
            clock += ms;
        },
    };
}
test('扫码、按会话隔离歌单、搜索、试听和退出，响应不包含凭据', async (t) => {
    const { post, taken, session } = service(t);
    assert.equal((await post('status')).data.loggedIn, false);
    assert.equal((await post('lists')).code, 401);
    await post('qr');
    assert.equal((await post('check')).data.nickname, '听众');
    assert.equal((await post('status', {}, session, 'B')).data.loggedIn, false);
    assert.equal((await post('lists', {}, {})).code, 401);
    const lists = await post('lists', { cookie: 'ignore', uid: 'ignore', offset: 30 });
    assert.equal(lists.data.items[0].cover, 'https://p1.music.126.net/cover.jpg');
    assert.equal(taken[0].uid, 303);
    assert.equal(taken[0].offset, 30);
    assert.equal(taken[0].cookie, 'private-session');
    assert.equal((await post('tracks', { id: '4' })).data.items[0].cover, '');
    assert.equal((await post('tracks', { id: '4,' })).code, 400);
    assert.equal((await post('search', { keywords: '微光' })).data.items[0].title, '微光');
    assert.deepEqual((await post('url', { id: '8' })).data, {
        url: 'https://m8.music.126.net/audio.mp3',
        trial: true,
    });
    assert.equal((await post('url', { id: '3' })).data.url, '');
    await post('logout');
    assert.equal((await post('tracks', { id: '4' })).code, 401);
});
test('过期扫码、退出期间返回的歌单和过期登录无法复用', async (t) => {
    const { post, advance, api } = service(t);
    await post('qr');
    advance(181000);
    assert.equal((await post('check')).data.code, 800);
    await post('qr');
    await post('check');
    let resolve;
    api.user_playlist = () => new Promise((r) => (resolve = r));
    const pending = post('lists');
    await post('logout');
    resolve({ body: { playlist: [] } });
    assert.equal((await pending).code, 401);
    await post('qr');
    await post('check');
    advance(12 * 3600000);
    assert.equal((await post('status')).data.loggedIn, false);
});

test('服务端只返回网易云限制码，保留原会话并过滤错误里的账号信息', async (t) => {
    const { post, api } = service(t);
    await post('qr');
    await post('check');
    api.song_url_v1 = async () => {
        throw { status: 400, body: { code: -460, message: 'secret', cookie: 'private-session' } };
    };
    assert.deepEqual(await post('url', { id: 8 }), { code: 400, data: { error: 'music', code: -460 } });
    assert.equal((await post('status')).data.loggedIn, true);
});

test('播放受限后为原曲选择音频，保留队列、共听对象和曲名，只在实际播放时记录', async (t) => {
    const { p, player, audio, ctx } = fixture();
    const released = [];
    t.mock.method(URL, 'createObjectURL', () => 'blob:local-copy');
    t.mock.method(URL, 'revokeObjectURL', (url) => released.push(url));
    let lookups = 0;
    player.request = async (_, { id }) => {
        if (id === '23') {
            lookups++;
            throw Object.assign(Error('网易云提示网络风险'), { musicCode: -460 });
        }
        return { url: 'https://m8.music.126.net/24.mp3' };
    };
    const queue = [
        { id: '23', title: '海边', artist: '沈砚' },
        { id: '24', title: '夜空' },
    ];
    player.join('沈砚');
    await player.replace(queue, 0);
    assert.equal(player.problem, 'risk');
    assert.equal(p.db.turns.length, 0);
    assert.equal(audio.src, undefined);
    const ticket = player.serial;
    await player.useCopy({ type: 'audio/mpeg', name: 'private-file.mp3' }, ticket);
    assert.equal(player.problem, '');
    assert.equal(player.partner, '沈砚');
    assert.equal(player.queue, queue);
    assert.equal(audio.src, 'blob:local-copy');
    assert.equal(p.db.turns.length, 0);
    audio.onplaying();
    audio.onplaying();
    assert.equal(p.db.turns.length, 1);
    assert.match(p.listening('沈砚'), /海边/);
    assert.doesNotMatch(JSON.stringify([ctx.chatMetadata, player.queue]), /private-file|blob:|网络风险/);
    await player.step(1);
    assert.equal(audio.src, 'https://m8.music.126.net/24.mp3');
    await player.step(-1);
    assert.equal(lookups, 1);
    assert.equal(audio.src, 'blob:local-copy');
    player.reset();
    assert.deepEqual(released, ['blob:local-copy']);
    assert.equal(player.copies.size, 0);
});
test('换歌后忽略旧文件选择，音频解码失败后清理文件并允许重选', async (t) => {
    const { player, audio, p } = fixture();
    let created = 0;
    const released = [];
    t.mock.method(URL, 'createObjectURL', () => 'blob:copy-' + ++created);
    t.mock.method(URL, 'revokeObjectURL', (url) => released.push(url));
    player.request = async () => ({ url: '' });
    await player.replace(
        [
            { id: '1', title: '一' },
            { id: '2', title: '二' },
        ],
        0,
    );
    const ticket = player.serial;
    await player.step(1);
    const file = { type: 'audio/mpeg', name: 'private.mp3' };
    await player.useCopy(file, ticket);
    assert.equal(created, 0);
    assert.equal(player.problem, 'unavailable');
    await player.useCopy(file, player.serial);
    audio.error = { code: 3 };
    audio.onerror();
    assert.equal(player.problem, 'audio');
    assert.deepEqual(released, ['blob:copy-1']);
    assert.equal(p.db.turns.length, 0);
    player.clear();
    assert.equal(released.length, 1);
});
