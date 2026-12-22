import test from 'node:test';
import assert from 'node:assert/strict';
import { Phone } from '../phone.js';
import { parseReply, parseEvents } from '../engine.js';
import { momentRef } from '../moments.js';
import { onlinePrompt, storyPrompt } from '../online-rules.js';
import { notePlan, chartPrompt, socialPrompt } from '../social.js';
import { pageText, writePage } from '../prompt-book.js';
import { AppUI } from '../world-view.js';

const tag = (data) => '<!--JJPHONE ' + JSON.stringify(data) + '-->';
const once = (text, value) => assert.equal(text.split(value).length, 2, value);
function fixture() {
    const calls = [],
        alerts = [],
        books = [];
    const c = {
        chatId: 'card',
        chatMetadata: {},
        extensionSettings: {},
        name1: '小迟',
        name2: '沈砚',
        chat: [
            {
                name: '沈砚',
                send_date: '1',
                mes: '他还在回家的路上。',
                variables: [{ stat_data: { 世界: { 当前时间: ['2030.11.02 20:33', '描述'] } } }],
                swipe_id: 0,
            },
        ],
        maxContext: 16384,
        getWorldInfoPrompt: async (chat) => {
            books.push(chat.join('\n'));
            return { worldInfoString: '本地的渡船只在夜间行驶。' };
        },
        generateQuietPrompt: async ({ quietPrompt }) => {
            calls.push(quietPrompt);
            return JSON.stringify(c.answer);
        },
        generateRaw: async ({ systemPrompt, prompt }) => {
            calls.push(systemPrompt + '\n' + prompt);
            return '[]';
        },
        setExtensionPrompt: (_, text) => {
            c.extension = text;
        },
    };
    const p = new Phone(
        () => c,
        (k, e) => {
            if (k === 'incoming') alerts.push(e);
        },
    );
    p.prefs.autoFill = false;
    const add = (mes) => {
        const ix = c.chat.length;
        c.chat.push({ name: p.main, mes, send_date: String(ix + 1) });
        p.sync(ix, true);
    };
    const story = (rows = structuredClone(c.chat), type = 'normal') => {
        p.intercept(rows, 8192, type);
        return rows.map((x) => x.mes).join('\n');
    };
    return { p, c, calls, books, alerts, add, story };
}

