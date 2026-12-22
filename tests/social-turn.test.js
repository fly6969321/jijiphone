import test from 'node:test';
import assert from 'node:assert/strict';
import { Phone } from '../phone.js';
import { conversationContext } from '../context.js';
import { saveApi } from '../api.js';
import { momentRef, momentNotice } from '../moments.js';
import { socialRound } from '../world.js';
import { view } from '../views.js';

const row = (events, date = 'today') => ({
    name: '沈潜',
    mes: '门铃响了。<!--JJPHONE ' + JSON.stringify(events) + '-->',
    send_date: date,
});
function setup() {
    const ctx = {
        chatId: 'one',
        chatMetadata: {},
        extensionSettings: {},
        name1: '薛老板',
        name2: '沈潜',
        chat: [
            row([
                { type: 'msg', from: '沈潜', text: '带了两盒点心' },
                { type: 'xhs', from: '小雪', title: '早茶', text: '打包虾饺' },
                { type: 'weibo', from: '路人', text: '气温新低' },
            ]),
        ],
    };
    const p = new Phone(() => ctx),
        w = p.world;
    const story = () => {
        const tmp = structuredClone(ctx.chat);
        p.intercept(tmp, 8192, 'normal');
        return tmp.map((e) => e.mes).join('\n');
    };
    const moment = (text) => {
        assert.ok(p.social('moment', text));
        return [...p.timeline.moments.values()].at(-1);
    };
    const thread = (post) => p.timeline.stream.filter((e) => e.post === post.id);
    return { ctx, p, w, story, moment, thread, note: w.catalog('xhs')[0], tweet: w.catalog('weibo')[0] };
}
test('近期关注、点赞、评论及用户朋友圈只给主角成功的一轮，失败能重试，应用保留显示', async () => {
    const { ctx, p, w, moment, note, tweet, story } = setup();
    const prompts = [];
    ctx.generateQuietPrompt = async ({ quietPrompt }) => {
        prompts.push(quietPrompt);
        return prompts.length === 2 ? 'bad' : '{"messages":["知道了。"]}';
    };
    w.act('xhs', note.id, 'follow');
    w.act('xhs', note.id, 'like');
    w.act('xhs', note.id, 'like');
    w.act('xhs', note.id, 'save');
    p.record([{ ...w.interaction(note, 'comment', '虾饺还有吗', '阿黎'), background: true }]);
    const first = w.state(note).comments[0];
    w.likeComment(note, first.id);
    w.act('xhs', note.id, 'comment', '回复 @阿黎 还剩半笼', first.id);
    w.act('weibo', tweet.id, 'comment', '多穿件外套');
    w.publish('weibo', '', '海风真冷');
    moment('我的日落照片');
    assert.equal(prompts.length, 0);
    p.attach();
    p.stage('阿黎', '在吗');
    await p.send('阿黎');
    assert.doesNotMatch(prompts[0], /我的日落照片|还剩半笼|多穿件外套|关注了 @小雪/);
    p.stage(p.main, '看看');
    await p.send(p.main);
    assert.equal(p.draft(p.main).queue.length, 1);
    await p.send(p.main);
    assert.equal(prompts.length, 3);
    for (const text of prompts.slice(1)) {
        assert.match(text, /小红书 薛老板关注了 @小雪/);
        assert.match(text, /取消点赞了小雪的「早茶」/);
        assert.doesNotMatch(text, /薛老板点赞了小雪/);
        assert.match(text, /薛老板收藏了小雪的「早茶」/);
        assert.match(text, /点赞了@阿黎 的评论 "虾饺还有吗"/);
        assert.match(text, /回复 @阿黎 的评论 "虾饺还有吗" "还剩半笼"/);
        assert.match(text, /微博 薛老板在路人的「气温新低」下评论 "多穿件外套"/);
        assert.match(text, /海风真冷/);
        assert.equal(text.split('我的日落照片').length, 2);
    }
    p.attach();
    assert.equal(socialRound(p.timeline, p.me), null);
    assert.doesNotMatch(
        story() + conversationContext(p, p.main),
        /我的日落照片|海风真冷|还剩半笼|多穿件外套|关注了 @小雪|收藏了小雪/,
    );
    assert.ok(w.state(note).followed && w.state(note).saved && w.state(note).comments[0].liked);
    assert.equal(w.state(note).comments.length, 2);
    assert.equal(p.timeline.moments.size, 1);
});

