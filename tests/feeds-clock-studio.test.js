import test from 'node:test';
import assert from 'node:assert/strict';
import { Phone } from '../phone.js';
import { AppUI } from '../world-view.js';
import { statusClock, calendarLabel } from '../scene-clock.js';
import { portrait } from '../social.js';
import { remaining } from '../delivery.js';
import { avatar } from '../art.js';
import { readBatch } from '../feed.js';
import { writePage, pageText } from '../prompt-book.js';
import { feedGoal } from '../feed-count.js';
import { storyPrompt, onlinePrompt } from '../online-rules.js';

function world(raw = '天快黑了。') {
    const ctx = {
        chatId: 'A',
        chatMetadata: {},
        name1: '阿宁',
        name2: '江山',
        extensionSettings: {},
        chat: [{ mes: raw, send_date: '2021-01-01 02:12', name: '江山' }],
        characters: [{ name: '江山', avatar: 'r.png', description: '住在星河路，邻居夏夏开花店。' }],
        characterId: 0,
        getThumbnailUrl: (type, file) => 'thumbnail?type=' + type + '&file=' + file,
    };
    const tips = [];
    const p = new Phone(
        () => ctx,
        (k, x) => {
            if (k === 'tip') tips.push(x);
        },
    );
    return { p, w: p.world, ctx, tips };
}
const row = (i) => ({
    from: i === 0 ? 'momo' : '路人' + i,
    title: '今天的见闻' + i,
    text: '星河路有第' + i + '家新店了',
    likes: 324 + i,
    image: '花束',
    minutesAgo: 56,
    comments: [
        { from: '夏夏', text: '左手边那家吗？', likes: 24 },
        { from: '作者', replyTo: '夏夏', text: '是，门口有只小狗。', likes: 12 },
    ],
});
const many = (start, n) => Array.from({ length: n }, (_, i) => row(i + start));

