import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Phone } from '../phone.js';
import { AppUI } from '../world-view.js';
import { orderGroup } from '../world.js';
import { setOpening, wallet } from '../wallet.js';
import { view } from '../views.js';
import { conversationContext } from '../context.js';

const tag = (items) => '<!--JJPHONE ' + JSON.stringify(items) + '-->';
const row = (date, items) => ({
    name: '沈砚',
    is_user: false,
    send_date: date,
    mes: '码头灯亮了。' + tag(items),
});
const msg = (text) => ({ type: 'msg', from: '角色', text });
function fixture() {
    const ctx = {
        chatId: 'one',
        chatMetadata: { scenario: '河岸' },
        extensionSettings: {},
        name1: '小迟',
        name2: '沈砚',
        chat: [
            row('first', [
                msg('重置前的私信'),
                { type: 'weibo', from: '南风', text: '晚霞' },
                { type: 'moment', from: '南风', text: '晴天' },
                { type: 'music', title: '落日' },
                { type: 'app', app: '日历', title: '音乐会' },
            ]),
        ],
        generateQuietPrompt: async () => JSON.stringify({ messages: ['新回复'] }),
    };
    const p = new Phone(() => ctx);
    p.setup({ autoSocial: false, onlinePhotos: false, wall: 2 });
    const w = p.world;
    const place = (app = 'food', qty = 1) => {
        const id = app === 'food' ? 'food-noodles' : 'shop-palette';
        for (let n = 0; n < qty; n++) assert.ok(w.adjust(app, id, 1));
        return w.checkout(app, w.cart(app).signature, p.main, '东门 <A>', '放前台', 'wallet');
    };
    const open = (route, id = '') => {
        const v = { p, route, paint() {}, tools: { sheet: (name, html) => (v.sheet = html) } };
        const ui = (v.apps = new AppUI(v));
        ui.enter(id);
        ui.tab = 'orders';
        return ui;
    };
    return { p, w, ctx, place, open };
}

test('重置只清空本聊天手机资料，包括其他人设与分支，保留正文、全局设置、提示词和表情库', async () => {
    const { p, w, ctx, place } = fixture();
    const source = structuredClone(ctx.chat);
    p.setup({
        onlineRules: { chat: '用方言' },
        stickers: [{ format: 'sticker', note: '晚安', media: '/user/files/jjphone-night.gif' }],
    });
    const settings = structuredClone(ctx.extensionSettings);
    const unrelated = { chatId: 'two', chatMetadata: {}, chat: [row('other', msg('另一个存档'))] };
    const active = { chatId: ctx.chatId, chat: ctx.chat, chatMetadata: ctx.chatMetadata };
    Object.assign(ctx, unrelated);
    p.attach();
    p.stage(p.main, '其他存档的草稿');
    const before = structuredClone(unrelated);
    Object.assign(ctx, active);
    p.attach();
    p.profile('南风', true).muted = true;
    p.addContact('阿元');
    p.stage(p.main, '确认过的消息');
    await p.send(p.main);
    p.stage(p.main, '旧草稿');
    p.db.stars.push(p.history(p.main)[0].id);
    setOpening(p, '500');
    assert.ok(place());
    w.adjust('shop', 'shop-camera', 1);
    ctx.name1 = '旧人设';
    p.attach();
    p.stage(p.main, '另一人设的草稿');
    setOpening(p, '60');
    ctx.name1 = '小迟';
    p.attach();
    let persisted;
    ctx.saveMetadata = () => {
        persisted = structuredClone(ctx.chatMetadata.jijiIPhone);
    };
    ctx.saveMetadataDebounced = () => assert.fail('重置优先立即保存');
    const token = p.serial;
    assert.ok(p.restart(token));
    assert.equal(p.restart(token), false);
    assert.deepEqual(persisted, p.db);
    delete ctx.saveMetadataDebounced;
    assert.deepEqual(ctx.chat, source);
    assert.equal(ctx.chatMetadata.scenario, '河岸');
    assert.deepEqual(ctx.extensionSettings, settings);
    assert.equal(p.prefs.onlineRules.chat, '用方言');
    assert.equal(p.prefs.stickers[0].note, '晚安');
    assert.equal(p.db.stickers, undefined);
    assert.equal(p.db.onlineRules, undefined);
    assert.deepEqual(p.contacts(), [p.main]);
    assert.deepEqual(p.db.profiles, []);
    assert.equal(wallet(p).balance, 0);
    assert.equal(w.cart('shop').count, 0);
    assert.equal(w.orders('food').length, 0);
    assert.deepEqual(p.unbox(), []);
    assert.deepEqual(p.timeline.stream, []);
    assert.doesNotMatch(JSON.stringify(ctx.chatMetadata), /旧草稿|重置前的私信|另一人设的草稿|东门|确认过的消息/);
    assert.doesNotMatch(conversationContext(p, p.main), /旧草稿|重置前的私信|另一人设的草稿|确认过的消息/);
    ctx.name1 = '旧人设';
    p.attach();
    assert.equal(p.timeline.stream.length, 0);
    assert.equal(wallet(p).balance, 0);
    assert.equal(p.draft(p.main).queue.length, 0);
    assert.deepEqual(unrelated, before);
    Object.assign(ctx, unrelated, { name1: '小迟' });
    p.attach();
    assert.equal(p.history(p.main)[0].text, '另一个存档');
    assert.equal(p.draft(p.main).queue[0], '其他存档的草稿');
});

