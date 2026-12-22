import test from 'node:test';
import assert from 'node:assert/strict';
import { Phone } from '../phone.js';
import { scenePage, view } from '../views.js';
import { sceneLine } from '../story-scenes.js';
import { parseEvents } from '../engine.js';

function setup() {
    const ctx = { name1: '小迟', name2: '阿晴', chatId: 'room', extensionSettings: {}, chatMetadata: {}, chat: [] };
    const p = new Phone(() => ctx);
    const add = (s, ...events) => {
        ctx.chat.push({ mes: s + (events.length ? '<!--JJPHONE ' + JSON.stringify(events) + '-->' : ''),
            name: p.main, send_date: String(ctx.chat.length) });
        p.sync();
    };
    return { ctx, p, add, render: (route, fields) => view({ p, route, ...fields }) };
}

test('微博、笔记、热搜、外卖、商品、论坛、豆瓣、邮件、信息和群聊共用剧情来源，正文展示不消费未读', () => {
    const { p, render, add } = setup();
    const comments = [{ from: '南风', text: '明天一起去', likes: 23 },
        { from: '作者', text: '好啊', replyTo: '南风', likes: 4 }];
    const post = { from: '小星', text: '花市真美', title: '今日随拍', image: '一杯咖啡', likes: 133, comments };
    const list = [
        { type: 'weibo', ...post, reposts: 11 },
        { type: 'xhs', ...post, saves: 34 },
        { type: 'hot', titles: ['春风送暖', '城市花市'] },
        { type: 'food', store: '一品茶', title: '茉莉奶绿', status: '配送中', price: 18, rider: '小路', eta: '18:00' },
        { type: 'shop', store: '一间店', title: '小茶杯', price: 11.5 },
        { type: 'forum', board: '水区', ...post },
        { type: 'douban', board: '同城', ...post },
        { type: 'mail', from: '老师', title: '迎新日', text: '今天出发', files: ['通知单.pdf'] },
        { type: '信息', from: '10086', text: '流量提醒' },
        { type: 'group', title: '上班群', from: '主任', text: '开会啦', member: true },
    ];
    add('他看向手机。', ...list);
    const before = p.unbox().map((e) => e.id);
    const pages = p.timeline.scenes;
    assert.equal(pages.length, 10);
    const html = pages.map((page) => scenePage(p, page));
    assert.deepEqual(p.unbox().map((e) => e.id), before);
    assert.deepEqual(p.db.read, []);
    for (const page of html) assert.doesNotMatch(page, /textarea|groupSend|w-like|w-reply|w-refresh|w-order|w-add|w-load/);
    for (const [i, app] of ['weibo', 'xhs'].entries()) {
        for (const page of [html[i], render(app, { readerId: pages[i].id })]) {
            assert.match(page, /小星/);
            assert.match(page, /赞 133/);
            assert.match(page, /评论 2/);
            assert.match(page, /南风[^]*明天一起去[^]*23[^]*作者[^]*回复 @南风[^]*好啊/);
            assert.equal(page.match(/class="av"/g).length, 3);
            assert.match(page, /reader-picture/);
        }
    }
    assert.match(html[0], /转发 11/);
    assert.match(html[1], /收藏 34/);
    assert.match(html[2], /春风送暖[^]*城市花市/);
    assert.match(html[3], /配送中[^]*茉莉奶绿[^]*小路[^]*18:00/);
    assert.match(html[4], /小茶杯[^]*11\.5/);
    assert.match(html[5], /水区[^]*明天一起去/);
    assert.match(html[6], /同城[^]*明天一起去/);
    assert.match(html[7], /老师[^]*今天出发[^]*通知单.pdf/);
    assert.match(html[8], /10086[^]*流量提醒/);
    assert.match(html[9], /主任[^]*开会啦/);
    assert.match(render('weibo'), /今日随拍[^]*微博热搜榜/);
    assert.match(render('moments'), /data-act="publish"/);
    assert.match(render('chat', { who: p.main, panel: 'plus' }), /data-act="m-chat"/);
    assert.deepEqual(p.db.turns, []);
});

test('按应用与来源楼层覆盖，微博不顶掉热搜，普通正文不清屏，换分支或删除还原，不改旧楼画面', () => {
    const { p, add, render, ctx } = setup();
    const note = (title) => ({ type: 'weibo', title, text: '图文', from: '小星' });
    add('热搜榜。', { type: 'hot', titles: ['旧榜首'] });
    add('微博正文。', note('旧微博'), { type: 'xhs', title: '旧笔记', from: '甲' });
    const id = p.timeline.currentPages.get('weibo')[0].id;
    add('他走出了门。');
    assert.match(render('weibo'), /旧微博[^]*微博热搜榜/);
    add('微博更新。', note('新微博甲'), note('新微博乙'));
    p.attach();
    assert.doesNotMatch(render('weibo'), /旧微博/);
    assert.match(render('weibo'), /新微博甲[^]*新微博乙/);
    assert.ok(!p.unbox().find((e) => e.id === id));
    assert.match(render('xhs'), /旧笔记/);
    assert.match(scenePage(p, p.timeline.scenes.find((s) => s.id === id)), /旧微博/);
    assert.equal(p.timeline.currentPages.get('hot')[0].event.title, '旧榜首');
    ctx.chat.pop();
    p.sync();
    assert.match(render('weibo'), /旧微博/);
    assert.doesNotMatch(render('weibo'), /新微博/);
    assert.deepEqual(p.db.turns, []);
});

test('不用额外生成也能识别明确的群聊和榜单。引语不重复进私聊，未发生的事件不造内容', () => {
    const read = (mes) => parseEvents({ mes, name: '阿晴' }, '小迟', '阿晴');
    const group = '微信群「天台」里，小雨发来消息：“今天有空吗？”';
    const events = read(group);
    assert.equal(events.length, 1);
    assert.equal(events[0].channel, '微信群');
    assert.equal(events[0].text, '今天有空吗？');
    assert.equal(read(group + '<!--JJPHONE {"type":"group","from":"小雨","title":"天台","text":"今天有空吗？"}-->').length, 1);
    assert.deepEqual(read('热搜榜：#春日游园#、#花市开张#。')[0].titles, ['春日游园', '花市开张']);
    assert.deepEqual(read('她打算看热搜榜，想起上次的群聊。'), []);
    assert.deepEqual(read('他拿起了手机。'), []);
});

test('同一类场景按正文短句定位，避免在提及、计划或前一段插屏', () => {
    const lines = ['她打算看微博。','她停下脚步。','他点开微博。','随后点开热搜榜。'].map((text) => ({ text }));
    assert.equal(sceneLine(lines, { app: 'weibo' }, new Map()), lines[2]);
    assert.equal(sceneLine(lines, { app: 'weibo', kind: 'trend' }, new Map()), lines[3]);
    assert.equal(sceneLine(lines, { channel: '微信群', anchor: '停下脚步' }, new Map()), lines[1]);
});