test('状态栏日期、全角时间、跨午夜与重抽恢复，过滤旧约会、画室提示和思考标签', () => {
    const { p, ctx } = world(
        '【时间】2026年12月13日 周日 13：27\n他说明晚 21:00 等你。\n<!--JJPHONE {"type":"msg","from":"江山","text":"在吗","time":"07:09"}-->',
    );
    assert.equal(p.time(), '13:27');
    assert.equal(p.history('江山')[0].time, '07:09');
    assert.equal(calendarLabel(p.date()), '12月13日 星期日');
    ctx.chat.push({
        mes: '<think>时间 23:10</think>\n<time>2026-12-14 00:08</time>\nimage###时间 03:30###\n<!--JJPHONE {"type":"msg","from":"江山","text":"明天08:30起来"}-->',
    });
    p.sync();
    assert.equal(p.time(), '00:08');
    assert.equal(p.history('江山').at(-1).time, '00:08');
    ctx.chat.at(-1).mes = '“你不是约了晚上 19:30 吗？”';
    p.sync();
    assert.equal(p.time(), '13:27');
    ctx.chat.push({ is_user: true, mes: '时间 06:17' });
    p.sync();
    assert.equal(p.time(), '13:27');
    ctx.chat.splice(1);
    p.sync();
    assert.equal(p.date(), '2026-12-13');
    assert.deepEqual(statusClock('时间：28:13'), {});
    assert.deepEqual(statusClock('一点也不困。'), {});
    assert.deepEqual(statusClock('一时间没人开口。'), {});
    assert.equal(statusClock('🕒 下午 3点半').time, '15:30');
    assert.equal(statusClock('时间 12:02 AM').time, '00:02');
    assert.equal(statusClock('【当前时间】 晚上十点半').time, '22:30');
    assert.deepEqual(statusClock('他想起了上次 17:30 发的消息。'), {});
});
test('状态变量按当前 swipe 选择，变量原地更新与渲染后的状态栏可同步，切卡隔离', (t) => {
    const { p, ctx } = world();
    const m = ctx.chat[0];
    m.variables = [
        { stat_data: { 世界: { 当前时间: ['2030.11.02 20:33', '描述'] } } },
        { stat_data: { 世界: { 日期: '2030/11/03', 时间: '上午 7:05' } } },
    ];
    p.sync();
    assert.equal(p.time(), '20:33');
    m.swipe_id = 1;
    p.sync();
    assert.equal(p.time(), '07:05');
    assert.equal(p.date(), '2030-11-03');
    m.variables[1].stat_data.世界.时间 = '下午 2:50';
    p.updateClock();
    assert.equal(p.time(), '14:50');
    delete m.variables;
    globalThis.document = {
        querySelector: (s) =>
            s.includes('mesid="0"')
                ? {
                      querySelector: (sel) =>
                          sel === '.mes_text'
                              ? {
                                    querySelectorAll: () => [
                                        {
                                            getAttribute: () => null,
                                            dataset: {},
                                            closest: () => null,
                                            textContent: '2030年11月4日 16:30',
                                        },
                                    ],
                                }
                              : null,
                  }
                : null,
    };
    t.after(() => delete globalThis.document);
    p.sync();
    assert.equal(p.time(), '16:30');
    assert.equal(p.date(), '2030-11-04');
    ctx.chatId = 'B';
    ctx.chat = [];
    ctx.chatMetadata = {};
    p.attach();
    assert.equal(p.date(), '');
    assert.equal(p.timeline.sceneTime, '');
});
test('一次刷新保留完整笔记，丢弃标题壳、冒名、重复正文和缺评论条目，不追加请求', async () => {
    const { p, ctx, w } = world();
    const prompts = [];
    p.addContact('夏夏');
    ctx.generateRaw = async (a) => {
        prompts.push(a);
        if (prompts.length === 1)
            return JSON.stringify([
                ...many(0, 3),
                { ...row(9), from: '阿宁' },
                row(1),
                { ...row(10), text: '' },
                { ...row(7), comments: [{ from: '阿宁', text: '代发' }] },
            ]);
        return JSON.stringify(many(3, 4));
    };
    const ids = await w.generate('xhs');
    assert.equal(ids.length, 3);
    assert.equal(prompts.length, 1);
    assert.match(prompts[0].prompt, /恰好 [678] 条/);
    assert.match(prompts[0].systemPrompt, /夏夏/);
    assert.ok(prompts.every((q) => !('responseLength' in q)));
    for (const post of w.catalog('xhs')) {
        const comments = w.state(post).comments;
        assert.equal(comments.length, 2);
        assert.ok(post.text && post.title && post.likes > 0);
        assert.equal(comments[1].parent, comments[0].id);
        assert.equal(comments[1].from, post.from);
    }
    const post = w.find('xhs', ids[0]),
        [first] = w.state(post).comments;
    assert.equal(w.act('xhs', post.id, 'comment', '回复 @夏夏 ', first.id), false);
    assert.ok(w.act('xhs', post.id, 'comment', '回复 @夏夏 我也去了。', first.id));
    const reply = w.state(post).comments.at(-1);
    assert.equal(reply.text, '我也去了。');
    assert.equal(reply.parent, first.id);
    const ui = new AppUI({ p, route: 'xhs' });
    ui.ensure();
    assert.equal(prompts.length, 1);
    ui.id = post.id;
    assert.match(ui.render(), /回复 @夏夏/);
    assert.match(ui.render(), /w-op/);
});
test('截断只保留已完成的帖子，再刷新发起新的整批请求，失败保留列表', async () => {
    for (const app of ['xhs', 'weibo']) {
        const { p, w, ctx } = world();
        const part = JSON.stringify(many(0, 3)).slice(0, -1) + ',{"from":"A","text":"a }';
        assert.equal(readBatch(part).length, 3);
        const requests = [];
        ctx.generateRaw = async ({ prompt }) => {
            requests.push(prompt);
            return requests.length === 1 ? part : JSON.stringify(many(3, 7));
        };
        const old = await w.generate(app);
        assert.equal(old.length, 3);
        const newer = await w.generate(app);
        assert.equal(newer.length, 7);
        assert.equal(requests.length, 2);
        assert.match(requests[1], /恰好 [678] 条/);
        const ids = [...newer].reverse().concat([...old].reverse());
        assert.deepEqual(
            w.catalog(app).map((e) => e.id),
            ids,
        );
        await w.generate(app);
        assert.equal(requests.length, 3);
        ctx.generateRaw = async () => {
            throw Error('offline');
        };
        await w.generate(app);
        p.attach();
        assert.deepEqual(
            w.catalog(app).map((e) => e.id),
            ids,
        );
        ctx.chatId = 'other';
        ctx.chatMetadata = {};
        p.attach();
        assert.equal(w.catalog(app).length, 0);
    }
});
test('已有三条旧记录能加载新六条，关闭自动加载不调用，评论点赞和作者回复有记录', async () => {
    const { p, w, ctx } = world();
    let calls = 0;
    ctx.generateRaw = async () => {
        calls++;
        return JSON.stringify(many(3, 6));
    };
    for (let i = 0; i < 3; i++) w.publish('weibo', '标题', '测试' + i);
    const view = new AppUI({ p, route: 'weibo' });
    p.prefs.autoSocial = false;
    view.ensure();
    assert.equal(calls, 0);
    p.prefs.autoSocial = true;
    view.ensure();
    await new Promise((r) => setTimeout(r, 0));
    view.ensure();
    assert.equal(calls, 1);
    assert.equal(w.catalog('weibo').length, 9);
    assert.equal(w.catalog('weibo').filter((x) => x.feed).length, 6);
});
test('momo 有专属头像和变体，头像按昵称稳定，角色自带头像优先', () => {
    const { p } = world();
    assert.match(portrait('momo'), /^data:image\/svg/);
    assert.notEqual(portrait('momo'), portrait('momo（潜水版）'));
    assert.equal(portrait('柠檬水'), portrait('柠檬水'));
    assert.match(avatar('江山', p), /thumbnail\?type=avatar/);
});
test('两路独立选站，改设置不影响已入队的任务，失效不回退到默认站或提取', async (t) => {
    const { p, w, tips } = world(
        '<!--JJPHONE [{"type":"photo","from":"江山","text":"自拍"},{"type":"xhs","from":"夏夏","text":"新花束","image":"玫瑰"}]-->',
    );
    const calls = [];
    globalThis.jijiDrawgen = {
        listSites: () => [{ id: 'chat' }, { id: 'social' }],
        draw: async (desc, id) => {
            calls.push([id, desc]);
            return { image: '/user/files/jjphone-42.png' };
        },
    };
    t.after(() => delete globalThis.jijiDrawgen);
    const chat = p.history('江山')[0],
        note = w.catalog('xhs')[0];
    p.setup({ photoSite: 'chat', socialSite: 'social', socialDraw: true, onlinePhotos: false });
    const done = [p.studio.draw(chat.id), p.studio.draw(note.id, true)];
    p.setup({ socialSite: 'removed' });
    await Promise.all(done);
    assert.deepEqual(
        calls.map((x) => x[0]),
        ['chat', 'social'],
    );
    const saved = w.find('xhs', note.id).media;
    await p.studio.draw(note.id);
    assert.equal(calls.length, 2);
    assert.equal(w.find('xhs', note.id).media, saved);
    assert.match(tips.at(-1), /站点不可用/);
    p.setup({ socialSite: '' });
    await p.studio.draw(note.id);
    assert.equal(calls.length, 3);
    assert.equal(calls.at(-1)[0], undefined);
});

