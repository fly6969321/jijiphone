import test from 'node:test';
import assert from 'node:assert/strict';
import { Phone } from '../phone.js';
import { view } from '../views.js';
import { AppUI } from '../world-view.js';
import { conversationContext } from '../context.js';
import { saveApi } from '../api.js';
import { Player } from '../player.js';

function fixture() {
    const prompts = [],
        tips = [];
    const ctx = {
        chatMetadata: {},
        extensionSettings: {},
        chatId: 'a',
        name1: '阿迟',
        name2: '沈砚',
        chat: [{ mes: '天快黑了。', name: '沈砚', send_date: 'today' }],
    };
    const p = new Phone(
        () => ctx,
        (key, val) => {
            if (key === 'tip') tips.push(val);
        },
    );
    const send = async (question, answer) => {
        ctx.generateQuietPrompt = async ({ quietPrompt }) => {
            prompts.push(quietPrompt);
            return JSON.stringify(answer);
        };
        assert.ok(p.stage(p.main, question));
        await p.send(p.main);
        assert.deepEqual(tips, []);
    };
    return { p, ctx, prompts, send, posts: () => Array.from(p.timeline.moments.values()) };
}
function studio(t, p) {
    p.prefs.autoDraw = true;
    const draw = t.mock.fn(async () => ({ image: '/user/files/jjphone-selfie.png' }));
    globalThis.jijiDrawgen = { draw };
    t.after(() => delete globalThis.jijiDrawgen);
    return draw;
}
test('先发自拍再确认发圈，照片与重画共用，重载旧聊天可以补回，切换剧情不串图', async (t) => {
    const { p, ctx, send, prompts, posts } = fixture();
    const draw = studio(t, p);
    await send('拍张自拍给我', { messages: ['[图片] 门外的自拍'] });
    await p.studio.chain;
    const photo = p.history(p.main).at(-1);
    await send('把刚才这张自拍发朋友圈', { messages: ['发好了，去看看！'] });
    await p.studio.chain;
    assert.match(prompts[1], /"moment"/);
    assert.equal(posts().length, 1);
    const post = posts()[0];
    assert.equal(post.photoId, photo.id);
    assert.equal(post.media, '/user/files/jjphone-selfie.png');
    assert.equal(draw.mock.callCount(), 1);
    assert.match(conversationContext(p, p.main), /发朋友圈/);
    assert.doesNotMatch(conversationContext(p, '小鱼'), /发朋友圈/);
    for (const route of ['moments', 'profileMoments']) {
        const html = view({ p, route, momentName: p.main });
        assert.match(html, /jjphone-selfie.png/);
        assert.doesNotMatch(html, /门外的自拍/);
    }
    const turn = p.db.turns.at(-1);
    turn.items = turn.items.filter((e) => e.kind !== 'moment');
    p.refresh();
    p.sync();
    assert.deepEqual(
        posts().map((e) => e.id),
        [post.id],
    );
    assert.equal(posts()[0].media, photo.media);
    assert.equal(draw.mock.callCount(), 1);
    await p.studio.draw(post.id);
    assert.equal(draw.mock.callCount(), 2);
    ctx.chat[0].mes = '另一条支线';
    p.sync();
    assert.equal(posts().length, 0);
});
test('同一次微信发送结构化图片和朋友圈，等待中的画室任务只有一次', async (t) => {
    const { p, posts, send } = fixture();
    const draw = studio(t, p);
    await send('自拍也发个朋友圈吧', {
        messages: [{ type: 'photo', description: '门廊的自拍' }],
        moment: { text: '第一次晒自拍', image: 'last' },
    });
    await p.studio.chain;
    assert.equal(draw.mock.callCount(), 1);
    assert.equal(posts().length, 1);
    assert.equal(posts()[0].text, '第一次晒自拍');
    assert.equal(posts()[0].media, '/user/files/jjphone-selfie.png');
    assert.equal(posts()[0].photoId, p.history(p.main).at(-1).id);
    p.refresh();
    assert.equal(posts().length, 1);
});
test('单发朋友圈、引用早先的自拍和正文多角色发图，图片只从发布者的记录中取', async () => {
    const { p, ctx, posts, send } = fixture();
    await send('拍一张', { messages: ['[图片] 第一张', '[图片] 第二张'] });
    p.draft(p.main).quote = p.history(p.main)[1].id;
    await send('发个朋友圈', { moment: { text: '今天的记忆' } });
    assert.equal(posts()[0].note, '第一张');
    await send('再发条文字的', { apps: [{ type: 'moment', text: '好天气' }] });
    assert.equal(posts()[1].note, undefined);
    const events = [
        { type: 'moment', from: '小鱼', image: 'last' },
        { type: 'moment', from: p.main, image: 'last' },
        { type: 'moment', from: '小鱼', image: '小鱼的照片' },
    ];
    ctx.chat.push({
        name: p.main,
        mes: '新的动态<!--JJPHONE ' + JSON.stringify(events) + '-->',
        send_date: 'later',
    });
    p.sync(1, true);
    assert.deepEqual(
        posts()
            .slice(2)
            .map((e) => e.note),
        ['第二张', '小鱼的照片'],
    );
});
test('拒绝、将来时、玩家自己发布和过早的旧照片不会被当作角色新动态', async () => {
    const { posts, send } = fixture();
    await send('自拍呢', { messages: ['[图片] 自拍'] });
    await send('把自拍发个朋友圈', { messages: ['我没发，不太好意思。'] });
    await send('把自拍发个朋友圈', { messages: ['等会儿发好了。'] });
    await send('别发朋友圈', { messages: ['发了。'] });
    await send('我发朋友圈了', { messages: ['我也发了'] });
    await send('发个纯文字朋友圈', { messages: ['发了。'] });
    await send('发个朋友圈吧', { messages: ['发好啦。'] });
    assert.equal(posts().length, 0);
});
test('小红书默认不套库存图，打开后同一张图只会出现一次，详情图保持一致', () => {
    const { p, ctx } = fixture();
    const items = ['今天的饺子', '早茶的虾饺'].map((title, i) => ({
        type: 'xhs',
        from: '网友' + i,
        title,
        text: '吃完去散步',
    }));
    ctx.chat[0].mes += '<!--JJPHONE ' + JSON.stringify(items) + '-->';
    p.sync();
    const v = new AppUI({ p, route: 'xhs' });
    assert.doesNotMatch(v.render(), /dumpling/);
    p.prefs.stockPhotos = true;
    assert.equal(v.render().match(/dumpling/g)?.length, 1);
    v.id = p.world.catalog('xhs').find((e) => v.stock(e))?.id;
    assert.ok(v.id);
    assert.match(v.render(), /dumpling/);
    p.prefs.stockPhotos = false;
    assert.doesNotMatch(v.render(), /dumpling/);
});
test('热搜输出跟随酒馆或档案，独立的微信上限不传给动态，用户可以自填和清空', async () => {
    const { p, ctx } = fixture();
    const requests = [];
    ctx.generateRaw = async (a) => {
        requests.push(a);
        return '星河设计周今天开幕';
    };
    const ranking = () => p.world.generate('weibo', '', '', { ranking: true });
    await ranking();
    assert.ok(!('responseLength' in requests[0]));
    saveApi(p, { mode: 'main', socialTokens: '17643' });
    await ranking();
    assert.equal(requests[1].responseLength, 17643);
    const api = { mode: 'profile', profile: 'x', tokens: 600 };
    ctx.extensionSettings.connectionManager = {
        profiles: [{ id: 'x', api: 'custom', model: 'mini', mode: 'cc' }],
    };
    ctx.ConnectionManagerRequestService = {
        sendRequest: async (...args) => {
            requests.push(args);
            return { content: '海边新栈道开放' };
        },
    };
    for (const [i, n] of ['', 19000, ''].entries()) {
        saveApi(p, { ...api, socialTokens: n });
        await ranking();
        assert.equal(requests[2 + i][2], n || undefined);
    }
});
function playing(t) {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const { ctx, p, prompts } = fixture();
    ctx.generateQuietPrompt = async ({ quietPrompt }) => {
        prompts.push(quietPrompt);
        return '{"messages":["这首好听"]}';
    };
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
    const player = new Player(
        p,
        () => {},
        () => {},
        () => {},
        audio,
    );
    const tick = async (ms = 4000) => {
        t.mock.timers.tick(ms);
        await new Promise((r) => setImmediate(r));
    };
    const start = () =>
        player.replace(
            [
                { title: '夜曲', local: 'blob:secret' },
                { title: '微光', local: 'blob:second' },
            ],
            0,
        );
    return { p, player, audio, start, tick, prompts, ctx };
}
test('旧版开关开启时共听不请求模型，点播回复保留草稿，暂停恢复和单曲循环不额外调用', async (t) => {
    const { p, player, audio, start, tick, prompts } = playing(t);
    p.prefs.autoListen = true;
    p.stage(p.main, '还没有发的内容');
    player.join(p.main);
    await start();
    await tick();
    assert.equal(prompts.length, 0);
    audio.onplaying();
    await tick(60000);
    assert.equal(prompts.length, 0);
    await p.send(p.main, player.lastHeard);
    assert.equal(prompts.length, 1);
    assert.match(prompts[0], /夜曲/);
    assert.doesNotMatch(prompts[0], /blob:|还没有发的内容/);
    assert.deepEqual(p.draft(p.main).queue, ['还没有发的内容']);
    assert.equal(p.history(p.main).at(-1).musicId, player.lastHeard);
    player.toggle();
    await player.toggle();
    audio.onplaying();
    await tick();
    await player.select(0);
    audio.onplaying();
    await tick();
    assert.equal(prompts.length, 1);
});
test('播放中加入共听、跳歌、正文结束和退出都不发微信，下一轮只同步当前歌曲', async (t) => {
    const { p, player, audio, start, tick, prompts } = playing(t);
    await start();
    audio.onplaying();
    player.join(p.main);
    await tick(1500);
    await player.step(1);
    audio.onplaying();
    p.generating = true;
    await tick();
    assert.equal(prompts.length, 0);
    p.generating = false;
    await tick(30000);
    assert.equal(prompts.length, 0);
    assert.match(p.listening(p.main), /微光/);
    p.stage(p.main, '在听什么？');
    await p.send(p.main);
    assert.equal(prompts.length, 1);
    assert.match(prompts[0], /微光/);
    await player.step(1);
    audio.onplaying();
    player.leave();
    await tick();
    player.join(p.main);
    player.toggle();
    await tick();
    p.prefs.autoListen = false;
    await player.toggle();
    audio.onplaying();
    await tick();
    assert.equal(prompts.length, 1);
});
test('共听手动请求只发一次，退出后丢弃迟到的回复', async (t) => {
    const { ctx, p, player, audio, start, tick, prompts } = playing(t);
    await start();
    audio.onplaying();
    player.join(p.main);
    await p.send(p.main, player.lastHeard);
    await tick();
    assert.equal(prompts.length, 1);
    let finish;
    ctx.generateQuietPrompt = () => new Promise((ok) => (finish = ok));
    await player.step(1);
    audio.onplaying();
    await tick();
    const request = p.send(p.main, player.lastHeard);
    await tick();
    assert.equal(typeof finish, 'function');
    player.leave();
    finish('{"messages":["过时的回复"]}');
    await request;
    await tick();
    assert.equal(p.history(p.main).length, 1);
});
