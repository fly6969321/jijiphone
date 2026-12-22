import test from 'node:test';
import assert from 'node:assert/strict';
import { Phone } from '../phone.js';
import { parseReply } from '../engine.js';
import { Player } from '../player.js';
import { AppUI } from '../world-view.js';
import { chartTitles, sceneKey } from '../social.js';
import { voiceRequest } from '../music-server/voice-http.js';
import { decodeVoice, saveVoice, voiceOptions, pinVoice, voiceProvider } from '../voice.js';
import { saveApi } from '../api.js';

function make() {
    const requests = [];
    const ctx = {
        name1: '迟迟',
        name2: '阿晏',
        chatMetadata: {},
        chatId: 'night',
        extensionSettings: {},
        characterId: 0,
        characters: [{ name: '阿晏', description: '在岚港开一家小画廊。' }],
        chat: [{ name: '阿晏', mes: '晚上的展览刚好结束。', send_date: 'today' }],
        generateRaw: async (req) => {
            requests.push(req);
            return '[]';
        },
    };
    const p = new Phone(() => ctx);
    return { p, ctx, requests, w: p.world };
}
test('本地歌曲在播放中加入，专门请求角色反应和正常发送都带上当前歌名，保留未发草稿', async () => {
    const { p, ctx } = make();
    const audio = {
        pause() {},
        removeAttribute() {},
        load() {},
        play() {
            this.paused = false;
        },
    };
    const player = new Player(
        p,
        () => assert.fail(),
        () => {},
        () => {},
        audio,
    );
    await player.replace([{ title: '听海', local: 'blob:local-secret' }], 0);
    audio.onplaying();
    assert.equal(p.db.turns.length, 0);
    assert.equal(player.join(p.main), true);
    const calls = [];
    ctx.generateQuietPrompt = async ({ quietPrompt }) => {
        calls.push(quietPrompt);
        return JSON.stringify({ messages: [{ type: 'voice', text: '我也喜欢这首。' }] });
    };
    p.stage(p.main, '等一下发');
    await p.send(p.main, player.lastHeard);
    assert.equal(p.history(p.main).length, 1);
    assert.equal(p.history(p.main)[0].format, 'voice');
    assert.match(calls[0], /正在使用一起听.*听海/);
    assert.doesNotMatch(calls[0], /等一下发|blob:/);
    assert.deepEqual(p.draft(p.main).queue, ['等一下发']);
    await p.send(p.main);
    assert.match(calls[1], /正在使用一起听.*听海/);
    player.leave();
    assert.equal(p.listening(p.main), '');
    assert.doesNotMatch(JSON.stringify(p.db), /blob:/);
});
test('独立档案收到共听实时状态，不发送给无关联系人', async () => {
    const { p, ctx } = make();
    const calls = [];
    ctx.extensionSettings.connectionManager = {
        profiles: [{ id: 'abc', mode: 'cc', api: 'custom', model: 'model' }],
    };
    ctx.ConnectionManagerRequestService = {
        sendRequest: async (_, msg) => {
            calls.push(JSON.stringify(msg));
            return { content: '{"messages":["好。"]}' };
        },
    };
    saveApi(p, { mode: 'profile', profile: 'abc' });
    const player = new Player(
        p,
        () => {},
        () => {},
        () => {},
        {},
    );
    player.queue = [{ title: '月光曲' }];
    player.index = 0;
    player.playing = true;
    player.join(p.main);
    for (const who of [p.main, '小北']) {
        p.stage(who, '听到了吗');
        await p.send(who);
    }
    assert.match(calls[0], /正在使用一起听.*月光曲/);
    assert.doesNotMatch(calls[1], /月光曲/);
});
test('热搜榜去重并补足五十条，话题读取角色世界和热评，互动可回看且绑定分支', async () => {
    const { p, ctx, w } = make();
    const raw = Array.from({ length: 50 }, (_, i) => '岚港画展第' + (i + 1) + '场').join('\n');
    const rank = chartTitles('热搜榜单\n1. 岚港夜市\n#岚港夜市#\n<script>alert(1)</script>');
    assert.equal(new Set(rank.titles).size, 50);
    assert.equal(rank.titles[0], '岚港夜市');
    assert.equal(rank.generated, 1);
    ctx.generateRaw = async ({ prompt, systemPrompt }) => {
        assert.match(systemPrompt, /岚港开一家小画廊/);
        if (prompt.includes('恰好50')) return raw;
        assert.match(prompt, /岚港画展第1场/);
        return JSON.stringify(
            Array.from({ length: 7 }, (_, i) => ({
                from: '访客' + i,
                text: '好多人，排了半小时。' + i,
                likes: 111 - i,
                comments: [
                    { from: '迟迟', text: '不能代替玩家' },
                    { from: '路过', text: '现在还开门吗？' },
                    { from: '楼主', replyTo: '路过', text: '还有半小时。' },
                ],
            })),
        );
    };
    await w.generate('weibo', '', '', { ranking: true });
    const chart = w.chart();
    assert.equal(chart.generated, 50);
    assert.equal(chart.titles.length, 50);
    const ui = new AppUI({ p, route: 'weibo' });
    ui.tab = 'hot';
    assert.equal(ui.render().match(/data-act="w-topic"/g).length, 50);
    ui.topic = chart.titles[0];
    await w.generate('weibo', '', '', { topic: ui.topic });
    const posts = w.discussion(ui.topic);
    assert.equal(posts.length, 6);
    const [post] = posts;
    assert.equal(post.likes, 111);
    assert.equal(w.state(post).comments.length, 2);
    assert.doesNotMatch(ui.render(), /不能代替玩家/);
    const tmp = structuredClone(ctx.chat);
    p.intercept(tmp, 5000, 'normal');
    assert.doesNotMatch(tmp[0].mes, /现在还开门吗|排了半小时/);
    w.likeComment(post, w.state(post).comments[0].id);
    w.act('weibo', post.id, 'like');
    w.act('weibo', post.id, 'comment', '马上来。');
    assert.equal(w.state(post).comments[0].liked, true);
    const before = ctx.chat[0].mes;
    ctx.chat[0].mes = '不同剧情';
    p.sync();
    assert.equal(w.discussion(ui.topic).length, 0);
    assert.equal(w.chart().id, undefined);
    ctx.chat[0].mes = before;
    p.sync();
    assert.equal(w.state(post).liked, true);
    assert.equal(w.state(post).comments.length, 3);
});
test('日常照片按内容匹配，缺图或自拍不会乱配图，绘图描述不会公开', () => {
    const e = { app: 'xhs', id: 'photo', background: true };
    assert.match(sceneKey({ ...e, note: '咖啡馆' }), /^(coffee|cafe)$/);
    assert.equal(sceneKey({ ...e, note: '咖啡馆的自拍' }), '');
    assert.equal(sceneKey({ ...e, note: '任意文字' }), '');
    assert.match(sceneKey({ ...e, note: '山顶的云海', text: '还没喝咖啡就出门了' }), /^hills$/);
    assert.equal(sceneKey({ ...e, note: '船票特写', text: '早上去了咖啡馆' }), '');
    assert.equal(sceneKey({ ...e, note: '海边', media: '/user/files/demo.jpg' }), '');
});
test('豆包新旧鉴权、音频分片和小米 MiMo 合成参数与错误处理', async () => {
    const args = { key: 'test', voice: 'voice-id', provider: 'doubao', text: '晚安。' };
    const a = voiceRequest(args, 'uuid');
    assert.equal(a.headers['X-Api-Key'], 'test');
    assert.equal(a.body.req_params.text, '晚安。');
    assert.equal(voiceRequest({ ...args, appId: '123' }, 'uuid').headers['X-Api-Access-Key'], 'test');
    const b = voiceRequest({ ...args, provider: 'mimo', style: '轻声' }, 'uuid');
    assert.equal(b.headers['api-key'], 'test');
    assert.deepEqual(b.body.messages.at(-1), { role: 'assistant', content: '晚安。' });
    assert.equal(b.body.audio.format, 'mp3');
    assert.throws(() => voiceRequest({ ...args, provider: 'other' }));
    assert.equal(
        await decodeVoice('doubao', '{"code":0,"data":"YQ=="}{"code":0,"data":"Yg=="}\n{"code":20000000}').text(),
        'ab',
    );
    assert.equal(await decodeVoice('mimo', '{"choices":[{"message":{"audio":{"data":"YWI="}}}]}').text(), 'ab');
    assert.throws(() => decodeVoice('doubao', '{"code":0,"data":"YQ=="}{"code":403}'));
    assert.throws(() => decodeVoice('mimo', '{"error":"input"}'));
});
test('不同角色分别选音色，语音密钥不进入酒馆设置或聊天存档', (t) => {
    const vault = new Map();
    const storage = {
        setItem: (k, v) => vault.set(k, v),
        getItem: (k) => vault.get(k),
        removeItem: (k) => vault.delete(k),
    };
    const old = Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage');
    Object.defineProperty(globalThis, 'sessionStorage', { configurable: true, value: storage });
    t.after(() => {
        if (old) Object.defineProperty(globalThis, 'sessionStorage', old);
        else delete globalThis.sessionStorage;
    });
    const { p, ctx } = make();
    saveVoice(p, 'mimo', { key: 'private-demo', voice: '白桦' }, '');
    saveVoice(p, 'mimo', { voice: '苏打' }, p.main);
    assert.equal(voiceOptions(p, p.main).voice, '苏打');
    assert.equal(voiceOptions(p, '别人').voice, '白桦');
    assert.equal(voiceOptions(p, p.main).key, 'private-demo');
    const global = structuredClone(p.prefs.speech);
    pinVoice(p, p.main, 'mimo', { voice: 'Mia', style: '轻声', key: 'never-store' });
    assert.deepEqual(p.prefs.speech, global);
    assert.equal(voiceOptions(p, p.main).voice, 'Mia');
    assert.equal(voiceOptions(p, p.main).style, '轻声');
    assert.equal(voiceOptions(p, '别人').voice, '白桦');
    saveVoice(p, 'doubao', { key: 'other-demo', voice: 'default-doubao', resource: 'seed-tts-2.0' }, '');
    p.attach();
    assert.equal(voiceProvider(p, p.main), 'mimo');
    assert.equal(voiceOptions(p, p.main).key, 'private-demo');
    assert.equal(voiceProvider(p, '别人'), 'doubao');
    pinVoice(p, p.main, 'doubao', { voice: 'special', resource: 'seed-tts-1.0' });
    assert.equal(voiceOptions(p, p.main).resource, 'seed-tts-1.0');
    assert.equal(voiceOptions(p, '别人').resource, 'seed-tts-2.0');
    pinVoice(p, p.main, 'local', { voice: 'device' });
    assert.equal(voiceOptions(p, p.main), undefined);
    pinVoice(p, p.main, '', {});
    assert.equal(voiceOptions(p, p.main).voice, 'default-doubao');
    assert.equal(p.profile(p.main).speakers.mimo, '苏打');
    assert.doesNotMatch(JSON.stringify([ctx.extensionSettings, ctx.chatMetadata]), /other-demo|never-store/);
    assert.doesNotMatch(JSON.stringify([ctx.extensionSettings, ctx.chatMetadata]), /private-demo/);
    assert.equal(parseReply('{"messages":[{"type":"voice","text":"听见了吗"}]}').messages[0], '[语音] 听见了吗');
    ctx.chat[0].mes = '<!--JJPHONE {"type":"voice","from":"阿晏","text":"你听"}-->';
    p.sync();
    assert.equal(p.history('阿晏')[0].format, 'voice');
});

