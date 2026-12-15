import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
    LocalMusic,
    defaultLocal,
    localAddress,
    musicQuery,
    publicMusic,
    songPage,
    termuxCommand,
} from '../netease.js';
import { Music } from '../music.js';

const json = (data, status = 200) =>
    new Response(JSON.stringify({ code: 200, ...data }), {
        status,
        headers: { 'Content-Type': 'application/json' },
    });
const song = {
    id: 23,
    name: '晴天',
    ar: [{ name: '甲' }, { name: '乙' }],
    al: { picUrl: 'http://p3.music.126.net/a.jpg' },
};

test('识别歌名、网易云分享文字、网页和手机链接，去掉分享人信息', () => {
    assert.deepEqual(musicQuery('  晴天  '), { type: 'search', title: '晴天', args: { keywords: '晴天' } });
    assert.deepEqual(musicQuery('分享单曲 https://music.163.com/#/song?id=23&userid=9000 (来自网易云音乐)'), {
        type: 'detail',
        title: '网易云单曲',
        args: { id: '23' },
    });
    assert.deepEqual(musicQuery('https://y.music.163.com/m/playlist?id=12&userid=93'), {
        type: 'tracks',
        title: '网易云歌单',
        args: { id: '12' },
    });
    for (const query of [
        ' ',
        '字'.repeat(65),
        'https://music.163.com.invalid/song?id=8',
        'https://music.163.com/song?id=-1',
        'https://music.163.com/artist?id=77',
    ])
        assert.throws(() => musicQuery(query));
});
test('内置曲库只在主动使用时请求酒馆，按关键词分页，单曲核对编号', async (t) => {
    const ctx = { getRequestHeaders: () => ({ 'X-CSRF-Token': 'tavern' }) };
    const calls = [];
    t.mock.method(globalThis, 'fetch', async (path, init) => {
        calls.push({ path, init });
        const u = new URL(JSON.parse(init.body).url);
        if (u.pathname.endsWith('cloudsearch/pc')) return json({ result: { songs: [song], songCount: 31 } });
        return json({ songs: [song, { ...song, id: 24 }] });
    });
    assert.equal((await publicMusic(ctx, 'status')).loggedIn, false);
    await assert.rejects(publicMusic(ctx, 'url', { id: '1&ids=2' }));
    await assert.rejects(publicMusic(ctx, 'tracks', { id: 22, offset: -1 }));
    await assert.rejects(publicMusic(ctx, 'qr'));
    assert.equal(calls.length, 0);
    const result = await publicMusic(ctx, 'search', { keywords: '晴&天', offset: 30 });
    assert.deepEqual(result, {
        items: [{ id: '23', title: '晴天', artist: '甲 / 乙', cover: 'https://p3.music.126.net/a.jpg' }],
        more: false,
    });
    const { path, init } = calls[0];
    assert.equal(path, '/api/search/visit');
    assert.equal(init.headers['X-CSRF-Token'], 'tavern');
    assert.equal(init.credentials, 'same-origin');
    assert.deepEqual(JSON.parse(init.body), {
        url: 'https://music.163.com/api/cloudsearch/pc?s=%E6%99%B4%26%E5%A4%A9&type=1&limit=30&offset=30',
        html: false,
    });
    assert.deepEqual((await publicMusic(ctx, 'detail', { id: '23' })).items, result.items);
});
test('公开歌单按原顺序翻页，首屏返回的歌曲不足时也不跳过曲目', async (t) => {
    const trackIds = Array.from({ length: 32 }, (_, i) => ({ id: i + 1 }));
    t.mock.method(globalThis, 'fetch', async (_, init) => {
        const u = new URL(JSON.parse(init.body).url);
        if (u.pathname.endsWith('playlist/detail'))
            return json({ playlist: { id: 99, trackIds, tracks: [{ ...song, id: 1 }] } });
        const ids = JSON.parse(u.searchParams.get('ids'));
        return json({ songs: ids.reverse().map((id) => ({ ...song, id })) });
    });
    const first = await publicMusic({}, 'tracks', { id: 99 });
    assert.equal(first.items.length, 30);
    assert.equal(first.items.at(-1).id, '30');
    assert.equal(first.more, true);
    const last = await publicMusic({}, 'tracks', { id: 99, offset: 30 });
    assert.deepEqual(
        last.items.map((t) => t.id),
        ['31', '32'],
    );
    assert.equal(last.more, false);
});
test('保留试听标志，拒绝错曲、外站地址，酒馆不支持时不展示原始响应', async (t) => {
    const data = [
        { id: 23, url: 'http://m8.music.126.net/1.mp3', freeTrialInfo: {} },
        { id: 24, url: 'https://m8.music.126.net/1.mp3' },
        { id: 23, url: 'https://example.org/a.mp3' },
        { id: 23, url: null },
    ];
    t.mock.method(globalThis, 'fetch', async () =>
        data.length ? json({ data: [data.shift()] }) : new Response('upstream detail', { status: 500 }),
    );
    const play = () => publicMusic({}, 'url', { id: '23' });
    assert.deepEqual(await play(), { url: 'https://m8.music.126.net/1.mp3', trial: true });
    for (let i = 0; i < 3; i++) assert.equal((await play()).url, '');
    await assert.rejects(play(), /酒馆未能读取/);
});
test('本机模式只允许回环地址，拒绝携带账号、路径、参数和外站地址', () => {
    assert.equal(localAddress('  ' + defaultLocal + '/ '), defaultLocal);
    assert.equal(localAddress('http://localhost:3030'), 'http://localhost:3030');
    assert.equal(localAddress('https://[::1]:3001'), 'https://[::1]:3001');
    for (const host of [
        'http://localhost',
        'https://example.org:3000',
        'http://user@127.0.0.1:3000',
        'http://127.0.0.1:3000@other.com:3000',
        defaultLocal + '/abc',
        defaultLocal + '?x=3',
        'ftp://localhost:3000',
    ])
        assert.throws(() => new LocalMusic(host));
});
test('旧版本机 API 缺少版本接口时核对登录状态格式，不把普通网页当成 API', async (t) => {
    const api = new LocalMusic(defaultLocal);
    let ok = true;
    t.mock.method(globalThis, 'fetch', async (path) =>
        path.includes('inner/version')
            ? json({ code: 404 }, 404)
            : ok
              ? json({ data: { code: 200, account: null, profile: null } })
              : new Response('<html>site</html>'),
    );
    assert.equal(await api.test(), '兼容版');
    ok = false;
    await assert.rejects(api.test(), /本机 API/);
});