test('主角和 NPC 在同一条下接话，点赞去重，能继续回复评论，刷新不重放', async () => {
    const { p, ctx, moment, thread } = setup();
    const post = moment('在海边等日落'),
        ref = momentRef(post);
    const calls = [];
    const first = { from: p.main, like: true, comment: '我带西瓜' };
    ctx.extensionSettings.connectionManager = {
        profiles: [{ id: 'phone', api: 'custom', mode: 'cc', model: 'mini' }],
    };
    ctx.ConnectionManagerRequestService = {
        sendRequest: async (_, messages) => {
            calls.push(messages.map((m) => m.content).join('\n'));
            return {
                content: JSON.stringify({
                    messages: ['嗯。'],
                    momentInteractions:
                        calls.length === 1
                            ? [
                                  first,
                                  first,
                                  { from: '小鱼', post: ref, like: true, comment: '给我留一块', replyTo: p.main },
                                  { from: p.me, comment: '冒名' },
                                  { from: '假的', post: 'P404', like: true },
                              ]
                            : [{ from: '小鱼', comment: '马上出门', replyTo: p.me, like: true }],
                }),
            };
        },
    };
    saveApi(p, { mode: 'profile', profile: 'phone' });
    p.stage(p.main, '…');
    await p.send(p.main);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].split('在海边等日落').length, 2);
    assert.ok(calls[0].includes(ref));
    assert.match(calls[0], /momentInteractions/);
    p.attach();
    assert.deepEqual(
        thread(post).map((e) => [e.kind, e.from]),
        [
            ['like', p.main],
            ['comment', p.main],
            ['like', '小鱼'],
            ['comment', '小鱼'],
        ],
    );
    assert.ok(!p.liked(post));
    assert.equal(p.unbox().filter(momentNotice).length, 4);
    const html = view({ route: 'moments', p });
    assert.match(html, /沈潜、小鱼/);
    assert.match(html, /data-act="replyMoment"/);
    assert.match(html, /小鱼<\/b> 回复 <b>沈潜/);
    assert.equal(p.unbox().filter(momentNotice).length, 0);
    const parent = thread(post).at(-1);
    assert.equal(p.social('comment', '错误父级', post, 'missing'), false);
    assert.ok(p.social('comment', '你也来嘛', post, parent.id));
    const updated = view({ route: 'moments', p });
    assert.match(updated, /<button[^>]*class="moment-reply"[^>]*data-act="replyMoment"/);
    assert.match(updated, /<div class="moment-reply"><b>薛老板<\/b> 回复 <b>小鱼<\/b>：你也来嘛<\/div>/);
    p.stage(p.main, '走吧');
    await p.send(p.main);
    assert.equal(calls.length, 2);
    assert.match(calls[1], /在海边等日落.*回复 @小鱼 的评论 "给我留一块" "你也来嘛"/);
    assert.doesNotMatch(calls[1], /我带西瓜/);
    assert.equal(thread(post).at(-1).replyTo, p.me);
    assert.equal(thread(post).filter((e) => e.kind === 'like').length, 2);
    assert.doesNotMatch(conversationContext(p, p.main), /给我留一块|马上出门|你也来嘛/);
});

test('正文只签收生成开始时的互动，多帖准确关联，编辑、分支及换机主不串记录', () => {
    const { p, ctx, moment, story, thread, w, note } = setup();
    const a = moment('落日'),
        b = moment('清晨');
    const raw = structuredClone(ctx.chat);
    const text = story();
    assert.ok(text.includes(momentRef(a)) && text.includes(momentRef(b)));
    assert.deepEqual(ctx.chat, raw);
    w.act('xhs', note.id, 'follow');
    const marker = (post, from, comment) => ({
        type: 'momentInteraction',
        post: momentRef(post),
        from,
        like: true,
        comment,
    });
    ctx.chat.push(
        row([marker(a, p.main, '晚安'), marker(b, '阿黎', '早上好'), marker(b, p.me, '假回复')], 'later'),
    );
    p.sync(1, true);
    assert.deepEqual(
        thread(a).map((e) => e.text),
        ['', '晚安'],
    );
    assert.deepEqual(
        thread(b).map((e) => e.text),
        ['', '早上好'],
    );
    const next = story();
    assert.match(next, /关注了 @小雪/);
    assert.doesNotMatch(next, /晚安|清晨|落日|早上好|假回复/);
    const prev = ctx.chat[1].mes;
    ctx.chat[1].mes = '改写这一楼';
    p.sync();
    assert.equal(thread(a).length, 0);
    ctx.chat[1].mes = prev;
    p.attach();
    assert.equal(thread(a).length, 2);
    ctx.name1 = '另一人';
    p.attach();
    assert.equal(p.timeline.moments.size, 0);
    assert.equal(thread(b).length, 0);
    assert.doesNotMatch(story(), /关注了 @小雪/);
});