test('微信约定进入正文，正文来信回到微信，切换时不重发且不混入草稿', async () => {
    const { p, c, calls, alerts, story, add } = fixture();
    p.stage(p.main, '奶茶少冰三分糖，别按门铃');
    c.answer = { messages: ['记着呢'], scene: '' };
    await p.send(p.main);
    p.stage(p.main, '还没确认的草稿');
    add('楼道里传来脚步声。');
    const text = story([structuredClone(c.chat.at(-1))]);
    once(text, '少冰三分糖');
    once(text, '记着呢');
    assert.ok(text.indexOf('少冰三分糖') < text.indexOf('楼道'));
    assert.doesNotMatch(text, /草稿/);
    assert.doesNotMatch(c.chat[1].mes, /门铃/);
    p.unstage(p.main, 0);
    add('他拎着奶茶，给你发了条微信“到了。”' + tag({ type: 'msg', from: '角色', text: '到了。' }));
    assert.equal(alerts.filter((e) => e.kind === 'msg').length, 1);
    assert.equal(p.history(p.main).at(-1).text, '到了。');
    assert.match(story(), /到了。"（小迟未读）/);
    assert.doesNotMatch(story(structuredClone(c.chat.slice(0, -1)), 'swipe'), /到了。/);
    p.seen(p.history(p.main));
    p.stage(p.main, '门没锁，直接进来吧');
    c.answer = { messages: ['好，我轻点。'], scene: '' };
    await p.send(p.main);
    assert.match(calls.at(-1), /拎着奶茶/);
    assert.doesNotMatch(calls.at(-1), /（小迟未读）/);
    once(story(), '门没锁');
    p.prefs.api = { phoneMessages: 1 };
    const limited = story([{ ...c.chat.at(-1), index: c.chat.length - 1 }]);
    assert.doesNotMatch(limited, /少冰三分糖/);
    once(limited, '好，我轻点。');
});

test('朋友圈混用格式仍按编号回复，不把不存在的编号改投最新帖子', () => {
    const { p, add, story } = fixture();
    p.social('moment', '花开了');
    p.social('moment', '天晴了');
    const [first, second] = [...p.timeline.moments.values()];
    assert.ok(story().includes(momentRef(first)));
    const reply = {
        type: 'interaction',
        app: 'moment',
        post: momentRef(first),
        from: '小鱼',
        comment: '哪家花店？',
    };
    add(tag([reply, { ...reply, post: 'Pmissing', comment: '错帖' }]));
    const comments = p.timeline.stream.filter((e) => e.kind === 'comment');
    assert.deepEqual(
        comments.map((e) => e.post),
        [first.id],
    );
    assert.notEqual(comments[0].post, second.id);
});

test('微信特殊任务按需出现，回执与红包分清对象，单独的社交接话不挤掉第十条', () => {
    const { p } = fixture();
    const social = { text: '小迟发布了照片', refs: new Map([['P1', 'a']]), active: new Set(['a']) };
    const wx = onlinePrompt(p, p.main, { inputs: ['给我点杯奶茶', '[红包] ¥25.00'], gifts: [2], social });
    for (const part of ['第 2 条', 'momentInteractions', 'socialReply', '也可以暂不回应'])
        assert.ok(wx.indexOf(part) >= 0 && wx.indexOf(part) < wx.lastIndexOf('仅输出 JSON 对象'), part);
    assert.doesNotMatch(wx, /JJPHONE|本轮必须回应|\{\{\w+\}\}|apps 数组|photoQuery|估算 minutes/);
    const ten = Array.from({ length: 10 }, (_, i) => '第' + i + '条');
    assert.equal(
        parseReply(JSON.stringify({ messages: ten, socialReply: '照片挺好看' })).messages.length,
        11,
    );
    assert.equal(parseReply(JSON.stringify({ messages: [...ten, '超限'] })), null);
    const plain = onlinePrompt(p, p.main, { inputs: ['在吗'] });
    assert.doesNotMatch(plain, /apps 数组|momentInteractions|socialReply|\[领取\]/);
});

test('共听不继承点餐任务，附带的模拟订单不会被写入应用', async () => {
    const { p, c, calls } = fixture();
    p.stage(p.main, '要点外卖吗');
    c.answer = { messages: ['等会儿'] };
    await p.send(p.main);
    p.record([{ kind: 'music', id: 's1', from: p.me, owner: p.me, to: p.main, title: '黎明', text: '黎明' }]);
    p.listening = () => '正在一起听《黎明》';
    c.answer = { messages: ['这首歌我记得'], apps: [{ type: 'food', title: '面', status: '已下单' }] };
    await p.send(p.main, 's1');
    assert.match(calls.at(-1), /只聊共听/);
    assert.doesNotMatch(calls.at(-1), /apps 数组|photoQuery|社交接话/);
    assert.equal(p.world.orders('food').length, 0);
    assert.equal(p.history(p.main).at(-1).text, '这首歌我记得');
});

test('正文只同步发生过的事，浏览静默，订单更新继续引用原订单', () => {
    const { p, add, alerts, story } = fixture();
    add('他打算在淘宝买一盏灯，打开了微博。');
    assert.equal(p.timeline.appItems.size, 0);
    add('他给你发了条微信“在车站等我。”');
    assert.equal(p.history(p.main).at(-1).text, '在车站等我。');
    add(
        tag([
            { type: 'xhs', from: '海盐', title: '船票', text: '最后一班船', notify: false },
            { type: 'weibo', from: '港务处', text: '晚班加开了' },
            { type: 'food', title: '虾饺', price: 29, store: '小店', status: '已下单' },
            { type: 'shop', title: '台灯', price: 50 },
        ]),
    );
    const id = p.world.orders('food')[0].id;
    assert.ok(story().includes('order=' + id));
    add(tag({ type: 'food', order: id, status: '配送中' }));
    assert.equal(p.world.orders('food').length, 1);
    assert.equal(p.world.orders('food')[0].status, '配送中');
    assert.equal(p.world.orders('shop').length, 0);
    assert.equal(p.world.catalog('xhs')[0].title, '船票');
    assert.equal(p.world.catalog('weibo')[0].from, '港务处');
    assert.ok(!alerts.some((e) => e.app === 'xhs'));
    assert.equal(
        parseEvents({ mes: '<!--JJPHONE {"type":"msg","from":"发信人","text":"原话"}-->' }, p.me, p.main)
            .length,
        0,
    );
});

test('小红书搜索不掺随机选题，微博热搜带齐上次榜单，平台评论分别提供说话方式与回复对象', async () => {
    const { p, calls } = fixture();
    p.prefs.onlineRules = { interests: '理发翻车', audiences: '美妆达人' };
    assert.match(notePlan('s', '晚上', p), /美妆达人.*理发翻车/);
    const plan = notePlan('s', '晚上', p, 3, '夜航');
    const search = socialPrompt('xhs', '夜航', [], '', 3, p, plan);
    assert.doesNotMatch(search, /理发翻车|美妆达人|自由发挥/);
    assert.match(search, /夜航[\s\S]*恰好 3 条/);
    const chart = chartPrompt(
        Array.from({ length: 50 }, (_, i) => '话题第' + (i + 1) + '名'),
        p,
    );
    assert.match(chart, /话题第50名/);
    for (const app of ['xhs', 'weibo']) {
        p.world.publish(app, '夜间渡船', '还开吗？');
        const post = p.world.catalog(app)[0];
        p.world.act(app, post.id, 'comment', '我在东门');
        await p.world.generate(app, '', post.id);
        const text = calls.at(-1);
        assert.ok(text.includes(app === 'xhs' ? '小红书评论区' : '微博评论区'));
        assert.match(text, /"from":"小迟","text":"我在东门"/);
        assert.doesNotMatch(text, /每条都要有作者|photoQuery/);
    }
});

test('自定义变量按任务替换，商品搜索带入剧情时钟和世界书，私聊不进入商品上下文', async () => {
    const { p, calls, add, books } = fixture();
    const edits = {};
    writePage(
        '通用',
        edits,
        pageText('通用')
            .replace('【商品】', '【商品】共{{count}}件。')
            .replace('【评论】', '【评论】共{{count}}条。'),
    );
    writePage('微博', edits, pageText('微博').replace('【热搜榜】', '【热搜榜】共{{count}}个话题。'));
    p.setup({ onlineRules: edits });
    await p.world.generate('food');
    assert.match(calls.at(-1), /2030-11-02 20:33/);
    add(tag({ type: 'msg', from: p.main, text: '不公开的聊天' }));
    for (const app of ['shop', 'food']) {
        await p.world.generate(app, '港口特产');
        assert.match(calls.at(-1), /渡船只在夜间行驶/);
        assert.match(calls.at(-1), /共4件/);
        assert.doesNotMatch(calls.at(-1), /\{\{count\}\}|不公开的聊天/);
        assert.match(books.at(-1), /港口特产/);
        assert.doesNotMatch(books.at(-1), /不公开的聊天/);
    }
    await p.world.generate('weibo', '', '', { ranking: true });
    assert.match(calls.at(-1), /共50个话题/);
    assert.match(calls.at(-1), /渡船只在夜间行驶/);
    assert.doesNotMatch(calls.at(-1), /不公开的聊天/);
    assert.doesNotMatch(books.at(-1), /不公开的聊天/);
    p.world.publish('xhs', '渡船', '上船了');
    await p.world.generate('xhs', '', p.world.catalog('xhs')[0].id);
    assert.match(calls.at(-1), /共1 至 3条/);
});

test('美团和淘宝分类与排序只切换页面，购物车独立，陈列数字不注入剧情', () => {
    const { p, story, calls } = fixture();
    p.setup({ onlinePhotos: false });
    for (const [route, category] of [
        ['food', '面食小吃'],
        ['shop', '美妆'],
    ]) {
        const ui = new AppUI({ p, route, paint: () => {} });
        assert.match(ui.render(), /mk-categories/);
        ui.act('w-marketCategory', category);
        const items = ui.render();
        assert.ok(items.includes(route === 'food' ? '溏心蛋拌面' : '眼影盘'));
        assert.ok(!items.includes(route === 'food' ? '牛油果' : '数码单反'));
        ui.act('w-marketCategory', category);
        ui.act('w-sort', '低价');
        assert.deepEqual(
            [...ui.render().matchAll(/class="mk-money"><i>¥<\/i>([\d.]+)/g)].map((m) => +m[1]),
            p.world
                .catalog(route)
                .map((e) => e.cents / 100)
                .sort((a, b) => a - b),
        );
        ui.act('w-add', p.world.catalog(route)[0].id);
        assert.equal(p.world.cart(route).count, 1);
    }
    assert.equal(calls.length, 0);
    assert.doesNotMatch(story(), /月售|分钟送达|人付款|数码单反|早茶拼盘/);
});

test('旧版自定义小红书选题只出现一次，正文的格式示例不会生成真的来信或朋友圈', () => {
    const { p } = fixture();
    const custom = { xhsStyle: '从{{audience}}说起，聊聊{{topics}}。', interests: '夜渡', audiences: '船工' };
    p.setup({ onlineRules: custom });
    once(notePlan('s', '深夜', p), '夜渡');
    once(pageText('小红书', custom), '{{topics}}');
    const sample = storyPrompt(p, p.me).match(/<!--JJPHONE .*?-->/g);
    assert.ok(sample.length > 15);
    for (const tag of sample) assert.ok(JSON.parse(tag.slice('<!--JJPHONE '.length, -3)).type);
    assert.deepEqual(parseEvents({ mes: sample.join('\n') }, p.me, p.main), []);
});

test('从正文切回微信可以跟进同一笔外卖，陌生人、错号、重复和已结束订单均不更新', async () => {
    const { p, c, calls, story, add } = fixture();
    add(tag({ type: 'food', from: '角色', title: '米粉', price: 25, store: '东街', status: '已下单' }));
    const id = p.world.orders('food')[0].id;
    const ask = async (who, status) => {
        p.stage(who, '那份外卖到哪了？');
        const change = { type: 'food', order: id, status };
        c.answer = { messages: ['我去看看。'], apps: [change, change, { ...change, order: '错号' }] };
        await p.send(who);
    };
    await ask('小鱼', '配送中');
    assert.equal(p.world.orders('food')[0].status, '已下单');
    await ask(p.main, '配送中');
    assert.ok(calls.at(-1).includes('order=' + id));
    assert.equal(p.world.orders('food').length, 1);
    assert.equal(p.world.orders('food')[0].status, '配送中');
    once(story(), '配送中');
    add(tag({ type: 'food', order: id, status: '已送达' }));
    await ask(p.main, '已下单');
    assert.equal(p.world.orders('food')[0].status, '已送达');
    assert.equal(p.world.events('food').filter((e) => e.kind === 'order').length, 3);
});