test('微博加载时进入热搜，收起再打开只补一次请求，关掉自动加载不发请求', () => {
    const { p, w } = make();
    const ui = new AppUI({ p, route: 'weibo' });
    const jobs = [];
    w.generate = (app, query, postId, options) => {
        p.pending = { app, postId, ...options };
        jobs.push(p.pending);
    };
    ui.ensure();
    ui.tab = 'hot';
    ui.ensure();
    assert.equal(ui.waitForFeed, true);
    ui.resume();
    assert.equal(jobs.length, 1);
    p.pending = null;
    ui.resume();
    ui.resume();
    assert.equal(jobs.length, 2);
    assert.equal(jobs[1].ranking, true);
    assert.equal(ui.waitForFeed, false);
    p.pending = null;
    p.prefs.autoSocial = false;
    ui.enter();
    ui.ensure();
    ui.tab = 'hot';
    ui.ensure();
    assert.equal(jobs.length, 2);
});

test('小米试听清理手机粘贴格式，转发沿用同一密钥，格式和鉴权错误不泄露密钥', async (t) => {
    const { synthesize } = await import('../voice.js');
    const form = { provider: 'mimo', voice: '白桦', key: ' API-Key： “sk-\u200bpri vate\u00AD－demo” ' };
    const key = 'sk-private-demo';
    const args = { ...form, text: '早呀' };
    assert.equal(voiceRequest(args).headers['api-key'], key);
    assert.equal(voiceRequest({ ...args, key: 'Authorization: Bearer ' + key }).headers['api-key'], key);
    assert.throws(() => voiceRequest({ ...args, key: '\u200B' }), /请填写小米 MiMo API Key/);
    assert.throws(() => voiceRequest({ ...args, key: key + '\r\nX: key' }), /单行/);
    assert.throws(
        () => voiceRequest({ ...args, key: key + '。' }),
        (e) => e.message.includes('异常字符') && !e.message.includes(key),
    );
    const calls = [];
    t.mock.method(globalThis, 'fetch', async (url, options) => {
        calls.push({ url, headers: options.headers, body: JSON.parse(options.body) });
        if (calls.length === 3) return new Response(key, { status: 401 });
        return Response.json({ choices: [{ message: { audio: { data: 'YWI=' } } }] });
    });
    const c = { getRequestHeaders: () => ({ 'X-CSRF-Token': 'local' }) };
    for (const relay of [false, true])
        assert.equal(await (await synthesize(c, { ...form, relay }, args.text)).text(), 'ab');
    assert.equal(calls[0].url, 'https://api.xiaomimimo.com/v1/chat/completions');
    assert.equal(calls[0].headers['api-key'], key);
    assert.equal(calls[0].body.audio.voice, '白桦');
    assert.equal(calls[0].body.key, undefined);
    assert.equal(calls[1].url, '/api/plugins/jiji-music/speech');
    assert.equal(calls[1].body.key, key);
    assert.equal(calls[1].headers['api-key'], undefined);
    await assert.rejects(
        synthesize(c, form, args.text),
        (e) => e.message.includes('401') && !e.message.includes(key),
    );
});