test('重置后刷新、切换已有回复、回看旧楼层都不恢复旧手机，原楼层能立即发消息，新楼正常接收', async () => {
    const { p, ctx } = fixture();
    const first = ctx.chat[0];
    first.swipes = [first.mes, '他发来微信：“第二条旧来信”' + tag(msg('旧回复'))];
    first.swipe_info = [{ send_date: 'first' }, { send_date: 'swiped' }];
    ctx.chat.push({ name: '小迟', is_user: true, send_date: 'user', mes: '我给沈砚发了微信：“来接我。”' });
    p.sync();
    assert.ok(p.restart(p.serial));
    ctx.chatMetadata = JSON.parse(JSON.stringify(ctx.chatMetadata));
    p.attach();
    assert.deepEqual(p.timeline.stream, []);
    assert.ok(p.stage(p.main, '重置后马上发信'));
    await p.send(p.main);
    p.attach();
    assert.deepEqual(
        p.history(p.main).map((e) => e.text),
        ['重置后马上发信', '新回复'],
    );
    first.mes = first.swipes[1];
    first.send_date = 'swiped';
    p.sync();
    assert.doesNotMatch(JSON.stringify(p.timeline.stream), /旧回复|旧来信|来接我/);
    ctx.chat.push(row('new', msg('新的来信')));
    p.sync(2, true);
    assert.equal(p.history(p.main).at(-1).text, '新的来信');
    assert.ok(p.restart(p.serial));
    first.mes = first.swipes[0];
    first.send_date = 'first';
    p.attach();
    assert.deepEqual(p.timeline.stream, []);
});

test('人设已切换、回复生成中、切换角色卡和过期确认都不能执行清空', () => {
    const { ctx, p } = fixture();
    assert.match(view({ p, route: 'me' }), /重置当前小手机/);
    const serial = p.serial;
    p.sessionOwner = p.main;
    assert.doesNotMatch(view({ p, route: 'me' }), /resetPhone/);
    assert.equal(p.restart(serial), false);
    p.sessionOwner = p.me;
    p.generating = true;
    assert.equal(p.restart(serial), false);
    p.generating = false;
    p.pending = {};
    assert.equal(p.restart(serial), false);
    p.pending = null;
    ctx.chatId = 'two';
    assert.equal(p.restart(serial), false);
    p.attach();
    assert.equal(p.restart(serial), false);
    assert.ok(p.timeline.stream.length);
});

test('美团和淘宝详情分开呈现，配送只作示意，订单状态和支付金额来自原始记录', () => {
    const { ctx, p, open, place } = fixture();
    setOpening(p, '200');
    const food = place(),
        shop = place('shop');
    const before = open('food', food).render();
    assert.match(before, /等待商家接单/);
    assert.doesNotMatch(before, /确认收货/);
    assert.match(before, /预计 .*送达/);
    assert.match(open('shop', shop).render(), /等待卖家发货/);
    ctx.chat.push(
        row('later', [
            { type: 'food', order: food, status: '配送中', text: '正在过桥' },
            { type: 'shop', order: shop, status: '运输中', text: '离开分拨中心', price: 1 },
        ]),
    );
    p.sync();
    const f = open('food', food);
    const html = f.render();
    assert.match(html, /配送路线示意/);
    assert.match(html, /正在过桥/);
    assert.match(html, /东门 &lt;A&gt;/);
    assert.match(html, /确认收货/);
    assert.doesNotMatch(html, /od-parcel|<A>/);
    const s = open('shop', shop);
    assert.match(s.render(), /od-parcel/);
    assert.match(s.render(), /离开分拨中心/);
    assert.match(s.render(), /89\.00/);
    assert.doesNotMatch(s.render(), /od-map/);
    s.act('w-orderProgress', shop);
    assert.match(s.v.sheet, /运输中.*已下单/s);
    assert.equal(wallet(p).balance, 8710);
});

