import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Phone } from '../phone.js';
import { ChatTools } from '../chat-tools.js';
import { cardHtml } from '../chat-view.js';
import { asMessage } from '../messages.js';
import { appShare, musicShare, readShare, shareSource, sharedItem, songIndex } from '../shares.js';
import { setOpening, wallet, walletView, walletAction } from '../wallet.js';
import { conversationContext } from '../context.js';

const row = (item) => ({
    name: '沈砚',
    mes: '手机亮了。<!--JJPHONE ' + JSON.stringify(item) + '-->',
    send_date: 'later',
});
function setup() {
    const calls = [];
    const c = {
        chatId: 't',
        extensionSettings: {},
        chatMetadata: {},
        name1: '姜柠',
        name2: '沈砚',
        chat: [{ name: '沈砚', send_date: 't1', mes: '今天出门了。' }],
        generateQuietPrompt: async ({ quietPrompt }) => {
            calls.push(quietPrompt);
            return JSON.stringify(c.reply || { messages: ['好'] });
        },
    };
    const p = new Phone(() => c);
    p.setup({ onlinePhotos: false, autoSocial: false });
    const w = p.world;
    const fill = (app) => {
        assert.ok(w.adjust(app, app === 'food' ? 'food-noodles' : 'shop-palette', 1));
        return w.cart(app).signature;
    };
    return { c, p, w, fill, calls };
}

test('旧版外卖、购物分享能识别原订单，重名或失效不误跳，普通对话保持原样', async () => {
    const { p, w, fill } = setup();
    const examples = {
        shop: '【购物】橘子汽水美妆 · 低饱和大地色多色眼影盘 哑光细闪 ×1 · 姜柠 · ¥89 · 已下单',
        food: '【外卖】十三巷面馆 · 招牌溏心蛋拌面 ×1 · 姜柠 · ¥23.90 · 已下单',
    };
    const ids = {};
    for (const [app, text] of Object.entries(examples)) {
        ids[app] = w.checkout(app, fill(app), p.me);
        assert.ok(p.stage(p.main, text));
    }
    await p.send(p.main);
    p.attach();
    for (const [app, text] of Object.entries(examples)) {
        const e = p.history(p.main).find((e) => e.text === text);
        assert.equal(readShare(e, w).ref, ids[app]);
        const html = cardHtml(e, e.id, { p });
        assert.ok(html.includes('wx-share wx-' + app));
        assert.ok(html.includes(app === 'shop' ? '¥89' : '¥23.90'));
        w.checkout(app, fill(app), p.me);
        const duplicate = readShare(e, w);
        assert.equal(duplicate.ref, undefined);
        assert.equal(duplicate.kind, 'order');
        assert.equal(duplicate.status, '已下单');
        assert.equal(shareSource(w, duplicate), undefined);
    }
    assert.equal(readShare({ text: '【外卖】想吃点什么？' }, w), undefined);
    assert.match(cardHtml({ text: '【微博】小满 · <b>早安</b>' }, 'old', { p }), /&lt;b&gt;早安/);
    assert.equal(readShare({ text: '【小红书】小满 · 今天的雨' }, w).app, 'xhs');
    assert.equal(readShare({ text: '[音乐] 《晚风》 · 海岸线' }, w).app, 'music');
    assert.equal(wallet(p).spent, 0);
});

test('五款应用的卡片保留到发送和重载，模型只收到可读文字，撤回移除引用', async () => {
    const { p, w, calls } = setup();
    w.publish('weibo', '', '这里要排队。');
    w.publish('xhs', '今天去码头', '太阳落山了。');
    const items = [
        appShare(w.find('food', 'food-noodles')),
        appShare(w.find('shop', 'shop-palette')),
        appShare(w.catalog('xhs')[0]),
        appShare(w.catalog('weibo')[0]),
        musicShare({ title: '晚风', artist: '海岸线', id: 17, cover: 'https://example.org/' }),
    ];
    for (const item of items) {
        assert.ok(p.stage(p.main, item));
        assert.match(cardHtml(item, 'draft-0', { p }), /wx-share/);
    }
    await p.send(p.main);
    p.attach();
    const sent = p.history(p.main).filter((e) => e.format === 'share');
    assert.deepEqual(
        sent.map((e) => e.share),
        items.map((e) => e.share),
    );
    for (const e of sent) {
        assert.equal(asMessage(p.main, e), e.text);
        assert.match(cardHtml(e, e.id, { p }), /wx-share/);
        if (e.share.ref) assert.equal(shareSource(w, e.share).id, e.share.ref);
    }
    assert.equal(calls.length, 1);
    assert.doesNotMatch(calls[0], /example\.org|trackId|food-noodles|shop-palette/);
    assert.match(calls[0], /晚风/);
    assert.ok(p.change(p.main, sent[0].id, 'recall'));
    const recalled = p.timeline.messages.get(sent[0].id);
    assert.equal(recalled.share, undefined);
    assert.equal(readShare(recalled, w), undefined);
});

