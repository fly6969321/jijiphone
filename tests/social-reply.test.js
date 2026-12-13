import test from 'node:test';
import assert from 'node:assert/strict';
import { Phone } from '../phone.js';
import { socialRound } from '../world.js';
import { momentRef } from '../moments.js';
import { saveApi } from '../api.js';

function setup(t) {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const calls = [],
        events = [];
    const posts = [
        {
            type: 'xhs',
            from: 'momo',
            title: '晚霞拍摄',
            text: '栈桥的尽头有个好机位',
            comments: [{ from: '海盐', text: '周末还会放晴吗' }],
        },
        { type: 'weibo', from: '路过', text: '河岸放映会' },
        { type: 'moment', from: '沈潜', text: '灯塔日落' },
    ];
    const ctx = {
        name1: '小迟',
        name2: '沈潜',
        chatId: 'c',
        extensionSettings: {},
        chatMetadata: {},
        chat: [{ name: '沈潜', mes: '散步。<!--JJPHONE ' + JSON.stringify(posts) + '-->', send_date: '1' }],
        generateRaw: async (opt) => {
            calls.push(opt);
            return '{"messages":["周末我带相机，我们去栈桥？"]}';
        },
        generateQuietPrompt: async (opt) => {
            calls.push(opt);
            return '{"socialReply":"栈桥的机位我知道。","messages":["走吧。"]}';
        },
        setExtensionPrompt(_, text) {
            ctx.extension = text;
        },
    };
    const p = new Phone(
        () => ctx,
        (...args) => events.push(args),
    );
    const w = p.world;
    const advance = async (ms) => {
        t.mock.timers.tick(ms);
        await new Promise((done) => setImmediate(done));
    };
    return {
        p,
        w,
        events,
        ctx,
        calls,
        advance,
        note: w.catalog('xhs')[0],
        tweet: w.catalog('weibo')[0],
        round: () => socialRound(p.timeline, p.me),
    };
}
test('只操作别人的小红书和微博，停下来主动收到一次微信，不动待发区、不加楼层', async (t) => {
    const { p, w, events, ctx, calls, advance, note, tweet, round } = setup(t);
    const before = structuredClone(ctx.chat);
    p.stage(p.main, '没确认的私话');
    p.draft(p.main).text = '只打了一半';
    const draft = structuredClone(p.draft(p.main));
    w.act('xhs', note.id, 'follow');
    await advance(3100);
    w.act('xhs', note.id, 'like');
    w.likeComment(note, w.state(note).comments[0].id);
    await advance(3100);
    w.act('weibo', tweet.id, 'comment', '今晚还有票吗');
    await advance(4400);
    assert.equal(calls.length, 0);
    await advance(200);
    assert.equal(calls.length, 1);
    const { prompt, systemPrompt } = calls[0];
    assert.match(prompt, /关注了 @momo/);
    assert.match(prompt, /点赞了momo的「晚霞拍摄」/);
    assert.match(prompt, /栈桥的尽头有个好机位/);
    assert.match(prompt, /点赞了@海盐 的评论 "周末还会放晴吗"/);
    assert.match(prompt, /微博 小迟在路过的「河岸放映会」下评论 "今晚还有票吗"/);
    assert.match(prompt, /本轮必须回应/);
    assert.doesNotMatch(systemPrompt + prompt, /没确认的私话|只打了一半/);
    assert.deepEqual(p.draft(p.main), draft);
    assert.deepEqual(ctx.chat, before);
    assert.equal(p.history(p.main).length, 1);
    const incoming = p.history(p.main)[0];
    assert.equal(incoming.from, p.main);
    assert.equal(incoming.to, p.me);
    assert.match(incoming.text, /带相机/);
    assert.ok(events.find(([event, value]) => event === 'answered' && value.last.id === incoming.id));
    assert.ok(p.unbox().some((x) => x.id === incoming.id));
    assert.equal(round(), null);
    p.attach();
    await advance(30000);
    assert.equal(calls.length, 1);
    assert.equal(p.history(p.main)[0].id, incoming.id);
    assert.ok(w.state(note).followed && w.state(note).liked);
});
test('主动微信使用所选档案和覆盖模型，可同轮给玩家的朋友圈点赞评论', async (t) => {
    const { ctx, p, calls, advance, round } = setup(t);
    ctx.extensionSettings.connectionManager = {
        profiles: [{ id: 'mobile', api: 'custom', mode: 'cc', model: 'orig' }],
    };
    let ref;
    ctx.ConnectionManagerRequestService = {
        sendRequest: async (id, body, _tokens, _opts, override) => {
            calls.push({ id, body, override });
            return {
                content: JSON.stringify({
                    messages: ['给我也留个位置'],
                    momentInteractions: [
                        { post: ref, from: p.main, like: true, comment: '帮你带水' },
                        { post: ref, from: '小鱼', comment: '我也来' },
                    ],
                }),
            };
        },
    };
    saveApi(p, { mode: 'profile', profile: 'mobile', override: 'cheap' });
    p.social('moment', '一个人的露营');
    const post = [...p.timeline.moments.values()].at(-1);
    ref = momentRef(post);
    await advance(5000);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].id, 'mobile');
    assert.deepEqual(calls[0].override, { model: 'cheap' });
    assert.ok(calls[0].body.at(-1).content.includes(ref));
    assert.equal(p.history(p.main)[0].text, '给我也留个位置');
    assert.deepEqual(
        p.timeline.stream.filter((e) => e.post === post.id).map((e) => e.kind),
        ['like', 'comment', 'comment'],
    );
    assert.equal(round(), null);
});
test('微信或正文先开始就合并，不另起请求。关闭主动回复后仍明确要求当轮回应', async (t) => {
    const { ctx, p, w, advance, calls, round, note } = setup(t);
    w.act('xhs', note.id, 'follow');
    p.stage(p.main, '出门吗');
    await p.send(p.main);
    await advance(12000);
    assert.equal(calls.length, 1);
    assert.match(calls[0].quietPrompt, /本轮必须回应/);
    assert.match(calls[0].quietPrompt, /关注了 @momo/);
    assert.deepEqual(
        p.history(p.main).map((e) => e.text),
        ['出门吗', '栈桥的机位我知道。', '走吧。'],
    );
    w.act('xhs', note.id, 'like');
    const copy = structuredClone(ctx.chat);
    p.intercept(copy, 8000, 'normal');
    assert.match(ctx.extension, /本轮必须回应/);
    assert.match(copy[0].mes, /点赞了momo/);
    ctx.chat.push({ name: p.main, mes: '“栈桥见？”', send_date: '2' });
    p.sync(1, true);
    await advance(12000);
    assert.equal(calls.length, 1);
    assert.equal(round(), null);
    w.act('xhs', note.id, 'comment', '日落很美');
    p.setup({ autoReact: false });
    await advance(10000);
    assert.equal(calls.length, 1);
    p.stage(p.main, '…');
    await p.send(p.main);
    assert.match(calls[1].quietPrompt, /日落很美/);
    assert.match(calls[1].quietPrompt, /本轮必须回应/);
});
test('收藏和自动刷出的评论不触发，角色自己的朋友圈收到用户评论后主动来信', async (t) => {
    const { p, w, advance, note, calls } = setup(t);
    w.act('xhs', note.id, 'save');
    p.record([{ ...w.interaction(note, 'comment', '天气真好', '网友'), nextSocial: true, background: true }]);
    await advance(10000);
    assert.equal(calls.length, 0);
    const [post] = p.timeline.moments.values();
    p.social('comment', '带我去看灯塔', post);
    await advance(5000);
    assert.equal(calls.length, 1);
    assert.match(calls[0].prompt, /沈潜 的朋友圈.*灯塔日落.*带我去看灯塔/);
    assert.equal((calls[0].prompt + calls[0].systemPrompt).split('带我去看灯塔').length - 1, 1);
    await advance(20000);
    assert.equal(calls.length, 1);
});
test('在途取消点赞时旧回复失效，只按最终状态回应，后续操作留给下一批', async (t) => {
    const { ctx, p, w, note, tweet, calls, advance, round } = setup(t);
    let finish;
    ctx.generateRaw = ({ prompt }) => {
        calls.push(prompt);
        return new Promise((ok) => (finish = ok));
    };
    w.act('xhs', note.id, 'like');
    await advance(5000);
    assert.equal(calls.length, 1);
    assert.ok(w.act('xhs', note.id, 'like'));
    finish('{"messages":["错误的旧回复"]}');
    await advance(100);
    assert.equal(p.history(p.main).length, 0);
    await advance(5000);
    assert.match(calls[1], /取消点赞了momo/);
    w.act('weibo', tweet.id, 'comment', '还有吗');
    finish('{"messages":["点错了？"]}');
    await advance(100);
    assert.equal(p.history(p.main).length, 1);
    assert.match(round().text, /还有吗/);
    assert.doesNotMatch(round().text, /取消点赞/);
    await advance(5000);
    finish('{"messages":["我看看"]}');
    await advance(100);
    assert.equal(round(), null);
    assert.equal(calls.length, 3);
});
test('失败不循环收费，生成时等待，换卡、关闭功能和正常私聊会丢弃迟到的回复', async (t) => {
    const { ctx, p, w, note, calls, advance, round } = setup(t);
    p.generating = true;
    ctx.generateRaw = async () => {
        calls.push('bad');
        return 'not json';
    };
    w.act('xhs', note.id, 'like');
    await advance(5000);
    assert.equal(calls.length, 0);
    p.generating = false;
    await advance(2000);
    await advance(60000);
    assert.equal(calls.length, 1);
    assert.ok(round());
    let finish;
    ctx.generateRaw = () => new Promise((ok) => (finish = ok));
    for (const change of [
        () => p.setup({ autoReact: false }),
        () => p.send(p.main),
        () => {
            ctx.chatId = 'new';
            ctx.chatMetadata = {};
            p.attach();
        },
    ]) {
        p.setup({ autoReact: true });
        w.act('xhs', note.id, 'follow');
        await advance(5000);
        assert.ok(finish);
        p.stage(p.main, '去海边吗');
        await change();
        finish('{"messages":["迟到的回复"]}');
        await advance(100);
        assert.ok(!p.history(p.main).some((x) => x.text === '迟到的回复'));
        finish = null;
    }
});

