import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Phone } from '../phone.js';
import { preview } from '../messages.js';
import { cardHtml, quoteBody } from '../chat-view.js';
import { conversationContext } from '../context.js';
import { saveApi } from '../api.js';

const note = { type: 'xhs', from: '阿晏', title: '晚霞', text: '下班去海边', image: '镜头朝向码头' };
const sixPosts = (item) =>
    Array.from({ length: 6 }, (_, i) => ({
        ...item,
        text: item.text + i,
        likes: 12 + i,
        comments: [
            { from: '小秋', text: '明天还去吗？', likes: 3 },
            { from: item.from, text: '明天不一定有空。', replyTo: '小秋', likes: 1 },
        ],
    }));
const food = { type: 'food', from: '阿晏', title: '鲜虾粥', store: '长街小铺', price: '18.50' };
const marker = (data) => '<!--JJPHONE ' + JSON.stringify(data) + '-->';
const row = (events, date = 'now') => ({
    name: '阿晏',
    is_user: false,
    mes: '灯亮了。' + marker(events),
    send_date: date,
});
function setup(events = []) {
    const tips = [],
        calls = [];
    const c = {
        name1: '小迟',
        name2: '阿晏',
        chat: [row(events)],
        chatId: 'c',
        chatMetadata: {},
        extensionSettings: {},
        generateRaw: async (a) => {
            calls.push(a);
            return '[]';
        },
    };
    const p = new Phone(
        () => c,
        (...args) => tips.push(args),
    );
    function story() {
        const tmp = structuredClone(c.chat);
        p.intercept(tmp, 16000, 'normal');
        return tmp.map((x) => x.mes).join('\n');
    }
    return { c, p, w: p.world, tips, calls, story };
}

test('四个应用只读取对应通知，打开与回看不生成，借用的手机只读', () => {
    const { c, p, w, tips, calls } = setup();
    c.chat.push(
        row(
            [
                note,
                { ...note, type: '微博' },
                food,
                { ...food, type: 'shop', status: '已发货' },
                { type: 'borrow', owner: '阿晏' },
                { type: 'weibo', owner: '阿晏', from: '小吴', text: '只在他那边' },
            ],
            'new',
        ),
    );
    p.sync(1, true);
    p.sync(1, true);
    assert.deepEqual(
        p.unbox().map((e) => e.app),
        ['xhs', 'weibo', 'food', 'shop'],
    );
    assert.equal(tips.filter(([t]) => t === 'incoming').length, 5);
    p.seen(w.catalog('xhs'));
    assert.equal(p.unbox().length, 3);
    assert.equal(w.orders('food').length, 0);
    assert.equal(w.orders('shop').length, 1);
    p.switchDevice();
    assert.deepEqual(
        w.catalog('weibo').map((x) => x.text),
        ['只在他那边'],
    );
    assert.equal(w.catalog('food').length, 0);
    assert.equal(w.publish('weibo', '', '代发'), false);
    assert.equal(w.act('weibo', w.catalog('weibo')[0].id, 'like'), false);
    assert.equal(calls.length, 0);
});

test('点赞、评论和上传图文跨刷新保留，来源楼层重抽后隔离，切回恢复', () => {
    const { c, p, w, story } = setup(note);
    const post = w.catalog('xhs')[0],
        original = c.chat[0].mes;
    assert.ok(w.act('xhs', post.id, 'like'));
    assert.ok(w.act('xhs', post.id, 'comment', '海边等我'));
    assert.ok(w.act('xhs', post.id, 'save'));
    assert.ok(w.act('xhs', post.id, 'follow'));
    assert.ok(w.publish('weibo', '', '记录晚霞', '/user/files/jjphone-123.jpg'));
    p.attach();
    assert.ok(w.state(post).saved && w.state(post).liked && w.state(post).followed);
    assert.equal(w.state(post).comments.length, 1);
    assert.match(story(), /小红书.*点赞/);
    assert.match(story(), /评论.*海边等我/);
    assert.match(story(), /微博.*记录晚霞/);
    assert.doesNotMatch(story(), /镜头朝向|jjphone-|JJPHONE/);
    assert.equal(w.act('weibo', post.id, 'like'), false);
    c.chat[0].mes = '改写';
    p.sync();
    assert.equal(w.catalog('xhs').length, 0);
    assert.doesNotMatch(story(), /海边等我/);
    c.chat[0].mes = original;
    p.sync();
    assert.equal(w.state(post).comments.length, 1);
});