test('小红书发现、附近、关注、我的与微博超话都指向本聊天的帖子，浏览不另发请求', () => {
    const { p, w, ctx, requests } = make();
    ctx.chat[0].mes =
        '<!--JJPHONE ' +
        JSON.stringify([
            { type: 'xhs', from: '糖豆', title: '街角的咖啡店', text: '很好喝！ #探店', likes: 22 },
            { type: 'xhs', from: '小麦', title: '听歌', text: '收藏一首歌' },
            { type: 'weibo', from: '路人', text: '#明天# 好天气 <b>晴</b>' },
        ]) +
        '-->';
    p.sync();
    const ui = new AppUI({ p, route: 'xhs' });
    const note = w.catalog('xhs').find((e) => e.from === '糖豆');
    assert.equal(ui.render().match(/class="note-column"/g).length, 2);
    ui.tab = 'near';
    assert.match(ui.render(), /街角的咖啡店/);
    assert.doesNotMatch(ui.render(), /小麦/);
    w.act('xhs', note.id, 'follow');
    w.act('xhs', note.id, 'like');
    w.act('xhs', note.id, 'save');
    for (const key of ['follow', 'liked', 'saved']) {
        ui.tab = key;
        assert.match(ui.render(), /糖豆/);
        assert.doesNotMatch(ui.render(), /小麦/);
    }
    ui.id = note.id;
    assert.match(ui.render(), /note-actions/);
    assert.match(ui.render(), /说点什么/);
    ui.v.route = 'weibo';
    ui.enter();
    assert.match(ui.render(), /social-tag">#明天#/);
    assert.doesNotMatch(ui.render(), /<b>晴<\/b>/);
    ui.tab = 'topics';
    assert.equal(ui.render().match(/data-act="w-topic"/g).length, 50);
    assert.equal(requests.length, 0);
});

test('微博热搜分类保留原有话题，话题里的图片、实时、搜索、关注只筛选当前分支', () => {
    const { p, ctx, w, requests } = make();
    const topic = '岚港公开赛夺冠';
    const post = {
        type: 'weibo',
        from: '岚港晚报',
        text: '#' + topic + '# 赛后花絮',
        likes: 73,
        comments: [{ from: '路人', text: '哪里有回放' }],
    };
    ctx.chat[0].mes =
        '<!--JJPHONE ' +
        JSON.stringify([
            { type: 'trend', title: topic },
            post,
            { ...post, likes: 10, from: '小姜', text: topic + ' 现场视频', comments: [] },
        ]) +
        '-->';
    p.sync();
    const ui = new AppUI({ p, route: 'weibo' });
    ui.tab = 'hot';
    ui.category = '体育';
    assert.match(ui.render(), /岚港公开赛夺冠/);
    assert.doesNotMatch(ui.render(), /天台拍到的晚霞/);
    ui.topic = topic;
    assert.match(ui.render(), /主持人 · 岚港晚报/);
    assert.match(ui.render(), /热搜 TOP 1/);
    ui.topicTab = '智搜';
    ui.topicQuery = '哪里有回放';
    assert.equal(ui.render().match(/class="w-card"/g).length, 1);
    ui.topicTab = '图片';
    assert.match(ui.render(), /暂无带图微博/);
    ui.topicTab = '视频';
    assert.equal(ui.render().match(/class="w-card"/g).length, 1);
    ui.topicTab = '实时';
    assert.equal(ui.render().match(/class="w-card"/g).length, 2);
    ui.topicTab = '关注';
    assert.match(ui.render(), /关注的博主还没有参与/);
    w.act('weibo', w.discussion(topic)[0].id, 'follow');
    assert.equal(ui.render().match(/class="w-card"/g).length, 1);
    assert.equal(requests.length, 0);
});

test('独立微信与应用的上下文范围不同，档案私聊不读取其他联系人的私信、未确认草稿或未关联的书', async () => {
    const { p, ctx, w, requests } = make();
    const { conversationContext } = await import('../context.js');
    ctx.getCharacterCardFields = () => ({
        persona: '定制用户人设',
        description: '定制角色描述',
        scenario: '定制场景',
        personality: '定制性格',
    });
    ctx.worldInfo = { entry: '未触发世界书' };
    ctx.chat = Array.from({ length: 14 }, (_, i) => ({
        name: p.main,
        mes: '剧情片段-' + (100 + i),
        send_date: String(i),
    }));
    ctx.chat.at(-1).mes +=
        '<!--JJPHONE ' +
        JSON.stringify([
            { type: 'msg', from: p.main, text: '当前私聊内容' },
            { type: 'msg', from: '小北', text: '其他人的私信' },
        ]) +
        '-->';
    p.sync();
    p.draft(p.main).text = '输入框草稿';
    const privateChat = conversationContext(p, p.main);
    for (const word of [
        '定制用户人设',
        '定制角色描述',
        '定制场景',
        '定制性格',
        '剧情片段-102',
        '剧情片段-113',
        '当前私聊内容',
    ])
        assert.ok(privateChat.includes(word), word);
    assert.doesNotMatch(privateChat, /剧情片段-101|未触发世界书|输入框草稿|其他人的私信/);
    await w.generate('weibo', '', '', { ranking: true });
    const world = requests[0].systemPrompt;
    assert.match(world, /定制场景/);
    assert.match(world, /剧情片段-110/);
    assert.doesNotMatch(
        world,
        /剧情片段-109|定制用户人设|定制性格|其他人的私信|当前私聊内容|未触发世界书|输入框草稿/,
    );
});

test('纯文字笔记按内容选不同纸张，列表、详情和重新加载保持一致，上传照片优先', async () => {
    const { p, w } = make();
    const { noteCover } = await import('../social-view.js');
    const styles = new Set();
    for (let i = 0; i < 60; i++) {
        const e = { title: '岚港海边的第' + i + '个周末', text: '晚霞' };
        const style = noteCover(e).match(/paper-\d+/)[0];
        assert.equal(noteCover({ ...e }, true).match(/paper-\d+/)[0], style);
        styles.add(style);
    }
    assert.equal(styles.size, 10);
    assert.doesNotMatch(noteCover({ title: '<img src=x>怎么拍？' }, true), /<img/);
    const ui = new AppUI({ p, route: 'xhs' });
    assert.ok(w.publish('xhs', '有照片', '这张真好看', '/user/files/jjphone-9.jpg'));
    ui.id = w.catalog('xhs')[0].id;
    const html = ui.render();
    assert.ok(html.includes('jjphone-9.jpg'));
    assert.ok(!html.includes('note-letter'));
});
test('小红书评论按楼层展开、切换排序，图片和音频只在酒馆内展示，不在模型提示里出现路径', async () => {
    const { p, w, ctx, requests } = make();
    const { socialRound } = await import('../world.js');
    const data = {
        type: 'xhs',
        from: 'momo',
        title: '有谁知道这座桥',
        text: '想去散步！ #晚霞 #岚港',
        comments: [
            { from: '夏天', text: '落日桥', likes: 1 },
            { from: '小北', text: '那边在维修', likes: 20 },
            { from: '阿晚', text: '还有另一座桥', replyTo: '夏天' },
            { from: '小雪', text: '另一座在哪', replyTo: '阿晚' },
        ],
    };
    ctx.chat[0].mes = '<!--JJPHONE ' + JSON.stringify(data) + '-->';
    p.sync();
    const post = w.catalog('xhs')[0];
    const ui = new AppUI({ p, route: 'xhs' });
    ui.id = post.id;
    const html = ui.render();
    assert.ok(html.includes('展开 1 条回复') && !html.includes('另一座在哪'));
    assert.ok(html.includes('>#晚霞</span>') && html.includes('>#岚港</span>'));
    const first = w.state(post).comments[0];
    ui.expanded.add(first.id);
    assert.ok(ui.render().includes('另一座在哪'));
    ui.noteSort = '最热';
    const ordered = ui.render();
    assert.ok(ordered.indexOf('那边在维修') < ordered.indexOf('落日桥'));
    assert.equal(w.state(post).comments[0].id, first.id);
    assert.equal(w.act('xhs', post.id, 'comment', '[图片]', '', 'https://bad.invalid/test.jpg'), false);
    assert.ok(w.act('xhs', post.id, 'comment', '[图片] 桥边的灯', '', '/user/files/jjphone-71.jpg'));
    assert.ok(w.act('xhs', post.id, 'comment', '[语音]', '', '/user/files/jjphone-72.mp3'));
    const media = ui.render();
    assert.ok(media.includes('jjphone-71.jpg') && media.includes('jjphone-72.mp3'));
    const social = socialRound(p.timeline, p.me);
    assert.ok(social.text.includes('桥边的灯') && social.text.includes('[语音]'));
    assert.doesNotMatch(social.text, /jjphone-|user\/files|bad\.invalid/);
    assert.equal(requests.length, 0);
});
test('设置页移除补齐开关、定时来信和批次说明，只读应用不自动生成并保留通知和画室设置', async () => {
    const { p } = make();
    p.setup({ autoReact: true, autoListen: true });
    const { view } = await import('../views.js');
    const page = view({ p, route: 'settings' });
    assert.ok(!/autoReact|autoListen|每批 6 条|主动发微信|autoFill|自动补齐/.test(page));
    assert.doesNotMatch(page, /新照片自动|内置场景图|备用本地图|免费图库按内容|动态配图自动/);
    assert.doesNotMatch(page, /autoSocial|socialPhotoSource/);
    for (const label of ['微信配图', '画室生图站', '免费图库', '新消息横幅'])
        assert.ok(page.includes(label));
});