test('微信照片的场景、穿着、表情和姿势原样传给画室，分享至朋友圈不重复生图', async (t) => {
    const { p, ctx } = world('江山提着登机箱走进机场登机廊桥。');
    const detail =
        '傍晚的机场登机廊桥，镜头平视，侧窗透进暖光，玻璃外是停机坪。短发的江山穿黑色夹克和浅蓝牛仔裤，右手拉着登机箱，侧身回头看向镜头，嘴角微微扬起。';
    const draw = t.mock.fn(async () => ({ image: '/user/files/jjphone-bridge.png' }));
    globalThis.jijiDrawgen = { draw };
    t.after(() => delete globalThis.jijiDrawgen);
    const prompts = [];
    ctx.generateQuietPrompt = async ({ quietPrompt }) => {
        prompts.push(quietPrompt);
        return JSON.stringify({ messages: ['[图片] ' + detail], moment: { text: '出发啦', image: 'last' } });
    };
    p.setup({ autoDraw: true, onlinePhotos: false });
    p.stage(p.main, '发张刚登机的照片给我，也发个朋友圈吧');
    await p.send(p.main);
    await p.studio.chain;
    assert.equal(prompts.length, 1);
    for (const term of ['具体场景', '主要人物', '外貌特征', '穿着', '表情', '姿势', '动作'])
        assert.ok(prompts[0].includes(term), term);
    assert.doesNotMatch(storyPrompt(p, p.me), /每张新照片/);
    assert.equal(draw.mock.callCount(), 1);
    assert.equal(draw.mock.calls[0].arguments[0], detail);
    assert.equal(p.history(p.main).at(-1).note, detail);
    assert.equal([...p.timeline.moments.values()][0].media, '/user/files/jjphone-bridge.png');
});
test('自定义手机照片仅用于线上微信和各应用，正文仍使用微信照片', async () => {
    const { p, ctx, w } = world();
    const custom = '保留手里拿着的物件和拍照姿势。';
    const edits = {};
    writePage('通用', edits, pageText('通用').replace(/【手机照片】[^\n]+/, '【手机照片】' + custom));
    p.setup({ onlineRules: { ...edits, types: '自定义微信类型' }, onlinePhotos: false });
    const online = onlinePrompt(p, p.main, {});
    assert.ok(online.includes('自定义微信类型'));
    const story = storyPrompt(p, p.me);
    assert.match(story, /【微信照片】/);
    assert.ok(!story.includes(custom));
    const prompts = [online];
    ctx.generateRaw = async ({ prompt }) => {
        prompts.push(prompt);
        return '[]';
    };
    for (const app of ['xhs', 'weibo', 'food', 'shop']) await w.generate(app);
    assert.equal(prompts.length, 5);
    for (const prompt of prompts) assert.equal(prompt.split(custom).length, 2);
});

