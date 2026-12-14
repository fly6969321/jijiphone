import test from 'node:test';
import assert from 'node:assert/strict';
import { Phone } from '../phone.js';
import { AppUI } from '../world-view.js';
import { statusClock, calendarLabel } from '../scene-clock.js';
import { portrait } from '../social.js';
import { avatar } from '../art.js';
import { readBatch } from '../feed.js';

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
test('动态一次取足六条，丢弃标题壳、冒名、重复正文和缺评论条目，只补缺口', async () => {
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
    assert.equal(ids.length, 6);
    assert.equal(prompts.length, 2);
    assert.match(prompts[0].prompt, /恰好 6 条/);
    assert.match(prompts[1].prompt, /恰好 3 条/);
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
    assert.equal(prompts.length, 2);
    ui.id = post.id;
    assert.match(ui.render(), /回复 @夏夏/);
    assert.match(ui.render(), /w-op/);
});
test('截断保留完整对象，补齐无进展时停止，手动接续只请求剩余条数，切聊天清除', async () => {
    const { p, w, ctx } = world();
    const part = JSON.stringify(many(0, 3)).slice(0, -1) + ',{"from":"A","text":"a }';
    assert.equal(readBatch(part).length, 3);
    let n = 0;
    ctx.generateRaw = async () => (++n === 1 ? part : JSON.stringify(many(3, 1)));
    await w.generate('weibo');
    assert.equal(n, 3);
    assert.equal(w.catalog('weibo').length, 0);
    ctx.generateRaw = async ({ prompt }) => {
        assert.match(prompt, /恰好 2 条/);
        return JSON.stringify(many(4, 2));
    };
    await w.generate('weibo');
    assert.equal(w.catalog('weibo').length, 6);
    ctx.chatId = 'other';
    ctx.chatMetadata = {};
    p.attach();
    assert.equal(w.catalog('weibo').length, 0);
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
