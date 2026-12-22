// All app records are scoped to the owner and story branch by project().
// Model input is data only. In particular it cannot inject a URL, action or player purchase.
import { money, dollars } from './messages.js';
import { returned } from './ledger.js';
import { deliveryFields } from './delivery.js';
import { momentRef } from './moments.js';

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
    ['美团外卖', 'food'],
    ['京东', 'shop'],
    ['天猫', 'shop'],
    ['笔记', 'xhs'],
    ['小红书笔记', 'xhs'],
    ['博文', 'weibo'],
    ['饿了么', 'food'],
]);
const text = (value, n) => (typeof value === 'string' ? value.trim().slice(0, n) : '');
export const price = (n) => (n ? '¥' + dollars(n).replace(/\.00$/, '') : '价格待定');
export function orderGroup({ status }) {
    if (returned(status) || /取消|关闭|退款|退货|售后/.test(status)) return 'closed';
    if (/待付款|未付款|等待付款/.test(status)) return 'pay';
    if (/待收货|待签收|待取件|待自提/.test(status)) return 'moving';
    if (/已完成$|交易成功|已收货|已送达|已签收|已取件|已自提|待评价/.test(status)) return 'done';
    if (/待发货|等待发货|备货|备餐|待配送|待取餐|未发货|等待卖家发货|待揽收|等待配送|等待骑手/.test(status)) return 'new';
    if (/配送|发货|揽收|运输|在途|派送|出库|已取餐|已寄出|已发出|驿站|快递柜/.test(status)) return 'moving';
    return 'new';
}
export const orderFinished = (e) =>
    returned(e.status) || orderGroup(e) === 'done' || ['交易关闭', '订单关闭'].includes(e.status);
// Delivery ends logistics, but a refund may still follow. Once the money
// has been returned, stale progress must never charge the order again.
export function canUpdateOrder(current, next) {
    if (returned(current.status) || ['交易关闭', '订单关闭'].includes(current.status)) return false;
    const afterSale = /退款|退货|售后/;
    if (orderGroup(current) === 'done' || afterSale.test(current.status)) return afterSale.test(next.status);
    return true;
}
export const isNotice = (e) =>
    e.source && isApp(e.app) && (['post', 'product', 'order', 'trend'].includes(e.kind) || e.reaction);