test('本地歌曲不保存临时链接，线上歌曲按编号定位，同名曲目不串台', () => {
    const local = musicShare({ title: '夜', artist: '旅人', id: 'file-1', local: 'blob:local' });
    const online = musicShare({ title: '夜', artist: '旅人', id: 42, cover: 'https://example.org/' });
    const player = {
        queue: [
            { id: 9, title: '夜', artist: '旅人' },
            { local: 'blob:x', title: '夜', artist: '旅人' },
            { id: 42, title: '夜', artist: '旅人' },
        ],
    };
    assert.doesNotMatch(JSON.stringify([local, online]), /blob:|https:|file-1/);
    assert.equal(songIndex(player, local.share), 1);
    assert.equal(songIndex(player, online.share), 2);
    assert.equal(songIndex({ queue: [] }, local.share), -1);
});

test('角色可以单独转发卡片，未分享的动态留在应用，模型写的支付字段不扣钱包', async () => {
    const { p, w, c } = setup();
    setOpening(p, '50');
    c.reply = {
        messages: [],
        apps: [
            {
                type: 'food',
                share: true,
                title: '小饼干',
                store: '巷尾',
                price: 12,
                status: '已下单',
                payment: 'wallet',
            },
            { type: 'xhs', title: '午后', text: '刚出炉。' },
        ],
    };
    p.stage(p.main, '发我看看');
    await p.send(p.main);
    const replies = p.history(p.main).filter((e) => e.from === p.main);
    assert.equal(replies.length, 1);
    const order = w.orders('food')[0];
    assert.equal(replies[0].share.ref, order.id);
    assert.equal(order.silent, true);
    assert.equal(w.catalog('xhs').length, 1);
    assert.equal(wallet(p).balance, 5000);
    c.reply = { messages: [], apps: [{ type: 'invalid', share: true, title: '无效' }] };
    p.stage(p.main, '还有吗');
    await p.send(p.main);
    assert.equal(p.draft(p.main).queue.length, 1);
    assert.equal(p.history(p.main).length, 2);
});

test('语音条不显示转文字胶囊，长按可查看或收起已有文字，未听状态不变', () => {
    const { p } = setup();
    const e = { format: 'voice', note: '我在楼下。', seconds: 5, to: p.me, from: p.main };
    const v = { p, who: p.main, transcripts: new Set() };
    p.draft(p.main).queue.push(e);
    const menu = (id) => {
        let body;
        ChatTools.prototype.menu.call(
            {
                p,
                v,
                msg: () => e,
                sheet: (_, html) => {
                    body = html;
                },
            },
            id,
        );
        return body;
    };
    assert.doesNotMatch(cardHtml(e, 'a', v), /transcript|转文字|我在楼下/);
    assert.match(menu('a'), /转文字/);
    assert.match(menu('draft-0'), /转文字/);
    v.transcripts.add('a');
    assert.match(menu('a'), /收起文字/);
    assert.match(cardHtml(e, 'a', v), /unplayed.*我在楼下/s);
    v.transcripts.add(e);
    assert.match(cardHtml(e, 'draft-0', v), /我在楼下/);
    p.draft(p.main).queue[0] = { ...e, note: '另一条语音' };
    assert.doesNotMatch(cardHtml(p.draft(p.main).queue[0], 'draft-0', v), /另一条语音/);
    e.note = '';
    assert.doesNotMatch(menu('a'), /转文字|收起文字/);
});

test('两款应用可选不同收件人，钱包按分扣款，重复提交、刷新及取消不重复记账', () => {
    const { p, w, fill } = setup();
    assert.ok(setOpening(p, '150'));
    const cart = fill('food');
    const food = w.checkout('food', cart, p.main, '门口', '别按门铃', 'wallet');
    assert.ok(food);
    assert.equal(w.checkout('food', cart, p.main, '门口', '', 'wallet'), false);
    assert.equal(wallet(p).balance, 12610);
    const shop = w.checkout('shop', fill('shop'), '南风', '学校', '', 'wallet');
    assert.ok(shop);
    p.attach();
    assert.deepEqual(
        w.orders('food').map((x) => x.recipient),
        [p.main],
    );
    assert.equal(w.orders('shop')[0].recipient, '南风');
    assert.match(conversationContext(p, p.main), /微信钱包已支付.*别按门铃/);
    assert.doesNotMatch(conversationContext(p, '路人'), /别按门铃|学校/);
    assert.equal(wallet(p).spent, 11290);
    assert.equal(wallet(p).balance, 3710);
    assert.deepEqual(
        wallet(p).rows.map((e) => e.id),
        [shop, food],
    );
    assert.match(walletView({ p, route: 'bills' }, ''), /wallet-order/);
    let opened;
    const v = { apps: {}, go: (...args) => (opened = args) };
    walletAction({ p, v }, 'wallet-order', shop);
    assert.deepEqual(opened, ['shop', shop]);
    assert.equal(v.apps.returnLink, shop);
    assert.ok(w.update('shop', shop, '取消订单'));
    assert.equal(w.update('shop', shop, '取消订单'), false);
    p.attach();
    assert.equal(wallet(p).income, 0);
    assert.equal(wallet(p).balance, 12610);
    assert.equal(wallet(p).rows.length, 2);
    assert.match(walletView({ p, route: 'bills', billFilter: 'refund' }, ''), /已退款/);
    assert.equal(sharedItem(w, 'shop', shop).status, '已取消');
    assert.match(conversationContext(p, '南风'), /已取消（已退回微信钱包）/);
});