test('订单列表按真实状态筛选，支付、备餐和退款中的订单不能直接确认收货', () => {
    const { ctx, p, w, open } = fixture();
    ctx.chat.push(
        row(
            'other',
            ['待付款', '待发货', '已发货', '已签收', '退款中', '已退款'].map((status, i) => ({
                type: 'shop',
                title: '宝贝' + i,
                store: '商家',
                status,
            })),
        ),
    );
    p.sync();
    const ui = open('shop');
    assert.equal((ui.render().match(/class="od-panel w-order/g) || []).length, 6);
    for (const [filter, n] of [
        ['pay', 1],
        ['new', 1],
        ['moving', 1],
        ['done', 1],
        ['closed', 2],
    ]) {
        ui.act('w-orderFilter', filter);
        assert.equal((ui.render().match(/class="od-panel w-order/g) || []).length, n);
    }
    for (const status of ['待付款', '待发货', '商家已接单', '备餐中', '退款中', '已签收', '已取消']) {
        assert.ok(!w.orderActions({ status }).includes('确认收货'));
    }
    assert.equal(orderGroup({ status: '等待卖家发货' }), 'new');
    assert.equal(orderGroup({ status: '骑手已取餐' }), 'moving');
    assert.deepEqual(w.orderActions({ status: '派送中' }), ['确认收货']);
});

test('再次购买只加购物车，保留原有商品和数量，超限或缺货整单不添加，不扣余额', () => {
    const { p, w, place } = fixture();
    setOpening(p, '400');
    w.adjust('shop', 'shop-book', 1);
    const id = place('shop', 2);
    assert.equal(w.repeatOrder('shop', id), false);
    assert.ok(w.update('shop', id, '取消订单'));
    const current = w.orders('shop')[0].id;
    w.adjust('shop', 'shop-palette', 1);
    assert.ok(w.repeatOrder('shop', current));
    assert.equal(w.cart('shop').count, 4);
    assert.equal(w.orders('shop').length, 1);
    assert.equal(wallet(p).balance, 40000);
    assert.equal(w.repeatOrder('food', current), false);
    const before = w.cart('shop');
    p.record([w.event('shop', 'cart', { product: 'shop-palette', qty: 98 })]);
    const full = w.cart('shop');
    assert.ok(full.count > before.count);
    assert.equal(w.repeatOrder('shop', current), false);
    assert.deepEqual(w.cart('shop'), full);
});

const noodles = { type: 'food', from: '角色', title: '鲜虾云吞面', store: '粤式茶餐厅', status: '已下单' };
test('微信语音里的外卖时间以发信时刻为准，列表、详情和进度一致，状态变化不重置倒计时', () => {
    const { p, ctx, open, w } = fixture();
    ctx.chat.push(
        row('today', [
            { ...noodles, time: '10:02' },
            {
                ...msg('[语音] 我在去棚里的路上。外卖给你点了云吞面，还有二十分钟到，听见门铃再开门。'),
                time: '10:05',
            },
        ]),
    );
    p.sync();
    const order = w.orders('food')[0].id;
    const list = open('food').render();
    assert.match(list, /预计 10:25 送达/);
    assert.match(list, /还需 20 分钟/);
    const name = list.match(/骑手 .师傅/)[0];
    assert.ok(!conversationContext(p, p.main).includes(name));
    ctx.chat.push(row('moving', { type: 'food', order, status: '配送中', time: '10:13' }));
    p.attach();
    const ui = open('food', order);
    ui.act('w-orderProgress', order);
    for (const html of [ui.render(), ui.v.sheet, open('food').render()]) {
        assert.match(html, /预计 10:25 送达/);
        assert.match(html, /还需 12 分钟/);
        assert.ok(html.includes(name));
    }
    ctx.chat.push(row('late', { ...msg('还在等呢'), time: '10:27' }));
    p.sync();
    assert.match(open('food', order).render(), /已到预计时间/);
    assert.equal(w.orders('food')[0].status, '配送中');
    ctx.chat.push(row('done', { type: 'food', order, status: '已送达', time: '10:28' }));
    p.sync();
    const done = open('food', order).render();
    assert.doesNotMatch(done, /od-eta|还需/);
    assert.match(done, /配送骑手/);
    assert.ok(done.includes(name.slice(3)));
});

test('订单给出的姓名和预计时刻优先，跨午夜继续计时，改派后使用新信息', () => {
    const { p, ctx, open, w } = fixture();
    const add = (clock, items) => {
        const item = row(clock, items);
        item.mes = '【时间】2026年12月' + clock + '\n' + item.mes;
        ctx.chat.push(item);
        p.sync();
    };
    add('14日 23:55', [{ ...noodles, status: '配送中', rider: '刘明', eta: '00:15' }, msg('外卖还有十分钟到')]);
    const order = w.orders('food')[0].id;
    add('15日 00:05', msg('等会儿'));
    const original = open('food', order).render();
    assert.match(original, /骑手 刘明/);
    assert.match(original, /预计 00:15 送达/);
    assert.match(original, /还需 10 分钟/);
    add('15日 00:09', { type: 'food', order, status: '骑手已取餐', courier: '小徐', minutes: 12 });
    const updated = open('food', order).render();
    assert.match(updated, /骑手 小徐/);
    assert.match(updated, /预计 00:21 送达/);
    add('15日 00:11', { type: 'food', order, status: '已取消' });
    assert.doesNotMatch(open('food', order).render(), /od-eta|骑手 小徐/);
});

test('正文提到的外卖和微信同轮下单都能带出估时，消息原文不变', async () => {
    const { p, ctx, open, w } = fixture();
    const item = row('order', { ...noodles, time: '11:00' });
    item.mes = '外卖骑手张师傅还有十五分钟送到。' + item.mes;
    ctx.chat.push(item);
    p.sync();
    const first = open('food').render();
    assert.match(first, /骑手 张师傅/);
    assert.match(first, /预计 11:15 送达/);
    const reply = '我给你点了外卖，半小时后送达。';
    ctx.generateQuietPrompt = async () =>
        JSON.stringify({ messages: [reply], apps: [{ ...noodles, title: '糖水', status: '等待骑手接单' }] });
    p.stage(p.main, '再给我买个糖水吧');
    await p.send(p.main);
    assert.equal(p.history(p.main).at(-1).text, reply);
    const second = open('food', w.orders('food')[0].id).render();
    assert.match(second, /预计 11:30 送达/);
    assert.match(second, /等待骑手接单/);
    assert.doesNotMatch(second, /骑手 .师傅/);
});

test('不把人物行程、其他人发的消息和多笔外卖混在一起，也不给自提、未付款和淘宝显示配送信息', () => {
    const { p, ctx, w, open } = fixture();
    ctx.chat.push(
        row('travel', [
            noodles,
            msg('外卖已经点好了，我还有十分钟到。'),
            { ...msg('外卖还有五分钟到。'), from: '小黄' },
        ]),
        row('more', [noodles, { ...noodles, title: '茶' }, msg('外卖还有十五分钟到。')]),
        row('other', [
            { ...noodles, type: 'shop', rider: '陈师傅', minutes: 5 },
            { ...noodles, status: '待自提' },
            { ...noodles, status: '待付款' },
        ]),
    );
    p.sync();
    for (const e of w.orders('food')) {
        assert.equal(e.estimate, undefined);
        if (['待自提', '待付款'].includes(e.status)) assert.doesNotMatch(open('food', e.id).render(), /od-eta/);
    }
    assert.doesNotMatch(open('shop').render(), /od-eta|陈师傅/);
});

test('AI 同轮补齐姓名和用时，隐藏思考与代码示例不算配送信息，也不追加模型调用', async () => {
    const { ctx, p, open, w } = fixture();
    ctx.chat.push({
        name: p.main,
        send_date: 'lunch',
        mes: '【时间】2026年12月14日 12:08\n' +
            '<think>外卖骑手徐师傅还有三分钟到。</think>\n' +
            '<!-- 外卖还有十五分钟到。 -->' +
            tag({ ...noodles, rider: '<a>姓名</a>', minutes: -1 }),
    });
    p.sync();
    const original = w.orders('food')[0];
    assert.equal(original.estimate, undefined);
    assert.equal(original.rider, undefined);
    assert.match(open('food', original.id).render(), /预计 12:\d\d 送达/);
    let count = 0;
    ctx.generateQuietPrompt = async ({ quietPrompt }) => {
        count++;
        assert.doesNotMatch(quietPrompt, /估算 minutes|apps 数组|photoQuery/);
        return JSON.stringify({
            messages: ['点好了。'],
            apps: [{ ...noodles, status: '配送中', title: '烧麦', rider: '赵小海', minutes: 26 }],
        });
    };
    p.stage(p.main, '帮我点个外卖');
    await p.send(p.main);
    const id = w.orders('food')[0].id;
    p.attach();
    const html = open('food', id).render();
    assert.match(html, /预计 12:34 送达/);
    assert.match(html, /还需 26 分钟/);
    assert.match(html, /骑手 赵小海/);
    assert.equal(count, 1);
});
