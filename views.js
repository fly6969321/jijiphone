import { esc, icon, chick, wechat, aperture, avatar } from './art.js';
import { stamp } from './engine.js';

export const btn = (action, title, body, arg = '', cl = '') =>
    `<button type="button" class="${cl}" data-act="${action}" data-arg="${esc(arg)}" aria-label="${esc(title)}" title="${esc(title)}">${body}</button>`;
export const badge = (n) => (n ? `<i class="badge">${Math.min(n, 99)}${n > 99 ? '+' : ''}</i>` : '');
const slot = (act, title, ico, arg = '', cl = 'hit') => btn(act, title, icon(ico), arg, cl);
const row = (action, ico, label, value = '', arg = '', tint = '#4587ef') =>
    btn(
        action,
        label,
        `<i class="tile" style="background:${tint}">${icon(ico, 19)}</i><span>${esc(label)}</span><small>${esc(value)}</small>${icon('ChevronRight', 17)}`,
        arg,
        'row',
    );
function toggle(key, ico, label, on, tint = '#26bf73') {
    return btn(
        'toggle',
        label,
        `<i class="tile" style="background:${tint}">${icon(ico, 19)}</i><span>${esc(label)}</span><i class="switch ${on ? 'yes' : ''}"></i>`,
        key,
        'row',
    );
}
function header(title, right = '', back = true) {
    return `<header>${back ? slot('back', '返回', 'ChevronLeft') : '<span></span>'}<strong>${esc(title)}</strong><aside>${right}</aside></header>`;
}
export function status() {
    return `<div class="status"><strong data-clock>${stamp()}</strong>${btn('close', '收起手机', '<i></i>', '', 'island')}<span><svg width="17" height="13" viewBox="0 0 17 13" fill="currentColor"><rect y="8" width="3" height="5" rx="1"/><rect x="4.4" y="6" width="3" height="7" rx="1"/><rect x="8.8" y="3" width="3" height="10" rx="1"/><rect x="13.2" width="3" height="13" rx="1"/></svg>${icon('Wifi', 17, 3)}<i class="battery"></i></span></div>`;
}
const nav = [
    ['list', '微信', 'MessageCircle'],
    ['people', '通讯录', 'ContactRound'],
    ['discover', '发现', 'Compass'],
    ['me', '我', 'UserRound'],
];
function tabs(v) {
    const unseen = v.p.unbox();
    return `<nav>${nav.map(([a, l, s]) => btn(a, l, `<span>${icon(s, 24, a === v.route ? 2.45 : 1.8)}${a === 'list' ? badge(unseen.filter((e) => e.kind === 'msg').length) : a === 'discover' && unseen.some((e) => e.kind === 'moment') ? '<i class="dot"></i>' : ''}</span>${l}`, '', v.route === a ? 'sel' : '')).join('')}</nav>`;
}
function desktop(v) {
    const now = new Date(),
        p = v.p,
        unread = p.unbox();
    const info = [
        ['list', '微信', wechat, 'green', unread.filter((e) => e.kind === 'msg').length],
        ['people', '通讯录', icon('ContactRound', 37), 'book', 0],
        ['moments', '朋友圈', aperture, 'white', unread.filter((e) => e.kind === 'moment').length],
        ['settings', '设置', icon('Settings', 42), 'gear', 0],
    ];
    return `<div class="desk"><div class="hero"><div>${now.getMonth() + 1}月${now.getDate()}日 星期${'日一二三四五六'[now.getDay()]}</div><b data-clock>${stamp()}</b></div>
      <div class="alerts">${p.timeline.device !== p.me ? btn('device', '切换设备', icon('Smartphone', 21) + ' 查看' + esc(p.guest ? p.me : p.timeline.device) + '的手机', '', 'switcher') : ''}
      ${unread
          .slice(-3)
          .reverse()
          .map((e) => btn('openEvent', '打开通知', banner(e, p), e.id, 'alert'))
          .join('')}</div>
      <div class="dock">${info.map(([a, l, s, cls, n]) => btn(a, l, `<i class="app ${cls}">${s}${badge(n)}</i>${l}`)).join('')}</div></div>`;
}
export function banner(e, p) {
    const title =
        e.kind === 'borrow'
            ? '可以查看 ' + e.owner + ' 的手机'
            : e.kind === 'moment'
              ? '朋友圈 · ' + e.from
              : e.from;
    const body =
        e.kind === 'borrow'
            ? '轻点进入，归还后自动退出'
            : p.prefs.showText
              ? e.text
              : e.kind === 'moment'
                ? '发布了新的动态'
                : '收到一条微信消息';
    return `<i class="app green">${wechat}</i><div><b>${esc(title)}</b><span>${esc(body)}</span></div><small>${esc(e.time || '刚刚')}</small>`;
}
function list(v, people) {
    const p = v.p,
        contacts = p.contacts();
    const index = new Map(p.timeline.stream.map((e, i) => [e.id, i]));
    const rows = contacts
        .map((who) => {
            const msgs = p.history(who),
                last = msgs.at(-1),
                d = p.db.drafts.find((x) => x.owner === p.owner && x.who === who);
            const drafted = d && (d.text || d.queue.length);
            const desc = drafted ? '[草稿] ' + (d.text || d.queue.at(-1)) : last?.text || '轻点开始聊天';
            return {
                who,
                order: index.get(last?.id) ?? -1,
                html: `<div data-find="${esc(who + ' ' + desc)}">${btn(
                    'chat',
                    who,
                    `<div class="withBadge">${avatar(who, p, people ? 39 : 48)}${people ? '' : badge(msgs.filter((e) => e.to === p.owner && !p.read.has(e.id)).length)}</div>
            <div class="lines"><div><b>${esc(who)}</b>${people ? '' : '<time>' + esc(last?.time || '') + '</time>'}</div>
            ${people ? '' : `<span class="${drafted ? 'red' : ''}">${p.pending?.who === who ? '对方正在输入…' : esc(desc)}</span>`}</div>`,
                    who,
                    'thread',
                )}</div>`,
            };
        })
        .sort((a, b) => (people ? a.who.localeCompare(b.who, 'zh-CN') : b.order - a.order));
    return (
        header(
            people ? '通讯录' : '微信',
            p.guest ? '' : slot('new', '添加联系人', people ? 'UserRoundPlus' : 'CirclePlus'),
            false,
        ) +
        `<main class="white"><div class="search"><label>${icon('Search', 16)}<input placeholder="搜索" aria-label="搜索联系人" id="filter"></label></div>
       ${p.guest ? btn('device', '返回我的手机', '正在查看 ' + esc(p.owner) + ' 的手机 · 返回我的手机', '', 'guest') : ''}
       ${rows.map((r) => r.html).join('') || '<div class="empty">还没有联系人</div>'}
       <div class="empty" id="notfound" hidden>没有找到联系人</div></main>` +
        tabs(v)
    );
}
function dialogue(v) {
    const p = v.p,
        w = v.who,
        log = p.history(w),
        d = p.draft(w),
        busy = p.pending?.who === w;
    p.seen(log);
    function bubble(e, n = -1) {
        const mine = e.from === p.owner;
        return `<div class="brow ${mine ? 'out' : ''}">${avatar(e.from, p, 39)}
           <div class="bubble">${esc(e.text)}</div>${n >= 0 ? btn('undo', '撤回待发送消息', icon('Undo2', 15) + ' 待发', n, 'unsent') : ''}</div>`;
    }
    let previous = '';
    const messages = log
        .map((e) => {
            const divider = e.time && previous !== e.time ? '<time>' + esc(e.time) + '</time>' : '';
            previous = e.time;
            return divider + bubble(e);
        })
        .join('');
    return (
        header(busy ? '对方正在输入…' : w, slot('details', '聊天详情', 'Ellipsis')) +
        `<main class="dialogue">
        ${messages || '<div class="empty intro">给 ' + esc(w) + ' 发一条微信吧</div>'}
        ${d.queue.map((text, n) => bubble({ text, from: p.owner }, n)).join('')}
        ${d.queue.length && !busy ? '<div class="note">仅自己可见 · 点「待发」修改，确认后一起发送</div>' : ''}
        ${busy ? '<div class="typing"><i></i><i></i><i></i></div>' : ''}</main>
        ${v.scene ? btn('story', '收起手机查看正文', icon('BookOpen', 18) + '<span>' + esc(v.scene) + '</span>' + icon('ChevronRight', 16), '', 'story') : ''}
        ${
            p.guest
                ? btn('device', '退出查看', '只读 · 回到我的手机', '', 'guest')
                : `<div class="composer">${slot('faces', '表情', v.faces ? 'ChevronDown' : 'Smile', '', 'face')}<textarea id="draft" aria-label="微信消息" maxlength="1200" rows="1" placeholder="发消息…">${esc(d.text)}</textarea>${btn('send', '发送', '发送', '', 'send')}</div>
        ${
            v.faces
                ? '<div class="faces">' +
                  Array.from([
                      '😂',
                      '🥺',
                      '🙄',
                      '😏',
                      '😮‍💨',
                      '😊',
                      '😭',
                      '🥰',
                      '😳',
                      '🤭',
                      '😘',
                      '😡',
                      '🤔',
                      '🫠',
                      '😴',
                      '😋',
                      '😶',
                      '😌',
                      '👏🏻',
                      '🌹',
                      '👍🏻',
                      '💕',
                      '🐥',
                      '❤️',
                  ])
                      .map((e) => btn('emoji', e, e, e))
                      .join('') +
                  '</div>'
                : ''
        }`
        }
        `
    );
}
function moments(v) {
    const p = v.p,
        feed = p.timeline.stream,
        posts = feed.filter((e) => e.kind === 'moment' && e.owner === p.owner).reverse();
    p.seen(posts);
    return (
        header('朋友圈', p.guest ? '' : slot('publish', '发表文字动态', 'PenLine')) +
        `<main class="white"><div class="cover"><b>${esc(p.owner)}</b>${avatar(p.owner, p, 64)}</div>
      ${
          posts
              .map((e) => {
                  const liked = p.liked(e);
                  const comments = feed.filter((x) => x.post === e.id && x.kind === 'comment');
                  return `<article>${avatar(e.from, p)}<div><b>${esc(e.from)}</b><p>${esc(e.text)}</p>
        <footer>${esc(e.time || '')}${p.guest ? '' : btn('like', '点赞', icon('Heart', 17) + (liked ? '取消' : '赞'), e.id, liked ? 'liked' : '') + btn('comment', '评论', icon('MessageCircle', 17) + '评论', e.id)}</footer>
        ${liked || comments.length ? '<div class="comments">' + (liked ? icon('Heart', 13) + ' ' + esc(p.owner) : '') + comments.map((x) => '<div><b>' + esc(x.from) + '</b> ' + esc(x.text) + '</div>').join('') + '</div>' : ''}</div></article>`;
              })
              .join('') || '<div class="empty">暂时没有新动态</div>'
      }</main>`
    );
}
function controls(v) {
    const p = v.p,
        s = p.prefs;
    return (
        header('设置') +
        `<main class="pad"><div class="profile"><i>${chick}</i><div><b>叽叽iPhone</b><small>微信体验版 · 0.1.0</small></div></div>
    <h4>当前聊天</h4><section>
    ${toggle('on', 'Smartphone', '启用手机', p.enabled)}
    ${row('ledger', 'BookOpen', '剧情记录', p.timeline.stream.filter((e) => e.text).length + ' 条', '', '#db8749')}</section>
    <p class="hint">每段聊天单独保存。待发气泡只留在草稿里。</p>
    <h4>所有聊天</h4><section>
    ${toggle('auto', 'Bell', '新消息横幅', s.auto, '#fb5450')}
    ${toggle('showText', 'Eye', '横幅显示正文', s.showText, '#3486ff')}
    ${toggle('scene', 'MessagesSquare', '允许角色当面回应', s.scene, '#6752c4')}</section>
    <p class="hint">开启后，角色可以在微信回复、在正文当面回应，或两者同时发生。群组聊天仅支持微信回复。</p>
    <h4>壁纸</h4><section class="wallset">${['晚霞', '晴海', '月夜'].map((l, i) => btn('wall', l, `<i class="wall${i}">${s.wall === i ? icon('Check', 25, 3) : ''}</i>${l}`, i)).join('')}</section>
    <p class="hint">轻点顶部灵动岛收起，轻点底部横条回桌面。长按拖动桌面外的小鸡可换位置。</p></main>`
    );
}
export function view(v) {
    const p = v.p;
    if (!p.ready)
        return (
            header('叽叽iPhone', '', false) +
            '<main class="empty">请先在酒馆里打开一段角色聊天。<br>轻点顶部灵动岛收起手机。</main>'
        );
    if (v.route === 'settings' || !p.enabled) return controls(v);
    switch (v.route) {
        case 'home':
            return desktop(v);
        case 'list':
        case 'people':
            return list(v, v.route === 'people');
        case 'chat':
            return dialogue(v);
        case 'moments':
            return moments(v);
        case 'discover':
            return (
                header('发现', '', false) +
                '<main class="pad"><section>' +
                row('moments', 'Compass', '朋友圈', p.unbox().some((e) => e.kind === 'moment') ? '有新动态' : '') +
                '</section></main>' +
                tabs(v)
            );
        case 'me':
            return (
                header('我', '', false) +
                '<main class="pad"><div class="profile">' +
                avatar(p.owner, p, 57) +
                '<b>' +
                esc(p.owner) +
                '</b></div><section>' +
                row('moments', 'Image', '朋友圈') +
                row('ledger', 'BookOpen', '剧情记录', '', '', '#db8749') +
                row('settings', 'Settings', '设置', '', '', '#888b90') +
                '</section></main>' +
                tabs(v)
            );
        case 'details':
            return (
                header('聊天详情') +
                '<main class="pad"><div class="profile">' +
                avatar(v.who, p, 53) +
                '<div><b>' +
                esc(v.who) +
                '</b><small>微信私聊</small></div></div><section>' +
                row('ledger', 'BookOpen', '剧情记录') +
                row('settings', 'Settings', '设置', '', '', '#858a91') +
                '</section><p class="hint">输入文字时点发送，先将消息放进待发区。继续输入可再加一条，输入框为空时点确认发送，由酒馆当前模型统一回复。</p></main>'
            );
        case 'ledger': {
            const items = p.timeline.stream.filter((e) => e.owner === p.owner && e.text);
            return (
                header('剧情记录') +
                '<main class="pad">' +
                (items
                    .reverse()
                    .map(
                        (e) =>
                            `<section class="entry"><small>第 ${e.ix} 楼 · ${e.kind === 'msg' ? '微信' : '朋友圈'}　${esc(e.time)}</small><b>${esc(e.from)}${e.to ? ' → ' + esc(e.to) : ''}</b><p>${esc(e.text)}</p></section>`,
                    )
                    .join('') || '<div class="empty">还没有已发送的记录</div>') +
                '</main>'
            );
        }
        default:
            return desktop(v);
    }
}