test('购物车分开计价，结算检查购物车变动，只向正文写入已确认订单，不能重复结算', () => {
    const { p, w, story } = setup(food);
    const id = w.catalog('food')[0].id;
    assert.ok(w.adjust('food', id, 1));
    const first = w.cart('food');
    assert.equal(first.total, 1850);
    assert.ok(w.adjust('food', id, 1));
    assert.ok(w.adjust('shop', 'shop-lamp', 1));
    assert.equal(w.cart('food').total, 3700);
    assert.equal(w.cart('shop').count, 1);
    assert.doesNotMatch(story(), /已下单|蘑菇|购物车/);
    assert.equal(w.checkout('food', first.signature), false);
    const signature = w.cart('food').signature;
    const order = w.checkout('food', signature, '阿晏', '门口', '不要葱');
    assert.ok(order);
    assert.equal(w.checkout('food', signature), false);
    p.attach();
    assert.equal(w.cart('shop').count, 1);
    assert.equal(w.cart('food').total, 0);
    assert.match(story(), /粥 ×2.*¥37.*已下单.*门口.*不要葱/);
    assert.match(conversationContext(p, '阿晏'), /不要葱/);
    assert.doesNotMatch(conversationContext(p, '路人'), /不要葱/);
    assert.equal(w.update('food', order, '确认收货'), false);
    assert.ok(w.update('food', order, '取消订单'));
    assert.equal(w.update('food', order, '取消订单'), false);
    assert.deepEqual(
        w.orders('food').map((x) => x.status),
        ['已取消'],
    );
});

test('正文更新同一订单，保持原商品与金额，支持确认收货', () => {
    const { p, c, w } = setup({ ...food, status: '已接单' });
    const order = w.orders('food')[0];
    c.chat.push(row({ type: 'food', order: order.id, status: '配送中' }, 'second'));
    p.sync(1, true);
    const [active] = w.orders('food');
    assert.equal(w.orders('food').length, 1);
    assert.equal(active.title, order.title);
    assert.equal(active.cents, order.cents);
    assert.equal(active.status, '配送中');
    assert.ok(w.update('food', active.id, '确认收货'));
    assert.deepEqual(
        w.orders('food').map((x) => x.status),
        ['已收货'],
    );
});

test('刷新与评论用选中的手机档案，推荐不注入正文，禁止代替玩家和自动下单', async () => {
    const { p, c, w, calls, story } = setup({ type: 'msg', from: '小吴', text: '别人的微信' });
    c.extensionSettings.connectionManager = {
        profiles: [{ mode: 'cc', api: 'custom', id: 'test', model: 'large' }],
    };
    const requests = [];
    const replies = [
        [
            { from: '小迟', text: '代替玩家' },
            ...sixPosts({
                from: '小吴',
                title: '新动态',
                text: '一起去早茶',
                media: 'https://invalid.example',
                image: 'https://invalid.example',
            }),
        ],
        [{ from: '阿晏', text: '可以，多带一份' }],
        [
            { store: '茶楼', title: '新品', price: '8.80', status: '已付款' },
            { store: '店铺', title: '无效', price: '-1' },
        ],
    ];
    c.ConnectionManagerRequestService = {
        sendRequest: async (...args) => {
            requests.push(args);
            return { content: JSON.stringify(replies.shift()) };
        },
    };
    saveApi(p, { mode: 'profile', profile: 'test', override: 'mini' });
    await w.generate('weibo', '早茶');
    assert.equal(w.catalog('weibo').length, 6);
    const post = w.catalog('weibo')[0];
    assert.ok(!post.media && !post.note);
    assert.doesNotMatch(story(), /新动态|一起去早茶/);
    assert.ok(w.act('weibo', post.id, 'comment', '带几份？'));
    await w.generate('weibo', '', post.id);
    await w.generate('shop');
    assert.match(story(), /可以，多带一份/);
    assert.equal(w.orders('shop').length, 0);
    assert.equal(w.catalog('shop').filter((x) => !x.local).length, 1);
    assert.equal(calls.length, 0);
    assert.equal(requests.length, 3);
    for (const [id, messages, , opts, override] of requests) {
        assert.equal(id, 'test');
        assert.equal(override.model, 'mini');
        assert.equal(opts.includePreset, false);
        assert.doesNotMatch(JSON.stringify(messages), /别人的微信|扮演指定的微信联系人|JJPHONE/);
    }
    assert.match(JSON.stringify(requests[1][1]), /带几份/);
});