test('主动来信用自定义 API，不会把关注和评论传给未选择的主模型', async (t) => {
    const { ctx, p, w, note, calls, advance, round } = setup(t);
    ctx.getRequestHeaders = () => ({ 'Content-Type': 'application/json' });
    const requests = [];
    t.mock.method(globalThis, 'fetch', async (_, opt) => {
        requests.push(JSON.parse(opt.body));
        return requests.length === 1
            ? Response.json({ choices: [{ message: { content: '{"messages":["这个拍照的地方我知道。"]}' } }] })
            : new Response('offline', { status: 503 });
    });
    saveApi(p, { mode: 'custom', url: 'https://example.test/v1', noKey: true, model: 'small' });
    w.act('xhs', note.id, 'follow');
    await advance(5000);
    assert.equal(calls.length, 0);
    assert.equal(requests[0].model, 'small');
    assert.match(requests[0].messages.at(-1).content, /关注了 @momo.*晚霞拍摄.*好机位/);
    assert.equal(p.history(p.main)[0].text, '这个拍照的地方我知道。');
    w.act('xhs', note.id, 'comment', '有空一起去');
    await advance(5000);
    await advance(60000);
    assert.equal(requests.length, 2);
    assert.equal(calls.length, 0);
    assert.match(round().text, /有空一起去/);
});