function mockLocal(t) {
    const api = new LocalMusic(defaultLocal);
    const calls = [];
    const responses = {
        '/inner/version': { data: { version: '4.34.1' } },
        '/login/qr/key': { data: { unikey: 'login-code' } },
        '/login/qr/create': { data: { qrimg: 'qr-image' } },
        '/login/qr/check': { code: 803, cookie: 'stub-private' },
        '/user/account': { profile: { nickname: '阿迟', userId: 999 } },
        '/user/playlist': { playlist: [{ id: 77, name: '春日', trackCount: 2 }] },
        '/playlist/track/all': { songs: [song] },
        '/song/url/v1': { data: [{ id: 23, url: 'https://m8.music.126.net/a.mp3' }] },
    };
    t.mock.method(globalThis, 'fetch', async (path, init) => {
        const u = new URL(path);
        calls.push({ u, init });
        const result = responses[u.pathname];
        return json(result);
    });
    return { api, calls, responses };
}
test('扫码成功后可读歌单、加载歌曲，凭据仅发到本机的请求体，退出清除会话', async (t) => {
    const { api, calls } = mockLocal(t);
    assert.equal(await api.test(), '4.34.1');
    assert.equal((await api.request('qr')).qr, 'qr-image');
    assert.deepEqual(await api.request('check'), { code: 803, loggedIn: true, nickname: '阿迟' });
    const lists = await api.request('lists');
    assert.equal(lists.items[0].title, '春日');
    assert.equal((await api.request('tracks', { id: lists.items[0].id })).items[0].id, '23');
    assert.equal((await api.request('url', { id: 23 })).url, 'https://m8.music.126.net/a.mp3');
    assert.equal(JSON.stringify(api), '{}');
    for (const { u, init } of calls) {
        assert.equal(u.origin, defaultLocal);
        assert.deepEqual([...u.searchParams.keys()], ['timestamp']);
        assert.equal(init.credentials, 'omit');
        assert.equal(init.headers, undefined);
        assert.equal(init.redirect, 'error');
        assert.equal(init.referrerPolicy, 'no-referrer');
        assert.equal(init.body.get('noCookie'), 'true');
        assert.equal(
            init.body.get('cookie'),
            /^\/(user|playlist|song)\//.test(u.pathname) ? 'stub-private' : null,
        );
    }
    assert.equal((await api.request('logout')).loggedIn, false);
    await assert.rejects(api.request('lists'), { login: true });
    assert.equal((await api.request('check')).code, 800);
});
test('取消扫码、扫码等待、二维码过期都不会建立会话', async (t) => {
    const { api, responses, calls } = mockLocal(t);
    await api.request('qr');
    for (const code of [801, 802, 800]) {
        responses['/login/qr/check'].code = code;
        assert.deepEqual(await api.request('check'), { code });
    }
    await api.request('qr');
    responses['/login/qr/check'].code = 803;
    await assert.rejects(api.request('check', {}, () => false));
    assert.equal((await api.request('status')).loggedIn, false);
    assert.equal(
        calls.some((c) => c.u.pathname === '/user/account'),
        false,
    );
});
test('登录失效会清除播放器昵称并允许重新扫码', async (t) => {
    const { api, responses } = mockLocal(t);
    const music = Object.assign(Object.create(Music.prototype), { api, source: 'local', sheetId: 1 });
    await music.request('qr');
    music.nick = (await music.request('check')).nickname;
    responses['/user/playlist'] = { code: 301 };
    await assert.rejects(music.request('lists'), { login: true });
    assert.equal(music.nick, '');
    assert.equal((await api.request('status')).loggedIn, false);
    assert.equal((await music.request('qr')).qr, 'qr-image');
});