const customCount = '这是剧情世界里的小红书。每次刷新随机生成6-8{{count}}帖子。';
function countFixture() {
    const f = world();
    const edits = (f.p.prefs.onlineRules = {});
    writePage('小红书', edits, pageText('小红书').replace('这是剧情世界里的小红书。', customCount));
    const prompts = [];
    f.ctx.generateRaw = async ({ prompt }) => {
        prompts.push(prompt);
        return JSON.stringify(many(0, 8));
    };
    return { ...f, edits, prompts };
}
test('小红书和微博刷新推荐直接请求一次，加载中连点不重发，搜索、回复和商品仍须确认', async () => {
    for (const app of ['xhs', 'weibo']) {
        const { p, ctx, w } = world();
        const sheets = [];
        let query = '',
            calls = 0,
            paints = 0;
        const ui = {
            p,
            route: app,
            $: () => ({ value: query }),
            tools: { sheet: (title) => sheets.push(title) },
            device: { hidden: false },
            sheet: { hidden: true },
            paint: () => paints++,
            tip() {},
        };
        const view = new AppUI(ui);
        ctx.generateRaw = async () => JSON.stringify(many(10 * ++calls, 6));
        const first = view.startLoad('');
        view.act('w-refresh', '');
        await first;
        assert.equal(calls, 1);
        assert.equal(paints, 1);
        assert.equal(sheets.length, 0);
        assert.equal(w.catalog(app).length, 6);
        await view.startLoad('');
        assert.equal(calls, 2);
        assert.equal(sheets.length, 0);
        assert.equal(w.catalog(app).length, 12);
        query = '地铁';
        view.startLoad('');
        view.startLoad(w.catalog(app)[0].id);
        query = '';
        for (const shop of ['food', 'shop']) {
            ui.route = shop;
            view.startLoad('');
        }
        assert.equal(calls, 2);
        assert.equal(sheets.length, 4);
        assert.match(sheets[0], /地铁/);
        assert.match(sheets[1], /新回复/);
    }
});
test('小红书 6-8{{count}}帖子控制请求和保存，不拼成 6-86 或截掉第七、八篇', async () => {
    const { w, p, prompts, edits } = countFixture();
    assert.equal((await w.generate('xhs')).length, 8);
    assert.equal(prompts.length, 1);
    const n = prompts[0].match(/每次刷新随机生成([678])条帖子。/)[1];
    assert.ok(prompts[0].includes('恰好 ' + n + ' 条新动态'));
    assert.doesNotMatch(prompts[0], /6-8\d|\{\{count\}\}/);
    assert.ok(pageText('小红书', edits).includes(customCount));
    p.attach();
    assert.equal(w.catalog('xhs').length, 8);
    assert.ok(w.catalog('xhs').every((e) => w.state(e).comments.length === 2));
    assert.equal(feedGoal(p, 'weibo').label, '6-8');
});
test('收到六篇、七篇都直接完成，超过上限仅保留八篇，不为凑满八篇重复请求', async () => {
    for (const n of [6, 7, 9]) {
        const { w, ctx } = countFixture();
        let calls = 0;
        ctx.generateRaw = async () => {
            calls++;
            return JSON.stringify(many(0, n));
        };
        const ids = await w.generate('xhs');
        assert.equal(calls, 1);
        assert.equal(ids.length, Math.min(8, n));
    }
});
test('微博和小红书每次刷新各自随机取六、七或八，旧版补齐开关不再影响请求', async (t) => {
    for (const app of ['xhs', 'weibo']) {
        const { p, w, ctx } = world();
        p.prefs.autoFill = true;
        const requests = [];
        ctx.generateRaw = async ({ prompt }) => {
            requests.push(prompt);
            return JSON.stringify(many(10 * requests.length, 2));
        };
        for (const rand of [0, 0.5, 0.99]) {
            const mock = t.mock.method(Math, 'random', () => rand);
            const ids = await w.generate(app);
            mock.mock.restore();
            assert.equal(ids.length, 2);
        }
        assert.deepEqual(
            requests.map((q) => q.match(/恰好 (\d+) 条/)[1]),
            ['6', '7', '8'],
        );
        assert.equal(w.catalog(app).length, 6);
    }
});
test('推荐、搜索与通用格式按场景取数量，避免把评论、选题、时间或搜索词当成发帖数', async () => {
    const { p, w, ctx } = world();
    const rules = (p.prefs.onlineRules = {
        xhs: '每篇生成6-8条评论。清晨6-8点。每人补2条回复。',
        xhsComments: '生成7条评论。',
        interests: '生成4条帖子',
        audiences: '3-5条笔记',
    });
    assert.equal(feedGoal(p, 'xhs').label, '6-8');
    rules.xhsRandom = '每次刷新请生成 4～5 篇小红书笔记。每篇有2至4条评论。';
    rules.xhsSearch = '请输出 ３ 篇笔记，每篇有6-8条评论。';
    assert.equal(feedGoal(p, 'xhs').label, '4-5');
    assert.equal(feedGoal(p, 'xhs', '生成9条帖子').label, '3');
    ctx.generateRaw = async ({ prompt }) => {
        assert.match(prompt, /搜索词 "生成9条帖子"/);
        assert.match(prompt, /每篇有6-8条评论/);
        assert.match(prompt, /恰好 3 条新动态/);
        return JSON.stringify(many(0, 8));
    };
    assert.equal((await w.generate('xhs', '生成9条帖子')).length, 3);
    rules.feedFormat = '生成 7 条新动态，每帖有 3 条评论。';
    assert.equal(feedGoal(p, 'weibo').label, '7');
    assert.equal(feedGoal(p, 'xhs').label, '4-5');
});