test('删除角色来信清理引用、收藏、未读和模型记录，保留草稿和原楼层，拒绝跨会话删除', async () => {
    const { p, ctx, story } = setup();
    const original = structuredClone(ctx.chat);
    const msg = p.history(p.main)[0];
    p.toggleStar(p.main, msg.id);
    p.draft(p.main).quote = msg.id;
    p.stage(p.main, '我开门');
    assert.equal(p.deleteIncoming('阿黎', msg.id), false);
    assert.ok(p.deleteIncoming(p.main, msg.id));
    p.attach();
    assert.equal(p.timeline.messages.has(msg.id), false);
    assert.ok(!p.db.stars.includes(msg.id) && !p.unbox().some((e) => e.id === msg.id));
    assert.deepEqual(p.draft(p.main).queue, [{ text: '我开门' }]);
    assert.deepEqual(ctx.chat, original);
    assert.doesNotMatch(story() + conversationContext(p, p.main), /带了两盒点心/);
    ctx.generateQuietPrompt = () =>
        JSON.stringify({ messages: ['[图片] 窗前的花'], moment: { text: '晴天', image: 'last' } });
    await p.send(p.main);
    const [mine, photo] = p.history(p.main);
    assert.equal(p.deleteIncoming(p.main, mine.id), false);
    assert.ok(p.deleteIncoming(p.main, photo.id));
    p.attach();
    const post = [...p.timeline.moments.values()][0];
    assert.equal(post.photoId, undefined);
    assert.match(post.note, /窗前的花/);
    assert.equal(p.history(p.main).length, 1);
    assert.deepEqual(ctx.chat, original);
});

test('本人已发消息能单条删除，保留他人回复和楼层，重开后不残留引用、收藏或上下文', async () => {
    const { p, ctx, story } = setup();
    const before = structuredClone(ctx.chat);
    ctx.generateQuietPrompt = () => JSON.stringify({ messages: ['知道了。'] });
    p.stage(p.main, '别在记录里留这句话');
    p.stage(p.main, '这句保留');
    await p.send(p.main);
    const mine = p.history(p.main).find((e) => e.text === '别在记录里留这句话');
    p.draft(p.main).quote = mine.id;
    p.stage(p.main, '新草稿');
    p.toggleStar(p.main, mine.id);
    assert.equal(p.deleteMessage('小麦', mine.id), false);
    assert.equal(p.deleteMessage(p.main, mine.id), true);
    assert.equal(p.deleteMessage(p.main, mine.id), false);
    p.attach();
    assert.deepEqual(
        p.history(p.main).map((e) => e.text),
        ['带了两盒点心', '这句保留', '知道了。'],
    );
    assert.equal(p.timeline.messages.has(mine.id), false);
    assert.equal(p.db.stars.includes(mine.id), false);
    assert.deepEqual(p.draft(p.main).queue, [{ text: '新草稿' }]);
    assert.deepEqual(ctx.chat, before);
    assert.doesNotMatch(story() + conversationContext(p, p.main), /别在记录里留这句话|撤回/);
});

test('旧楼重复通知和流式占位不会提前消耗本轮社交提醒', () => {
    const { ctx, p, w, note, story } = setup();
    w.act('xhs', note.id, 'like');
    story();
    p.sync(0, true);
    assert.ok(socialRound(p.timeline, p.me));
    ctx.chat.push({name:p.main, mes:'...',send_date:'new'});
    p.sync(1, true);
    assert.ok(socialRound(p.timeline, p.me));
    ctx.chat[1].mes = '他推开了门。';
    p.sync();
    p.sync(1, true);
    assert.equal(socialRound(p.timeline, p.me),null);
});