test('网易云拒绝播放时识别 HTTP 400 中的 -460，保留登录且不自动重试', async (t) => {
    const { api } = mockLocal(t);
    const music = Object.assign(Object.create(Music.prototype), { api, source: 'local', sheetId: 1 });
    await music.request('qr');
    music.nick = (await music.request('check')).nickname;
    let count = 0;
    globalThis.fetch.mock.mockImplementation(async () => {
        count++;
        return json({ code: -460, message: 'private sample', cookie: 'test-private' }, 400);
    });
    await assert.rejects(music.request('url', { id: '3410047065' }), (e) => {
        assert.equal(e.musicCode, -460);
        assert.match(e.message, /网络环境.*-460/);
        assert.doesNotMatch(e.message + JSON.stringify(e), /private|stub-session/);
        return true;
    });
    assert.equal((await music.request('status')).loggedIn, true);
    assert.equal(music.nick, '阿迟');
    assert.equal(count, 1);
});
test('内置和酒馆组件均识别播放限制，曲目不可用和接口失败分别处理', async (t) => {
    const api = new LocalMusic(defaultLocal);
    const music = Object.assign(Object.create(Music.prototype), { p: { ctx: () => ({}) }, source: 'server' });
    const responses = [
        json({ data: [{ id: 23, code: -460, url: null }] }),
        json({ code: '-460' }, 400),
        json({ data: [{ id: 23, code: 404, url: null }] }),
        json({ code: 502, msg: 'private data' }, 502),
    ];
    t.mock.method(globalThis, 'fetch', async () => responses.shift());
    await assert.rejects(publicMusic({}, 'url', { id: 23 }), { musicCode: -460 });
    await assert.rejects(music.request('url', { id: 23 }), { musicCode: -460 });
    assert.equal((await api.request('url', { id: 23 })).url, '');
    await assert.rejects(api.request('url', { id: 23 }), /获取播放地址失败（502）/);
});
test('官方歌曲页只带原曲编号，Termux 命令跟随用户输入的有效端口', () => {
    assert.equal(songPage('3410047065'), 'https://music.163.com/m/song?id=3410047065');
    assert.equal(songPage('23&userid=7'), '');
    assert.equal(songPage(undefined), '');
    const origin = 'http://127.0.0.1:8000';
    assert.match(
        termuxCommand('http://127.0.0.1:3300', origin),
        /HOST=127\.0\.0\.1 PORT=3300 CORS_ALLOW_ORIGIN=http:\/\/127\.0\.0\.1:8000 /,
    );
    assert.equal(termuxCommand('http://127.0.0.1:3000;other', origin), '');
    assert.equal(termuxCommand('http://other.example:3000', origin), '');
    assert.doesNotMatch(termuxCommand(defaultLocal, origin + ';other'), /other/);
});