export function parseApp(d, owner, from, time = '', fixedApp = '') {
    if (!fixedApp && ['hot', '热搜', '微博热搜', 'trend'].includes(d.type)) {
        // A visible list is one screen, not a request for a feed per topic.
        const entries = Array.isArray(d.titles) ? d.titles : [d.topic || d.title || d.text];
        const titles = entries
            .map((t) => text(t, 64).replace(/[#＃]/g, '').trim())
            .filter((t) => t.length >= 2 && t.length <= 34 && !/[<>{}\[\]"]|https?:/i.test(t));
        if (!titles.length) return;
        return {
            kind: 'trend', app: 'weibo', from: '微博热搜', owner, time, title: titles[0], text: '',
            ...(Array.isArray(d.titles) ? { titles } : {}),
        };
    }
    const app = aliases.get(text(fixedApp || d.app || d.platform || d.type, 32).toLowerCase());
    if (!app) return;
    const store = text(d.store, 40);
    const title = text(d.title || d.item, 80);
    const body = text(d.text || d.body || d.content || d.caption, 1000);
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
    const query = text(d.photoQuery, 120);
    if (/^[a-z]{2,24}(?: [a-z]{2,24}){0,3}$/i.test(query)) base.photoQuery = query.toLowerCase();
    if (!market(app)) {
        if (d.subject === 'text' || d.coverType === 'text') base.coverType = 'text';
        if (!from) return;
        const post = { ...base, kind: 'post' };
        if (!fixedApp && app === 'weibo') {
            const topic = text(d.topic, 64).replace(/[#＃]/g, '').trim();
            if (topic && !/[<>{}\[\]]/.test(topic)) post.topic = topic;
        }
        if (!fixedApp) {
            if (Number.isSafeInteger(d.likes) && d.likes >= 0) post.likes = d.likes;
            for (const key of ['commentCount', 'saves', 'reposts'])
                if (Number.isSafeInteger(d[key]) && d[key] >= 0) post[key] = d[key];
            if (Array.isArray(d.comments)) post.discussion = d.comments;
        }
        return post;
    }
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
        ...(app === 'food' && status ? deliveryFields(d, body) : {}),
        orderKey: status ? text(d.order, 64) : '',
    };
}

export const appRules = `以下对象都按上面的注释格式逐条写。玩家刷到的内容加 "notify":false，来信、发布、收到的分享和订单进展可正常提醒。按实际出现的内容逐条同步，不额外编推荐，不公开私聊。
美团 {"type":"food","from":"发起人","store":"店名","title":"餐品","price":32,"text":"规格"}，淘宝用 shop。只分享商品不加 status，确已下单才加。recipient 填实际收餐人或收件人，自己点给自己也写清楚。已有订单进展用 {"type":"food","order":"原订单编号","status":"配送中"}，沿用原 type 和编号，不再新建。
只有角色把笔记、博文、商品或订单转发到微信时，才在同一条记录加 "share":true 和 "sender":"转发人姓名"。from 仍写原作者或下单人。手机会生成卡片，不要再写一条相同的 msg。只浏览、当面展示或提到链接时都不加 share。`;

// A small built-in shelf allows offline browsing. Nothing here enters the story
// until the player orders or explicitly shares an item.
const shelf = {
    food: [
        ['南巷茶楼', '鲜虾饺皇 · 早茶拼盘', 3200, '虾饺四只、烧卖两只、热豆浆一杯', 'basket'],
        ['十三巷面馆', '招牌溏心蛋拌面', 2390, '手工宽面 · 半熟蛋 · 辣度可选', 'noodles'],
        ['青禾轻食', '牛油果田园沙拉', 2980, '牛油果、鹰嘴豆和时蔬，油醋汁另装', 'kitchen'],
        ['晨光小馆', '煎蛋吐司早餐', 1680, '全麦厚吐司配现煎鸡蛋和烤土豆', 'breakfast'],
        ['风麦烘焙', '现烤杂粮欧包', 1590, '全麦面粉和燕麦片，约 230 克', 'bread'],
        ['稻米食堂', '照烧鸡腿温泉蛋饭', 2680, '炙烤鸡腿、溏心蛋、西兰花，配小份味噌汤', 'rice'],
        ['慢半拍咖啡', '海盐焦糖拿铁', 1800, '现磨双份浓缩，海盐奶盖，可备注冰量和甜度', 'coffee'],
        ['晴日甜品', '草莓鲜奶油切块', 2280, '新鲜草莓、轻盈奶油、原味戚风', 'cake'],
    ],
    shop: [
        ['光影照相馆', '入门高清数码单反相机 含标准变焦镜头', 239900, '黑色机身 · 18–55 mm 套机', 'camera'],
        ['橘子汽水美妆', '低饱和大地色多色眼影盘 哑光细闪', 8900, '日常通勤配色 · 附双头眼影刷', 'palette'],
        ['日常衣舍', '纯棉宽松圆领短袖 T 恤 多色可选', 4990, '亲肤棉质 · 宽松版型 · S 至 XL', 'clothes'],
        ['月光实验室', '保湿护肤旅行套装 洁面精华乳霜', 12900, '洁面 50 ml · 精华 15 ml · 乳霜 30 ml', 'skincare'],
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
// The app keeps its own state. Never replay personal social actions through
// the ordinary history after their one-turn snapshot has been delivered.
export const personalSocial = (e) =>
    (e.kind === 'moment' && e.from === e.owner) ||
    (e.kind === 'comment' && e.author === e.owner) ||
    ((e.app === 'xhs' || e.app === 'weibo') &&
        (e.kind === 'activity' || (e.kind === 'post' && e.from === e.owner)));

export function socialRound(timeline, me) {
    const ids = new Set(),
        active = new Set(),
        excerpts = new Set(),
        rows = [],
        changes = new Set(),
        targets = new Map(),
        refs = new Map();
    for (const e of timeline.stream) {
        if (!e.nextSocial || e.owner !== me || e.from !== me) continue;
        if (e.target) targets.set(e.target, null);
        if (e.parent) targets.set(e.parent, null);
    }
    if (targets.size)
        for (const e of timeline.stream) {
            if (targets.has(e.id) && e.owner === me && (e.op === 'comment' || e.kind === 'comment'))
                targets.set(e.id, e);
        }
    // Resolve toggles from newest to oldest, then restore the interaction order.
    for (let i = timeline.stream.length - 1; i >= 0; i--) {
        const e = timeline.stream[i];
        if (!e.nextSocial || e.owner !== me || (e.from !== me && !e.characterReply) || e.recalled) continue;
        ids.add(e.id);
        if (e.kind === 'msg' && ['xhs', 'weibo'].includes(e.share?.app)) {
            rows.unshift(me + ' 向 ' + e.to + ' 转发了 ' + JSON.stringify(e.text));
            active.add(e.id);
            continue;
        }
        if (e.kind === 'like' || (e.kind === 'comment' && e.author !== me)) {
            const post = timeline.moments.get(e.post);
            if (!post || post.from === me) continue;
            if (e.kind === 'like') {
                if (changes.has(e.post)) continue;
                changes.add(e.post);
            }
            const target = post.from + ' 的朋友圈' + (e.postLabel ? '（' + e.postLabel + '）' : '');
            const parent = targets.get(e.parent);
            const reply = parent?.post === post.id
                ? ' 回复 @' + parent.from + ' 的评论 ' + JSON.stringify(parent.text)
                : '';
            const ref = e.kind === 'comment' ? momentRef(post) : '';
            if (ref) refs.set(ref, post.id);
            rows.unshift(
                (ref ? ref + ' ' : '') + e.from +
                    (e.kind === 'comment'
                        ? ' 在 ' + target + (reply || ' 下评论了') + ' ' + JSON.stringify(e.text)
                        : (e.on ? ' 点赞了 ' : ' 取消点赞了 ') + target),
            );
            active.add(e.id);
            continue;
        }
        if (e.kind === 'moment' || e.kind === 'comment') {
            const moment = e.kind === 'moment' ? e : timeline.moments.get(e.post);
            if (!moment || moment.from !== me) continue;
            const ref = momentRef(moment);
            refs.set(ref, moment.id);
            active.add(e.id);
            if (e.kind === 'moment')
                rows.unshift(
                    '朋友圈 ' +
                        ref +
                        ' ' +
                        e.from +
                        ' 发布 ' +
                        JSON.stringify(e.text) +
                        (e.media ? ' [照片]' : ''),
                );
            else {
                const parent = targets.get(e.parent);
                const to =
                    parent?.post === moment.id
                        ? ' 回复 @' + parent.from + ' 的评论 ' + JSON.stringify(parent.text)
                        : ' 评论';
                rows.unshift(
                    '朋友圈 ' +
                        ref +
                        ' ' +
                        (moment.nextSocial ? '' : JSON.stringify(moment.text) + ' ') +
                        e.from +
                        to +
                        ' ' +
                        JSON.stringify(e.text),
                );
            }
            continue;
        }
        const name = apps[e.app],
            who = e.from;
        if (['like', 'follow', 'heart', 'save'].includes(e.op)) {
            const key = JSON.stringify([e.app, e.op, e.op === 'follow' ? e.author : e.target || e.post]);
            if (changes.has(key)) continue;
            changes.add(key);
        }
        const post = e.kind === 'post' ? e : timeline.appItems.get(e.post);
        if (!post) continue;
        const subject = e.subject || post.title || post.text.slice(0, 90);
        const title = post.from + '的「' + subject + '」';
        const target = targets.get(e.target || e.parent);
        const quote =
            target && target.post === e.post
                ? '@' + target.from + ' 的评论 ' + JSON.stringify(target.text.slice(0, 100))
                : '';
        let body;
        if (e.kind === 'post') {
            const original = e.repost && timeline.appItems.get(e.repost);
            const action = original ? '转发了 @' + original.from + ' 的微博 ' : '发布 ';
            body = action + JSON.stringify([e.title, e.text, e.media ? '[配图]' : ''].filter(Boolean).join(' '));
            if (original?.text && !e.text.includes(original.text))
                body += ' · 原帖 ' + JSON.stringify(original.text.slice(0, 160));
        } else if (e.op === 'save') body = (e.on ? '收藏了' : '取消收藏了') + title;
        else if (e.op === 'follow') body = (e.on ? '关注了' : '取消关注了') + ' @' + post.from;
        else if (e.op === 'like') body = (e.on ? '点赞了' : '取消点赞了') + title;
        else if (e.op === 'heart')
            body = '在' + title + '下' + (e.on ? '点赞了' : '取消点赞了') + (quote || '一条评论');
        else if (e.op === 'comment') {
            body =
                '在' +
                title +
                '下' +
                (e.replyTo ? '回复 ' + (quote || '@' + e.replyTo) : '评论') +
                ' ' +
                JSON.stringify(e.text);
        }
        if (body) {
            if (who === me) active.add(e.id);
            if (who === me && e.kind !== 'post' && !excerpts.has(post.id) && post.from !== me) {
                excerpts.add(post.id);
                if (e.op === 'follow') body += '（来自「' + subject + '」）';
                if (post.text && post.title && post.title !== post.text)
                    body += ' · 原帖 ' + JSON.stringify(post.text.slice(0, 160));
            }
            rows.unshift(name + ' ' + who + body);
        }
    }
    if (!rows.length) return null;
    const details = rows.join('\n').replace(/<!--[\s\S]*?(?:-->|$)|<[^>]*>|data:[^\s]+;base64,\S+/gi, '');
    return {
        ids,
        active,
        refs,
        text: '\n【刚刚发生的社交动态】\n' + details + '\n【社交动态结束】',
    };
}

export function appLine(e, read) {
    if (e.background || e.kind === 'cart' || personalSocial(e)) return '';
    const name = apps[e.app];
    const unread = e.source && !e.silent && !read.has(e.id) ? '（未查看）' : '';
    if (e.kind === 'trend') return '微博热搜 #' + e.title + '#';
    if (e.activityOnly) return e.from + ' 更新了' + name;
    if (e.kind === 'post')
        return (
            e.from +
            ' 在' +
            name +
            '发布 ' +
            JSON.stringify([e.title, e.text, e.media ? '[配图]' : ''].filter(Boolean).join(' ')) +
            unread
        );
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
            (e.recipient && e.source ? ' 收件人 ' + e.recipient : '') +
            (e.rider && e.source ? ' 骑手 ' + e.rider : '') +
            (e.estimate?.eta && e.source ? ' 预计送达 ' + e.estimate.eta : '') +
            (e.estimate?.minutes && e.source ? ' 配送用时约 ' + e.estimate.minutes + ' 分钟' : '') +
            (e.payment === 'wallet'
                ? returned(e.status) ? '（已退回微信钱包）' : '（微信钱包已支付）'
                : '') +
            ' order=' +
            (e.orderKey || e.id) +
            (e.text ? ' ' + JSON.stringify(e.text) : '') +
            unread
        );
    return '';
}
export function appContext(e, who, me) {
    if (!isApp(e.app) || e.owner !== me || e.privateOrder || e.background || personalSocial(e)) return false;
    if (e.kind === 'order') return e.from === who || e.recipient === who;
    if (e.kind === 'product') return false;
    return [e.from, e.author].includes(who) || e.from === me;
}