test('主模型刷新不生成正文，防止双击，切换聊天后丢弃旧回复', async () => {
    const { w, p, c } = setup(note);
    let finish,
        n = 0;
    c.generateRaw = () => {
        n++;
        return new Promise((ok) => (finish = ok));
    };
    const job = w.generate('weibo');
    await w.generate('weibo');
    assert.equal(n, 1);
    c.chatMetadata = {};
    c.chatId = 'other';
    c.chat = [row([])];
    p.attach();
    finish(JSON.stringify([note]));
    await job;
    assert.equal(w.catalog('weibo').length, 0);
    assert.equal(p.pending, null);
    c.generateRaw = async () => 'bad json';
    await w.generate('weibo');
    assert.equal(p.db.turns.length, 0);
    c.generateRaw = async () => JSON.stringify(sixPosts(note));
    await w.generate('weibo');
    assert.equal(w.catalog('weibo').length, 6);
    assert.equal(c.chat.length, 1);
});

test('微信同一轮的分享和外卖直接进入应用，不再请求模型', async () => {
    const { p, c, w, calls, story } = setup();
    let count = 0;
    c.generateQuietPrompt = async ({ quietPrompt }) => {
        count++;
        assert.match(quietPrompt, /apps/);
        return JSON.stringify({
            messages: ['给你点好了'],
            apps: [{ ...food, status: '已接单', from: '小迟' }, note],
        });
    };
    p.stage('阿晏', '想吃外卖');
    await p.send('阿晏');
    assert.equal(count, 1);
    assert.equal(calls.length, 0);
    assert.equal(w.orders('food')[0].from, '阿晏');
    assert.equal(w.catalog('xhs').length, 1);
    assert.match(story(), /鲜虾粥/);
});

test('照片描述不出现在气泡、摘要或引用，联动动态自动调用画室并复用同一任务', async (t) => {
    const { p, w } = setup([note, { type: 'photo', from: '阿晏', text: '绝不显示的描述' }]);
    const [e] = p.history('阿晏');
    const src = '/user/files/jjphone-333.png';
    assert.equal(preview(e, p.me), '[图片]');
    assert.doesNotMatch(cardHtml({ ...e, media: src }, e.id, { p }) + quoteBody(p, e.id), /绝不显示/);
    let calls = 0;
    globalThis.__sdgDebug = {
        generateImage: async (d) => {
            calls++;
            assert.equal(d, note.image);
            return { image: src };
        },
    };
    t.after(() => delete globalThis.__sdgDebug);
    const post = w.catalog('xhs')[0];
    p.prefs.autoDraw = true;
    p.studio.automatic([post]);
    assert.ok(p.studio.jobs.has(post.id));
    await p.studio.draw(post.id);
    assert.equal(calls, 1);
    assert.equal(w.catalog('xhs')[0].media, src);
});

test('四个通知直达各自详情，图片描述不渲染到界面，抓取的内容只作为文本', async () => {
    const { AppUI } = await import('../world-view.js');
    const { p, w } = setup([
        note,
        { ...note, type: '微博', text: '<b>原文</b>' },
        food,
        { ...food, type: 'shop', status: '待发货' },
    ]);
    const v = { p };
    const ui = new AppUI(v);
    for (const event of p.unbox()) {
        v.route = event.app;
        ui.enter(event.id);
        const detail = ui.render();
        assert.doesNotMatch(detail, /镜头朝向码头|<b>原文<\/b>/);
        assert.match(detail, /晚霞|鲜虾粥/);
        ui.enter();
        assert.match(ui.render(), /w-nav/);
    }
    assert.equal(w.orders('food').length, 0);
});

test('删除来源楼层时后续购物订单和操作一起隐藏，恢复后回到原订单', () => {
    const { c, p, w } = setup(food);
    const original = c.chat[0].mes;
    c.chat.push(row([], 'later'));
    p.sync();
    assert.ok(w.adjust('food', w.catalog('food')[0].id, 1));
    const id = w.checkout('food', w.cart('food').signature);
    assert.ok(w.update('food', id, '取消订单'));
    c.chat[0].mes = '没有推荐餐品';
    p.sync();
    assert.equal(w.orders('food').length, 0);
    c.chat[0].mes = original;
    p.sync();
    assert.equal(w.orders('food')[0].status, '已取消');
});
