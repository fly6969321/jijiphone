// All app records are scoped to the owner and story branch by project().
// Model input is data only. In particular it cannot inject a URL, action or player purchase.
import { money, dollars } from './messages.js';

export const apps = { xhs: '小红书', weibo: '微博', food: '外卖', shop: '购物' };
export const isApp = (a) => Object.hasOwn(apps, a);
export const market = (a) => a === 'food' || a === 'shop';
const aliases = new Map([
    ...Object.keys(apps).flatMap((a) => [
        [a, a],
        [apps[a], a],
    ]),
    ['xiaohongshu', 'xhs'],
    ['delivery', 'food'],
    ['shopping', 'shop'],
    ['淘宝', 'shop'],
    ['美团', 'food'],
    ['饿了么', 'food'],
]);
const text = (value, n) => (typeof value === 'string' ? value.trim().slice(0, n) : '');
export const price = (n) => (n ? '¥' + dollars(n).replace(/\.00$/, '') : '价格待定');
export const isNotice = (e) => e.source && isApp(e.app) && ['post', 'product', 'order'].includes(e.kind);
export function parseApp(d, owner, from, time = '', fixedApp = '') {
    const app = aliases.get(fixedApp || d.app || d.type);
    if (!app) return;
    const store = text(d.store, 40);
    const title = text(d.title || d.item, 80);
    const body = text(d.text || d.body, 1000);
    const note = text(d.image || d.photo || d.description, 450);
    if (
        !(body || title || (!fixedApp && market(app) && text(d.order, 64) && text(d.status, 24))) ||
        /<!--|<\/?(script|iframe|style)\b/i.test(body + title + note)
    )
        return;
    const base = {
        app,
        owner,
        from,
        time,
        title,
        text: body,
        note: /^(https?:|data:|\/)/i.test(note) ? '' : note,
    };
    if (!market(app)) return from ? { ...base, kind: 'post' } : null;
    const cents = money(
        String(d.price ?? '')
            .trim()
            .replace(/^[¥￥]/, '')
            .replace(/元$/, ''),
    );
    // A recommendation from a refresh must never become an order.
    const status = fixedApp ? '' : text(d.status, 24);
    if (fixedApp && (!cents || !(store || from))) return;
    return {
        ...base,
        kind: status ? 'order' : 'product',
        store: store || from,
        from: from || store,
        title: title || body.slice(0, 48),
        cents,
        status,
        orderKey: status ? text(d.order, 64) : '',
    };
}

export const appRules = `仅在本轮实际出现玩家可见的小红书笔记、微博、外卖或商品与订单时，也按同一注释格式附上数据，不重复已展示的记录。单纯提及应用无需添加。
小红书 xhs、微博 weibo 用 {"type":"xhs","from":"作者","title":"标题","text":"原文","image":"可选画面描述"}。
外卖 food、购物 shop 用 {"type":"food","from":"发起人或商家","store":"店名","title":"餐品或商品","price":32,"text":"详情"}。确已下单才加 status（已接单、配送中、已送达等），更新已有订单时带上原 order 编号。勿替玩家下单。公开动态不泄漏私聊，订单仅相关人知情。`;

// A small built-in shelf allows offline browsing. Nothing here enters the story
// until the player orders or explicitly shares an item.
const shelf = {
    food: [
        ['南巷茶楼', '鲜虾饺皇 · 早茶拼盘', 3200, '虾饺四只、烧卖两只、热豆浆一杯', 'basket'],
        ['稻米食堂', '照烧鸡腿温泉蛋饭', 2680, '炙烤鸡腿、溏心蛋、西兰花，配小份味噌汤', 'rice'],
        ['慢半拍咖啡', '海盐焦糖拿铁', 1800, '现磨双份浓缩，海盐奶盖，可备注冰量和甜度', 'coffee'],
        ['晴日甜品', '草莓鲜奶油切块', 2280, '新鲜草莓、轻盈奶油、原味戚风', 'cake'],
    ],
    shop: [
        ['白昼研究所', '奶油色头戴式耳机', 23900, '无线双模 · 可折叠收纳', 'headphones'],
        ['山野行记', '帆布单肩托特包', 6900, '燕麦白 · 加厚帆布 · 内置拉链口袋', 'bag'],
        ['晚安商店', '蘑菇床头灯', 11800, '暖杏色 · 触控三档调光', 'lamp'],
        ['纸上花园', '蓝色布面手账本', 3600, 'A5 · 方格内页 · 附书签带', 'book'],
    ],
};
export function localItems(app, owner) {
    return (shelf[app] || []).map(([store, title, cents, detail, art]) => ({
        app,
        kind: 'product',
        owner,
        id: app + '-' + art,
        from: store,
        store,
        title,
        cents,
        text: detail,
        art,
        at: 'start',
        local: true,
    }));
}
export function appLine(e, read) {
    if (e.background || e.kind === 'cart' || ['save', 'follow'].includes(e.op)) return '';
    const name = apps[e.app];
    const unread = e.source && !read.has(e.id) ? '（未查看）' : '';
    if (e.kind === 'post')
        return (
            e.from +
            ' 在' +
            name +
            '发布 ' +
            JSON.stringify([e.title, e.text, e.media ? '[配图]' : ''].filter(Boolean).join(' ')) +
            unread
        );
    if (e.kind === 'activity') {
        const op = e.op === 'like' ? (e.on ? '点赞' : '取消点赞') : '评论';
        return (
            name +
            ' ' +
            e.from +
            op +
            e.author +
            '的「' +
            e.subject +
            '」' +
            (e.replyTo ? ' 回复 @' + e.replyTo + ' ' : '') +
            (e.text ? JSON.stringify(e.text) : '')
        );
    }
    if (e.kind === 'product') return name + ' 推荐 ' + e.store + '「' + e.title + '」' + price(e.cents) + unread;
    if (e.kind === 'order')
        return (
            name +
            '订单 ' +
            e.from +
            ' ' +
            e.store +
            ' ' +
            e.title +
            ' ' +
            (e.cents ? price(e.cents) : '') +
            ' ' +
            e.status +
            ' order=' +
            (e.orderKey || e.id) +
            (e.text ? ' ' + JSON.stringify(e.text) : '') +
            unread
        );
    return '';
}
export function appContext(e, who, me) {
    if (!isApp(e.app) || e.owner !== me || e.background) return false;
    if (e.kind === 'order') return e.from === who || e.recipient === who;
    if (e.kind === 'product') return false;
    return [e.from, e.author].includes(who) || e.from === me;
}