const timeGrid = 'TIME · DATA\n季节\n冬\n日期\n2月2日\n星期\n星期五\n时间\n深夜\n23:28';

test('无年份状态栏的日期、星期和时间可以分成多个格子，后续消息不覆盖时钟', () => {
    const { p, ctx } = world(
        timeGrid +
            '\n位置 · LOCATION\n开放式厨房\n10:15，收到了第一条微信。' +
            '\n<!--JJPHONE {"type":"msg","from":"江山","text":"到家了","time":"22:40"}-->',
    );
    assert.equal(p.time(), '23:28');
    assert.equal(calendarLabel(p.date()), '2月2日 星期五');
    assert.equal(p.history('江山')[0].time, '22:40');
    assert.match(onlinePrompt(p, p.main, { inputs: ['晚安'] }), /2月2日 星期五 23:28/);
    ctx.chat.push({ name: '江山', mes: '他点点头。' });
    p.sync();
    assert.equal(calendarLabel(p.date()), '2月2日 星期五');
    assert.equal(p.time(), '23:28');
    ctx.chat.at(-1).mes = '冬｜2月3日｜周六｜凌晨 00:04';
    p.sync();
    assert.equal(calendarLabel(p.date()), '2月3日 星期六');
    assert.equal(p.time(), '00:04');
    ctx.chat.pop();
    p.sync();
    assert.equal(calendarLabel(p.date()), '2月2日 星期五');
});

