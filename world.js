// All app records are scoped to the owner and story branch by project().
// Model input is data only. In particular it cannot inject a URL, action or player purchase.
import { money, dollars } from './messages.js';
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
export const isNotice = (e) =>
    e.source && isApp(e.app) && (['post', 'product', 'order', 'trend'].includes(e.kind) || e.reaction);
export function parseApp(d, owner, from, time = '', fixedApp = '') {
    if (!fixedApp && ['hot', '热搜', '微博热搜', 'trend'].includes(d.type)) {
        const title = text(d.topic || d.title || d.text, 64)
            .replace(/[#＃]/g, '')
            .trim();
        if (title.length >= 2 && title.length <= 34 && !/[<>{}\[\]"]|https?:/i.test(title))
            return { kind: 'trend', app: 'weibo', from: '微博热搜', owner, time, title, text: '' };
        return;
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
        if (!fixedApp) {
            if (Number.isSafeInteger(d.likes) && d.likes >= 0) post.likes = d.likes;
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
        orderKey: status ? text(d.order, 64) : '',
    };
}

export const appRules = `本轮实际发布、刷到、展示、分享给玩家的新内容都同步到对应应用，每条用上面的 JJPHONE 隐藏注释各写一次。仅讨论、计划、重复提到旧内容或旁人私下浏览则不新增。
小红书 {"type":"xhs","from":"作者","title":"标题","text":"笔记正文"}，微博 {"type":"weibo","from":"作者","text":"微博原文"}。有图加 image 描述，若出现互动可附 "likes":12,"comments":[{"from":"昵称","text":"评论原文"}]。明确新上微博热搜时附 {"type":"hot","title":"词条"}。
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
        if (!e.nextSocial || e.owner !== me) continue;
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
        if (!e.nextSocial || e.owner !== me || e.op === 'save') continue;
        ids.add(e.id);
        // Only gestures by the player initiate a conversation. A feed refresh
        // can add public replies to the context but must never start a loop.
        if (e.kind === 'like' || (e.kind === 'comment' && e.author !== me)) {
            const post = timeline.moments.get(e.post);
            if (!post || post.from === me) continue;
            if (e.kind === 'like') {
                if (changes.has(e.post)) continue;
                changes.add(e.post);
            }
            const target = post.from + ' 的朋友圈' + (e.postLabel ? '（' + e.postLabel + '）' : '');
            rows.unshift(
                e.from +
                    (e.kind === 'comment'
                        ? ' 在 ' + target + ' 下评论了 ' + JSON.stringify(e.text)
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
        if (['like', 'follow', 'heart'].includes(e.op)) {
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
        if (e.kind === 'post')
            body = '发布 ' + JSON.stringify([e.title, e.text, e.media ? '[配图]' : ''].filter(Boolean).join(' '));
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
            ' order=' +
            (e.orderKey || e.id) +
            (e.text ? ' ' + JSON.stringify(e.text) : '') +
            unread
        );
    return '';
}
export function appContext(e, who, me) {
    if (!isApp(e.app) || e.owner !== me || e.background || personalSocial(e)) return false;
    if (e.kind === 'order') return e.from === who || e.recipient === who;
    if (e.kind === 'product') return false;
    return [e.from, e.author].includes(who) || e.from === me;
}
