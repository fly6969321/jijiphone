import test from 'node:test';
import assert from 'node:assert/strict';
import { Phone } from '../phone.js';
import { conversationContext } from '../context.js';
import { saveApi } from '../api.js';
import { AppUI } from '../world-view.js';
import { dialogue } from '../chat-view.js';

function setup() {
    const items = [
        { type: 'moment', from: '沈潜', text: '今天的自拍', image: '不得在评论中暴露的生图描述' },
        { type: 'moment', from: '阿黎', text: '新开的小店' },
    ];
    const ctx = {
        chatId: 'one',
        chatMetadata: {},
        extensionSettings: {},
        chat: [
            { name: '沈潜', mes: '他拿起手机。<!--JJPHONE ' + JSON.stringify(items) + '-->', send_date: 'today' },
        ],
        name1: '薛老板',
        name2: '沈潜',
    };
    const p = new Phone(() => ctx);
    const [photo, other] = p.timeline.moments.values();
    return { ctx, p, photo, other };
}
const oneComment = (text) => {
    assert.match(text, /今天的自拍/);
    assert.match(text, /薛老板.*沈潜.*评论了.*穿上鲨鱼短裤再拍一张/);
    assert.equal(text.split('穿上鲨鱼短裤再拍一张').length - 1, 1);
    assert.doesNotMatch(text, /不得在评论中暴露的生图描述/);
};
test('朋友圈评论和点赞能进入独立档案，原帖、作者对应，保留旧存档并隔离其他联系人', async () => {
    const { ctx, p, photo, other } = setup();
    const calls = [];
    ctx.extensionSettings.connectionManager = {
        profiles: [{ id: 'phone', api: 'custom', mode: 'cc', model: 'mini' }],
    };
    ctx.ConnectionManagerRequestService = {
        sendRequest: async (id, messages) => {
            calls.push(messages.map((m) => m.content).join('\n'));
            return { content: '{"messages":["等我换好。"]}' };
        },
    };
    saveApi(p, { mode: 'profile', profile: 'phone' });
    assert.ok(p.social('like', '', photo));
    assert.ok(p.social('comment', '穿上鲨鱼短裤再拍一张', photo));
    assert.ok(p.social('comment', '周末一起去小店', other));
    assert.equal(calls.length, 0);
    p.attach();
    const prior = structuredClone(ctx.chat);
    p.stage(p.main, '我评论了什么？');
    await p.send(p.main);
    assert.equal(calls.length, 1);
    oneComment(calls[0]);
    assert.match(calls[0], /点赞了 沈潜/);
    assert.match(calls[0], /阿黎 的朋友圈.*新开的小店.*周末一起去小店/);
    const otherPrompt = conversationContext(p, '阿黎');
    assert.doesNotMatch(otherPrompt, /周末一起去小店/);
    assert.doesNotMatch(otherPrompt, /鲨鱼短裤|今天的自拍/);
    const story = structuredClone(ctx.chat);
    p.intercept(story, 8192, 'normal');
    assert.doesNotMatch(story[0].mes, /穿上鲨鱼短裤|周末一起去小店|点赞了 沈潜/);
    assert.deepEqual(ctx.chat, prior);
});
test('酒馆微信在老楼层移出上下文后仍接到评论，历史注入不重复，取消点赞取最新状态', async () => {
    const { ctx, p, photo, other } = setup();
    p.social('comment', '穿上鲨鱼短裤再拍一张', photo);
    p.social('like', '', photo);
    p.social('like', '', photo);
    p.social('comment', '要不要一起去', other);
    for (let i = 0; i < 12; i++) ctx.chat.push({ name: p.main, mes: '后来' + i, send_date: 'day' + i });
    p.sync();
    const captured = [];
    ctx.generateQuietPrompt = ({ quietPrompt }) => {
        const rows = structuredClone(ctx.chat);
        p.intercept(rows, 8192, 'quiet');
        captured.push({ quietPrompt, history: rows.map((x) => x.mes).join(' ') });
        return '{"messages":["当然看见啦。"]}';
    };
    p.stage(p.main, '…');
    await p.send(p.main);
    assert.equal(captured.length, 1);
    const { quietPrompt, history } = captured[0];
    oneComment(quietPrompt);
    assert.match(quietPrompt, /取消点赞了 沈潜/);
    assert.doesNotMatch(quietPrompt, / 点赞了 沈潜/);
    assert.match(quietPrompt, /阿黎 的朋友圈.*新开的小店.*要不要一起去/);
    assert.doesNotMatch(history, /要不要一起去/);
    assert.doesNotMatch(history, /鲨鱼短裤/);
    assert.doesNotMatch(conversationContext(p, p.main), /鲨鱼短裤|要不要一起去|取消点赞了/);
});
test('切换分支或删除原帖时隐藏评论，恢复原帖后重新可见，不接受失效动态', () => {
    const { p, ctx, photo } = setup();
    p.social('comment', '穿上鲨鱼短裤再拍一张', photo);
    const raw = ctx.chat[0].mes;
    ctx.chat[0].mes = '另一个分支';
    p.sync();
    assert.equal(p.social('comment', '过期了', photo), false);
    assert.doesNotMatch(conversationContext(p, p.main), /鲨鱼短裤|过期了/);
    ctx.chat[0].mes = raw;
    p.sync();
    oneComment(conversationContext(p, p.main));
    ctx.chatId = 'two';
    assert.equal(p.social('comment', '误操作', photo), false);
});
test('私聊发布的纯照片朋友圈也能接收评论，旧记录指向原图且不传媒体链接', async () => {
    const { p, ctx } = setup();
    ctx.generateQuietPrompt = async () =>
        JSON.stringify({ messages: ['[图片] 走廊里的自拍'], moment: { image: 'last' } });
    p.stage(p.main, '自拍发个朋友圈');
    await p.send(p.main);
    const post = Array.from(p.timeline.moments.values()).at(-1);
    assert.ok(post.photoId);
    p.social('comment', '这张好看', post);
    p.attach();
    assert.match(conversationContext(p, p.main), /沈潜 的朋友圈.*\[照片\].*这张好看/);
});
test('未确认气泡没有额外按钮及提示行，仍留在可长按的草稿区，动态详情不展示生图入口', () => {
    const { ctx, p } = setup();
    p.stage(p.main, '…');
    const html = dialogue({ p, who: p.main }, '');
    assert.match(html, /data-msg="draft-0"/);
    assert.doesNotMatch(html, /仅自己可见|待发|unsent|data-act="undo"/);
    assert.equal(p.history(p.main).length, 0);
    for (const app of ['xhs', 'weibo']) {
        const post = { type: app, from: 'momo', title: '早上好', text: '听见有人在敲门', image: '提示词不可见' };
        ctx.chat.push({ name: p.main, mes: '<!--JJPHONE ' + JSON.stringify(post) + '-->', send_date: app });
        p.sync();
        const ui = new AppUI({ p, route: app });
        ui.id = p.world.catalog(app)[0].id;
        const detail = ui.render();
        assert.match(detail, /data-post-art/);
        assert.doesNotMatch(detail, /用画室生成配图|w-gen|w-wdraw|提示词不可见/);
    }
});

test('自定义 API 与酒馆档案读取相同的互动，评论不独立调用模型', async (t) => {
    const { ctx, p, photo } = setup();
    ctx.getRequestHeaders = () => ({ 'Content-Type': 'application/json' });
    const requests = [];
    t.mock.method(globalThis, 'fetch', async (_url, options) => {
        requests.push(JSON.parse(options.body));
        return Response.json({ choices: [{ message: { content: '{"messages":["我看到啦。"]}' } }] });
    });
    saveApi(p, { mode: 'custom', noKey: true, url: 'https://example.test/v1', model: 'mini' });
    p.social('comment', '穿上鲨鱼短裤再拍一张', photo);
    p.stage(p.main, '…');
    assert.equal(requests.length, 0);
    await p.send(p.main);
    assert.equal(requests.length, 1);
    oneComment(requests[0].messages.map((m) => m.content).join('\n'));
});