test('无年份不套用现实年份，星期未写时只显示月日，不借用其他楼层的星期', () => {
    const { p, ctx } = world('日期：2月2日 星期五');
    ctx.chat.push({ name: '江山', mes: '日期：02月03日\n时间：00:05' });
    p.sync();
    assert.equal(calendarLabel(p.date()), '2月3日');
    assert.deepEqual(statusClock('日期：2月30日'), {});
    assert.deepEqual(statusClock('日期：2025年2月29日'), {});
    assert.deepEqual(statusClock('他在2月2日订的票。\n“我们约在2月3日星期六吧。”'), {});
    assert.deepEqual(statusClock('星期五再说。'), {});
    assert.equal(statusClock('时间｜上午十点二十五分').time, '10:25');
    assert.equal(statusClock('【时间】09:42\n10:05，未读消息').time, '09:42');
    assert.deepEqual(statusClock('日期：02月29日  周天'), { date: '2月29日', weekday: '日' });
});

test('状态栏优先于旧变量，日期、星期分开存的当前变量在切换回复时可用', () => {
    const { p, ctx } = world('<日期>2月2日</日期><星期>星期五</星期><时间>深夜23:28</时间>');
    const msg = ctx.chat[0];
    msg.variables = [
        { stat_data: { 世界: { 日期: '12月15日', 星期: '星期二', 当前时间: '01:24' } } },
        { stat_data: { 世界: { 时间: { 日期: ['2月3日', '说明'], 星期: '六', 时间: '凌晨 00:08' } } } },
    ];
    p.sync();
    assert.equal(calendarLabel(p.date()), '2月2日 星期五');
    assert.equal(p.time(), '23:28');
    msg.swipe_id = 1;
    msg.mes = '他睡着了。';
    p.sync();
    assert.equal(calendarLabel(p.date()), '2月3日 星期六');
    assert.equal(p.time(), '00:08');
    msg.variables[1].stat_data.世界.时间.时间 = '凌晨 00:17';
    p.updateClock();
    assert.equal(p.time(), '00:17');
});

test('直接读取分栏渲染的时间，忽略酒馆楼层发送时间，移除状态栏后恢复当前分支', (t) => {
    const { p } = world('日期 1月1日 星期一 时间 08:05');
    const body = { innerText: timeGrid, querySelectorAll: () => [] };
    const row = { querySelector: (s) => (s === '.mes_text' ? body : { textContent: '2026年12月15日 01:24' }) };
    globalThis.document = { querySelector: () => row };
    t.after(() => delete globalThis.document);
    p.updateClock();
    assert.equal(p.time(), '23:28');
    assert.equal(calendarLabel(p.date()), '2月2日 星期五');
    body.innerText = '';
    p.updateClock();
    assert.equal(p.time(), '08:05');
    assert.equal(calendarLabel(p.date()), '1月1日 星期一');
    const empty = world();
    assert.equal(empty.p.date(), '');
    assert.equal(empty.p.clockState.time, undefined);
});

test('无年份日期也能计算跨夜配送，星期字段的有无不影响当天剩余时间', () => {
    assert.equal(remaining(1455, 1435, '2月2日 星期五', '00:05', '2月3日 星期六'), '还需 10 分钟');
    assert.equal(remaining(620, 600, '2月2日 星期五', '10:05', '2月3日 星期六'), '已到预计时间');
    assert.equal(remaining(620, 600, '2024-02-02', '10:05', '2月2日 星期五'), '还需 15 分钟');
    assert.equal(remaining(620, 600, '2月2日 星期五', '10:05', '2月2日'), '还需 15 分钟');
});