test('付款时重新校验购物车及余额，失败保留购物车，普通下单不扣款', () => {
    const { p, w, fill } = setup();
    setOpening(p, '89.00');
    const cart = fill('shop');
    setOpening(p, '88.99');
    assert.equal(w.checkout('shop', cart, p.me, '', '', 'wallet'), false);
    assert.equal(w.cart('shop').count, 1);
    assert.equal(w.orders('shop').length, 0);
    setOpening(p, '200');
    const current = fill('shop');
    assert.equal(w.checkout('shop', cart, p.me, '', '', 'wallet'), false);
    assert.ok(w.checkout('shop', current, '同桌'));
    assert.equal(wallet(p).balance, 20000);
    assert.equal(wallet(p).rows.length, 0);
    setOpening(p, '23.90');
    assert.ok(w.checkout('food', fill('food'), p.me, '', '', 'wallet'));
    assert.equal(wallet(p).balance, 0);
});

test('正文更新进度和退款沿用原单，重抽或切换分支后钱包跟随剧情恢复', () => {
    const { p, c, w, fill } = setup();
    setOpening(p, '100');
    const order = w.checkout('shop', fill('shop'), p.main, '学校', '前台', 'wallet');
    const progress = { type: 'shop', order, status: '已发货', price: 1, text: '快递已揽收' };
    c.chat.push(row(progress));
    p.sync(1, true);
    assert.equal(sharedItem(w, 'shop', order).status, '已发货');
    assert.equal(wallet(p).balance, 1100);
    assert.equal(wallet(p).rows.length, 1);
    c.chat.push(row({ ...progress, status: '已退款' }));
    p.sync(2, true);
    assert.equal(wallet(p).balance, 10000);
    assert.equal(wallet(p).rows[0].receipt, 'refund');
    c.chat.pop();
    p.refresh();
    assert.equal(wallet(p).balance, 1100);
    const original = c.chat[0].mes;
    c.chat[0].mes = '换了一条路。';
    p.refresh();
    assert.equal(wallet(p).rows.length, 0);
    assert.equal(wallet(p).balance, 10000);
    c.chat[0].mes = original;
    p.refresh();
    assert.equal(wallet(p).balance, 1100);
});

test('正文转发保留原作者和微信发送人，只提醒一次，浏览不发消息，改写楼层同步清除', () => {
    const { p, c, w } = setup();
    const alerts = [];
    p.notify = (name, item) => {
        if (name === 'incoming') alerts.push(item);
    };
    c.chat.push(
        row([
            {
                type: 'xhs',
                from: '异乡人',
                title: '海边的夜',
                text: '晚上七点灯塔亮了',
                share: true,
                sender: '角色',
            },
            {
                type: 'weibo',
                from: '码头时刻表',
                text: '末班船推迟十分钟',
                notify: false,
                share: true,
                sender: '角色',
            },
            { type: 'shop', from: '角色', title: '雨伞', price: 19, notify: false },
            { type: 'food', from: '角色', title: '拌面', price: 23.9, status: '已下单', share: true },
            { type: 'msg', from: '角色', text: '[音乐] 《夜》 · 旅人' },
        ]),
    );
    p.sync(1, true);
    assert.deepEqual(
        p.history(p.main).map((e) => readShare(e, w)?.app),
        ['xhs', 'food', 'music'],
    );
    const first = p.history(p.main)[0];
    assert.equal(first.share.by, '异乡人');
    assert.equal(shareSource(w, first.share).text, '晚上七点灯塔亮了');
    assert.equal(w.orders('food').length, 1);
    assert.deepEqual(
        alerts.map((e) => e.kind),
        ['msg', 'msg', 'msg'],
    );
    assert.equal(
        p.timeline.stream.some((e) => e.kind === 'song'),
        false,
    );
    assert.equal(wallet(p).rows.length, 0);
    p.attach();
    assert.equal(p.history(p.main).length, 3);
    c.chat[1].mes = '换了话题。';
    p.sync();
    assert.equal(p.history(p.main).length, 0);
    assert.equal(shareSource(w, first.share), undefined);
});
