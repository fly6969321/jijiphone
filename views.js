import { serviceCard, serviceScreen, voiceScreen, isWeChatPay, payThread, payHistory } from './service-view.js';
import { isDeviceChat, screenLabel } from './device-screen.js';
import { inboxNames, isInbox } from './inbox.js';
import { groupMessages, groupRows, inboxView, mailDetail } from './inbox-view.js';
import { discussionScreen } from './discussion-view.js';
import { readerScreen, readerView, localPicture } from './reader.js';
import { smsView, smsMessages, smsPeer } from './sms.js';
import { layoutLabel } from './floating-phone.js';
import { relationLabel } from './relations.js';
import { friendPage, friendsLink, waiting, friendTools, managementLinks, managedPage } from './friends-view.js';
import { walletView } from './wallet.js';
import { ruleScope } from './online-rules.js';
import { musicSnapshot } from './music-stage.js';
import { momentThread, momentNotice } from './moments.js';
import { fileUrl } from './attachments.js';
import { albumView } from './album-view.js';
import { calendarLabel } from './scene-clock.js';
import { siteLabel } from './studio-settings.js';
import { voiceLabels, voiceLabel } from './voice.js';
import { personalSocial, apps, isApp } from './world.js';
import { logos } from './app-art.js';
import { apiLabel } from './api-view.js';
import { dialogue, showAvatar, lookup, chatSnapshot } from './chat-view.js';
import { preview } from './messages.js';
import { btn, esc, icon, chick, phoneVersion, wechat, avatar, albumIcon, aperture } from './art.js';
import { stamp } from './engine.js';

export const badge = (n) => (n ? `<i class="badge">${Math.min(n, 99)}${n > 99 ? '+' : ''}</i>` : '');
const slot = (act, title, ico, arg = '', cl = 'hit') => btn(act, title, icon(ico), arg, cl);
const row = (action, ico, label, value = '', arg = '', tint = '#4587ef') =>
    btn(
        action,
        label,
        (ico === 'Moments'
            ? '<i class="tile moments-icon">' + aperture + '</i>'
            : `<i class="tile" style="background:${tint}">${icon(ico, 19)}</i>`) +
            `<span>${esc(label)}</span><small>${esc(value)}</small>${icon('ChevronRight', 17)}`,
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
    const zoom = `<button type="button" class="phone-zoom" hidden aria-label="放大手机">
        <svg viewBox="0 0 20 20" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M3 8V3h5m4 0h5v5m0 4v5h-5m-4 0H3v-5"/>
            <path d="M8 3v5H3m14 0h-5V3m0 14v-5h5M3 12h5v5"/>
        </svg>
    </button>`;
    return `<div class="status"><strong data-clock>${stamp()}</strong>${btn('close', '收起手机', '<i></i>', '', 'island')}${zoom}<span><svg width="17" height="13" viewBox="0 0 17 13" fill="currentColor"><rect y="8" width="3" height="5" rx="1"/><rect x="4.4" y="6" width="3" height="7" rx="1"/><rect x="8.8" y="3" width="3" height="10" rx="1"/><rect x="13.2" width="3" height="13" rx="1"/></svg>${icon('Wifi', 17, 3)}<i class="battery"></i></span></div>`;
}
export const homeButton = () => btn('home', '回到桌面', '<i></i>', '', 'indicator');
// Snapshot views have no composer and never call seen(), chart() or a generation service.
export function scenePage(p, scene, back = false) {
    const nav = back ? slot('back', '返回', 'ChevronLeft') : '';
    const { event: e, items } = scene;
    if (e.app) return readerScreen(p, scene, nav);
    if (e.channel === '短信') return header(smsPeer(e), '', back) +
        '<main class="sms-dialogue">' + smsMessages(p, items) + '</main>';
    if (e.channel === '微信群')
        return header(e.title, '', back) + '<main class="group-messages">' + groupMessages(p, items) + '</main>';
    if (e.channel === '邮件')
        return header('邮箱', '', back) + '<main class="inbox inbox-mail">' + mailDetail(p, e) + '</main>';
    if (e.channel === '论坛' || e.channel === '豆瓣小组') return discussionScreen(p, e, undefined, back);
    if (e.channel === '音乐') return musicSnapshot(e, nav);
    if (e.deviceName && e.channel === '微信私聊') return header(e.title, '', back) + chatSnapshot(p, items);
    if (e.deviceName && e.channel === '朋友圈') {
        const thread = e.reactions ? momentThread(e, p.me, e.deviceName) : [];
        return header('朋友圈', '', back) + '<main class="white">' + momentArticle(p, e, thread) + '</main>';
    }
    return serviceScreen(p, e, nav);
}
const nav = [
    ['list', '微信', 'MessageCircle'],
    ['people', '通讯录', 'ContactRound'],
    ['discover', '发现', 'Compass'],
    ['me', '我', 'UserRound'],
];
function tabs(v) {
    const unseen = v.p.unbox();
    return `<nav>${nav.map(([a, l, s]) => btn(a, l, `<span>${icon(s, 24, a === v.route ? 2.45 : 1.8)}${a === 'list' ? badge(unseen.filter((e) => e.kind === 'msg' || e.channel === '微信群').length) : a === 'people' ? badge(waiting(v.p)) : a === 'discover' && unseen.some(momentNotice) ? '<i class="dot"></i>' : ''}</span>${l}`, '', v.route === a ? 'sel' : '')).join('')}</nav>`;
}
function recordIcon(channel, count = 0, date) {
    const day = calendarLabel(date).match(/月(\d+)日/)?.[1] || '';
    const icons = new Map([
        ['论坛', ['forum', '<path fill="white" d="M12 17Q12 12 18 12H46Q52 12 52 18V40Q52 46 46 46H30L18 54V46Q12 46 12 40Z"/><path stroke="#447fc8" stroke-width="4" stroke-linecap="round" d="M22 25H42M22 34H34"/>']],
        ['豆瓣小组', ['douban', '<text x="32" y="47" text-anchor="middle" font-size="43" font-weight="800" fill="white">豆</text>']],
        ['短信', ['green', '<path fill="white" d="M8 27a24 20 0 1 1 13 18L10 51l4-10A20 20 0 0 1 8 27Z"/>']],
        [
            '电话',
            [
                'green',
                '<path fill="white" d="M13 11Q18 7 21 12l6 10q1 3-4 7 4 8 12 12 4-6 7-5l10 6q6 4-1 10C39 63 2 26 13 11Z"/>',
            ],
        ],
        [
            '邮件',
            [
                'mail',
                '<rect x="9" y="15" width="46" height="34" rx="5" fill="white"/><path d="m9 17 20 16q3 2 6 0l20-16M9 48l17-16m12 0 17 16" fill="none" stroke="#479af5" stroke-width="2"/>',
            ],
        ],
        [
            '日历',
            [
                'calendar',
                '<text x="32" y="17" text-anchor="middle" font-size="11" fill="#f33643">' +
                    (calendarLabel(date).match(/星期./)?.[0] || '日历') +
                    '</text><text x="32" y="53" fill="#222" text-anchor="middle" font-size="40" font-weight="300">' +
                    day +
                    '</text>',
            ],
        ],
        ['备忘录', ['notes', '<path d="M0 26h64M0 39h64M0 52h64" stroke="#ddd" stroke-width="1"/>']],
    ]);
    const [cls, shape] = icons.get(channel) || [
        'other',
        '<text x="32" y="44" font-size="32" font-weight="600" text-anchor="middle" fill="white">' +
            esc(Array.from(channel)[0] || '') +
            '</text>',
    ];
    return (
        '<i class="app record-icon ' +
        cls +
        '"><svg viewBox="0 0 64 64" aria-hidden="true">' +
        shape +
        '</svg>' +
        badge(count) +
        '</i>'
    );
}
// A spectator row links to the same page as the one in the story. It
// remains out of the player's real mailbox, chat history and unread counts.
function characterPages(p) {
    return [...(p.timeline.characterPages?.values() || [])].flat().sort((a, b) => b.ix - a.ix);
}
// When linking snapshots from the user's apps, exclude only the other
// phone's chats. The named phone itself always lists its full set of pages.
function characterRows(p, channel) {
    return screenRows(characterPages(p).filter(({ event: e }) =>
        !isDeviceChat(e) && channel === (e.app || e.channel)));
}
function screenRows(pages) {
    return pages.map(({ id, event: e }) => {
        const title = screenLabel(e);
        const detail = e.kind === 'trend' ? e.title : e.channel === '短信' ? smsPeer(e)
            : [e.title || e.store || e.from, e.status].filter(Boolean).join(' · ');
        const image = e.app ? '<i class="app logo-' + e.app + '">' + logos[e.app] + '</i>'
            : ['微信群', '微信私聊', '朋友圈', '微信支付'].includes(e.channel) ? '<i class="app green">' + wechat + '</i>' : recordIcon(title);
        return btn('characterScreen', title + ' ' + detail, image +
            '<span><b>' + esc(title) + '</b><small>' + esc(detail) + '</small></span>' +
            '<time>' + esc(e.time) + '</time>' + icon('ChevronRight', 16), id, 'row screen-row');
    }).join('');
}
function deviceLabel(p) {
    const names = [...new Set(characterPages(p).map(s => s.event.deviceName).filter(Boolean))];
    return names.join('、') || p.main || '手机';
}
function characterPhone(v) {
    const { p } = v;
    const selected = v.route === 'characterScreen' && characterPages(p).find((s) => s.id === v.screenId);
    if (selected) return scenePage(p, selected, true);
    const rows = screenRows(characterPages(p));
    return header(deviceLabel(p)) +
        '<main class="pad">' + (rows ? '<section>' + rows + '</section>'
            : '<div class="empty">暂无手机记录</div>') + '</main>';
}
function desktop(v) {
    const p = v.p,
        unread = p.unbox();
    // Keep the first two rows stable. Spectator notices are reached from
    // the named device, never a second shortcut for the same notification.
    const channels = new Set(inboxNames.slice(1));
    for (const e of p.timeline.stream) {
        if (e.kind !== 'record' || e.owner !== p.owner || e.deviceName || isWeChatPay(e)) continue;
        if (!['短信', '微信群'].includes(e.channel)) channels.add(e.channel);
    }
    const desktopNames = { ...apps, food: '美团外卖', shop: '淘宝' };
    if (!p.guest) desktopNames.music = '网易云音乐';
    const count = (fn) => unread.filter(fn).length;
    const dock = [
        btn(
            'list',
            '微信',
            '<i class="app green">' +
                wechat +
                badge(waiting(p) + count((e) => e.kind === 'msg' || e.channel === '微信群' || momentNotice(e) || isWeChatPay(e))) +
                '</i>微信',
        ),
        btn('album', '相册', '<i class="app album-icon">' + albumIcon + '</i>相册'),
        btn(
            'sms',
            '短信',
            recordIcon(
                '短信',
                count((e) => e.channel === '短信'),
                p.date(),
            ) + '短信',
        ),
        btn('settings', '设置', '<i class="app gear">' + icon('Settings', 42) + '</i>设置'),
    ];
    const label = deviceLabel(p);
    const character = btn('characterPhone', label,
        '<i class="app character-icon">' + icon('Smartphone', 32) + '</i><span>' + esc(label) + '</span>', '', 'record-launch');
    const shortcut = (name) => {
        const title = name === '邮件' ? '邮箱' : name;
        return btn(isInbox(name) ? 'inbox' : 'records', title,
            recordIcon(name, count(e => e.channel === name && !isWeChatPay(e)), p.date()) +
            '<span>' + esc(title) + '</span>', name, 'record-launch');
    };
    const clock =
        '<span data-date>' + calendarLabel(p.date()) + '</span><b data-clock>' + esc(p.time()) + '</b>';
    return `<div class="desk"><div class="hero">${clock}</div>
      <div class="w-icons">${Object.entries(desktopNames)
          .map(([a, l]) =>
              btn(
                  a,
                  l,
                  '<i class="app logo-' +
                      a +
                      '">' +
                      logos[a] +
                      badge(unread.filter((e) => e.app === a).length) +
                      '</i>' +
                      l,
              ),
          )
          .join(
              '',
          )}${[...channels].filter(isInbox).map(shortcut).join('')}${character}${[...channels].filter(name => !isInbox(name)).map(shortcut).join('')}</div>
      <div class="dock">${dock.join('')}</div></div>`;
}

// A lock-screen preview never consumes a message. Each app decides when the
// user has actually viewed its content.
export function lockNotices(p) {
    if (!p.prefs.auto) return [];
    const groups = new Map();
    for (const e of p.unbox()) {
        if (p.profile(e.from).muted) continue;
        const key = JSON.stringify([e.app || e.channel || (momentNotice(e) ? 'moments' : e.kind), e.channel === '微信群' ? e.title : e.from]);
        const count = (groups.get(key)?.count || 0) + 1;
        groups.delete(key);
        groups.set(key, { e, count });
    }
    return Array.from(groups.values()).reverse();
}
function lockScreen(v) {
    const { p } = v;
    const groups = lockNotices(p);
    const small = p.prefs.compactPhone !== false && !v.floating?.enlarged && p.prefs.inlineSize === 0;
    const limit = small ? 2 : 3;
    const hidden = groups.slice(limit).reduce((sum, group) => sum + group.count, 0);
    const expanded = hidden && v.noticesExpanded;
    const label = expanded ? '收起通知' : '还有' + hidden + '条通知';
    const toggle = hidden
        ? btn('toggleNotices', label, label + icon(expanded ? 'ChevronUp' : 'ChevronDown', 14), '', 'lock-more')
        : '';
    const notices = (expanded ? groups : groups.slice(0, limit))
        .map(({ e, count }) =>
            btn('unlock', '解锁到桌面', banner(e, p) + (count > 1 ? badge(count) : ''), '', 'alert'),
        )
        .join('');
    return `<div class="lock-screen">
        <div class="lock-clock">
        <svg viewBox="0 0 24 24" width="21" height="21" aria-hidden="true"><path d="M7 10V7a5 5 0 0 1 10 0v3" fill="none" stroke="currentColor" stroke-width="2.5"/><rect x="4" y="9" width="16" height="13" rx="3.5" fill="currentColor"/></svg>
        <span data-date>${calendarLabel(p.date())}</span><b data-clock>${esc(p.time())}</b></div>
        <div class="lock-notices" aria-live="polite">${notices}</div>${toggle}
        ${btn('unlock', '解锁到桌面', icon('ChevronUp', 16, 2.2) + '上滑解锁', '', 'unlock')}
    </div>`;
}
export function banner(e, p) {
    if (e.kind === 'friendRequest')
        return '<i class="app green">' + wechat + '</i><div><b>新的朋友 · ' + esc(e.from) +
            '</b><span>' + esc(p.prefs.showText && e.text ? e.text : '请求添加你为微信好友') +
            '</span></div><small>' + esc(e.time || '') + '</small>';
    if (e.channel === '微信群')
        return '<i class="app green">' + wechat + '</i><div><b>' + esc(e.title) + '</b><span>' +
            esc(p.prefs.showText ? e.from + '：' + e.text : '收到一条群消息') + '</span></div><small>' +
            esc(e.time) + '</small>';
    if (e.callState === 'ringing')
        return '<i class="app green">' + wechat + '</i><div><b>' + esc(e.from) +
            '</b><span>邀请你语音通话</span></div><small>' + esc(e.time) + '</small>';
    if (e.kind === 'record')
        return (
            recordIcon(e.channel, 0, p.date()) +
            '<div><b>' +
            esc(e.channel + ' · ' + e.from) +
            '</b><span>' +
            esc(p.prefs.showText ? e.title || e.text : '收到一条新通知') +
            '</span></div><small>' +
            esc(e.time) +
            '</small>'
        );
    if (isApp(e.app)) {
        const label = e.reaction
            ? e.op === 'postLike'
                ? '赞了你的动态'
                : '评论了你的动态'
            : e.kind === 'order'
              ? '订单更新 · ' + e.status
              : e.kind === 'trend'
                ? '有新的热搜'
                : e.kind === 'post'
                  ? '发布了新动态'
                  : '有新的推荐';
        return (
            '<i class="app logo-' +
            e.app +
            '">' +
            logos[e.app] +
            '</i><div><b>' +
            apps[e.app] +
            ' · ' +
            esc(e.store || e.from) +
            '</b><span>' +
            esc(p.prefs.showText ? e.title || e.text || label : label) +
            '</span></div><small>' +
            esc(e.time || '刚刚') +
            '</small>'
        );
    }
    if (momentNotice(e) && e.kind !== 'moment') {
        const detail =
            e.kind === 'like' ? '赞了你的朋友圈'
                : e.replyTo === e.owner ? '回复了你的评论' + (p.prefs.showText ? ' ' + e.text : '')
                : p.prefs.showText ? '评论了 ' + e.text : '评论了你的朋友圈';
        return (
            '<i class="app green">' +
            wechat +
            '</i><div><b>朋友圈 · ' +
            esc(e.from) +
            '</b><span>' +
            esc(detail) +
            '</span></div><small>' +
            esc(e.time || '') +
            '</small>'
        );
    }
    const title = e.kind === 'moment' ? '朋友圈 · ' + e.from : e.from;
    const body = p.prefs.showText
        ? e.activityOnly ? '更新了朋友圈' : preview(e, p.owner)
        : e.kind === 'moment' ? '发布了新的动态' : '收到一条微信消息';
    return `<i class="app green">${wechat}</i><div><b>${esc(title)}</b><span>${esc(body)}</span></div><small>${esc(e.time || '刚刚')}</small>`;
}
function threadPreview(p, who, last) {
    const d = p.db.drafts.find((x) => x.owner === p.owner && x.who === who);
    const state = relationLabel(p.relation(who));
    if (state) return { drafted: false, desc: state, label: state };
    const drafted = !!(d && (d.text || d.queue.length));
    const accepted = !p.guest && p.timeline.friends.get(who)?.accepted;
    const desc = drafted
        ? '[草稿] ' + (d.text || preview(d.queue.at(-1), p.owner))
        : preview(last, p.owner) || (accepted ? '已通过好友验证' : '轻点开始聊天');
    return { drafted, desc, accepted, label: p.pending?.who === who ? '对方正在输入…' : desc };
}
// Only patch this contact's preview while another phone is composing.
// Rebuilding a whole list here would reset its scroll and search field.
export function syncThreadPreview(v, who) {
    const button = Array.from(v.page.querySelectorAll('[data-act="chat"]')).find(b => b.dataset.arg === who);
    const line = button?.querySelector('.lines span');
    if (!line) return;
    const { drafted, desc, label } = threadPreview(v.p, who, v.p.history(who).at(-1));
    line.textContent = label;
    line.classList.toggle('red', drafted);
    button.closest('[data-find]').dataset.find = who + ' ' + desc;
    const search = v.$('#filter');
    if (search?.value) v.input(search);
}
function list(v, people) {
    const p = v.p,
        contacts = p.contacts(true);
    const index = p.timeline.conversationIndex;
    const rows = contacts
        .map((who) => {
            const msgs = p.history(who), last = msgs.at(-1);
            const { drafted, desc, accepted, label } = threadPreview(p, who, last);
            return {
                who,
                order: (p.profile(who).pin ? 1e8 : 0) + (index.get(last?.id || accepted) ?? -1),
                html: `<div data-find="${esc(who + ' ' + desc)}">${btn(
                    'chat',
                    who,
                    `<div class="withBadge">${avatar(who, p, people ? 39 : 48)}${people ? '' : badge(msgs.filter((e) => !e.historyOnly && e.to === p.owner && !p.read.has(e.id)).length)}</div>
            <div class="lines"><div><b>${esc(who)}${p.profile(who).pin ? icon('Pin', 13) : ''}${p.profile(who).muted ? icon('BellOff', 13) : ''}</b>${people ? '' : '<time>' + esc(last?.time || '') + '</time>'}</div>
            ${people ? '' : `<span class="${drafted ? 'red' : ''}">${esc(label)}</span>`}</div>`,
                    who,
                    'thread',
                )}</div>`,
            };
        })
        .concat(people ? [] : groupRows(p, badge, index))
        .sort((a, b) => (people ? a.who.localeCompare(b.who, 'zh-CN') : b.order - a.order));
    return (
        header(
            people ? '通讯录' : '微信',
            p.guest ? '' : slot('new', '添加联系人', people ? 'UserRoundPlus' : 'CirclePlus'),
            !!v.story,
        ) +
        `<main class="white"><div class="search"><label>${icon('Search', 16)}<input placeholder="搜索" aria-label="搜索联系人" id="filter"></label></div>
       ${friendsLink(p, people)}
       ${people ? managementLinks(p) : ''}
       ${people ? btn('inbox', '群聊', '<i class="tile" style="background:#14b865">' + icon('UsersRound', 21) + '</i><span>群聊</span>' + icon('ChevronRight', 17), '微信群', 'row') : ''}
       ${rows.map((r) => r.html).join('') || (waiting(p) ? '' : '<div class="empty">还没有联系人</div>')}
       ${people || p.guest ? '' : payThread(p, badge)}
       <div class="empty" id="notfound" hidden>没有找到联系人</div></main>` +
        tabs(v)
    );
}
function momentPhoto(p, e) {
    const src = fileUrl(e.media);
    if (!src && !e.note) return '';
    if (e.deviceName) {
        // Passive posts use the same bundled illustrations as read-only feeds.
        // Never fetch, draw or reveal the private caption through a button.
        const photo = localPicture({ app: 'xhs', id: e.id, note: e.note });
        return '<div class="moment-photo">' + (photo || icon('Image', 24) + '<span>照片</span>') + '</div>';
    }
    const busy = p.studio.jobs.has(e.photoId || e.id);
    const content = src
        ? '<img loading="lazy" alt="朋友圈照片" src="' + esc(src) + '">'
        : icon(busy ? 'Loader' : 'Image', 24) +
          '<span>' +
          (busy ? '正在生成照片…' : p.guest ? '照片待生成' : '点按生成照片') +
          '</span>';
    return btn('preview', '查看朋友圈照片', content, e.id, 'moment-photo');
}
function interactions(p, entries, readOnly) {
    const liked = new Set(),
        comments = [];
    for (const e of entries || []) {
        if (e.kind === 'like') {
            if (e.on) liked.add(e.from);
            else liked.delete(e.from);
        } else if (e.kind === 'comment') {
            const content =
                '<b>' +
                esc(e.from) +
                '</b>' +
                (e.replyTo ? ' 回复 <b>' + esc(e.replyTo) + '</b>' : '') +
                '：' +
                esc(e.text);
            comments.push(
                !readOnly && e.from !== p.me
                    ? btn('replyMoment', '回复 ' + e.from, content, e.id, 'moment-reply')
                    : '<div class="moment-reply">' + content + '</div>',
            );
        }
    }
    if (!comments.length && !liked.size) return '';
    return (
        '<div class="comments">' +
        (liked.size
            ? '<div class="moment-likes">' + icon('Heart', 14) + ' ' + [...liked].map(esc).join('、') + '</div>'
            : '') +
        comments.join('') +
        '</div>'
    );
}
function momentArticle(p, e, thread, person) {
    const readOnly = p.guest || !!e.deviceName;
    const liked = !readOnly && p.liked(e);
    const face = person || readOnly ? avatar(e.from, p) : showAvatar(p, e.from, 42);
    const actions = readOnly ? '' :
        btn('like', '点赞', icon('Heart', 17) + (liked ? '取消' : '赞'), e.id, liked ? 'liked' : '') +
        btn('comment', '评论', icon('MessageCircle', 17) + '评论', e.id);
    return `<article data-moment="${esc(e.id)}">${face}<div><b>${esc(e.from)}</b>${e.activityOnly ? ' <small>更新了朋友圈</small>' : e.text ? '<p>' + esc(e.text) + '</p>' : ''}${momentPhoto(p, e)}
        <footer>${esc(e.time || '')}${actions}</footer>
        ${interactions(p, thread, readOnly)}</div></article>`;
}
function moments(v) {
    const p = v.p,
        feed = p.timeline.stream,
        person = v.route === 'profileMoments' ? v.momentName : '',
        name = person || p.owner,
        cover = fileUrl(p.profile(name).momentCover),
        posts = feed
            .filter((e) => e.kind === 'moment' && e.owner === p.owner && !p.relation(e.from) && (!person || e.from === person))
            .reverse();
    const other = !person ? characterRows(p, '朋友圈') : '';
    const threads = new Map(posts.map((post) => [post.id, []]));
    for (const x of feed) if ((x.kind === 'like' || x.kind === 'comment') &&
        !p.relation(x.from) && !p.relation(x.replyTo)) threads.get(x.post)?.push(x);
    if (!v.story || v.readingWeChat) p.seen([...posts, ...Array.from(threads.values()).flat()]);
    return (
        header(
            person ? name + '的朋友圈' : '朋友圈',
            p.guest
                ? ''
                : person
                  ? btn('music', '和' + name + '一起听', icon('Headphones'), name, 'hit')
                  : slot('publish', '发表文字动态', 'PenLine'),
        ) +
        `<main class="white"><div class="cover">
        ${cover ? `<img class="cover-photo" src="${esc(cover)}" alt="">` : ''}
        ${p.guest ? '' : btn('momentCover', '更换朋友圈封面', '', name, 'cover-change')}
        <b>${esc(name)}</b>${p.guest ? avatar(name, p, 64) : btn('avatar', name + '的头像', avatar(name, p, 64), name, 'profile-img')}</div>
      ${
          posts.map((e) => momentArticle(p, e, threads.get(e.id), person)).join('') + other ||
          '<div class="empty">' + (person ? esc(name) + ' 还没有发过朋友圈' : '暂时没有新动态') + '</div>'
      }</main>`
    );
}
const ledgerItems = (p) =>
    p.timeline.stream.filter(
        (e) =>
            e.owner === p.owner &&
            e.kind !== 'relationship' && (e.text || e.title || e.status || (e.kind === 'post' && e.media)) &&
            !e.background &&
            (e.channel !== '微信群' || e.member) &&
            (!(e.app || e.channel) || p.timeline.currentIds.has(e.id)) &&
            !personalSocial(e),
    );
function controls(v) {
    const p = v.p,
        s = p.prefs;
    return (
        header('设置') +
        `<main class="pad"><div class="profile"><i>${chick}</i><div><b>咕叽Phone</b><small>${phoneVersion}</small></div></div>
    <h4>当前聊天</h4><section>
    ${toggle('on', 'Smartphone', '启用手机', p.enabled)}
    ${row('ledger', 'BookOpen', '剧情记录', ledgerItems(p).length + ' 条', '', '#db8749')}</section>
    <p class="hint">每段聊天单独保存。待发气泡只留在草稿里。</p>
    <h4>所有聊天</h4><section>
    ${row('phoneLayout', 'Smartphone', '显示方式', layoutLabel(s), '', '#7393ab')}
    ${row('api', 'Settings', '微信 API', apiLabel(p))}
    ${row('onlineRules', 'Pencil', '提示词管理', ruleScope(p), '', '#5783df')}
    ${row('speech', 'AudioLines', '角色语音', s.speech?.followRadio ? '跟随咕叽电台' : voiceLabels[s.speech?.provider] || '系统朗读', '', '#8656e9')}
    ${row('sites', 'Image', '画室生图站', siteLabel(p), '', '#538bea')}
    ${toggle('autoDraw', 'Image', '微信配图自动调用咕叽画室', s.autoDraw, '#df9240')}
    </section><p class="hint">微信私聊、朋友圈和网易云音乐保留互动。其余应用随剧情更新，只展示当前内容。微博、小红书沿用画室配图，论坛、豆瓣和商品沿用免费图库。</p>
    <section>${toggle('auto', 'Bell', '新消息横幅与锁屏通知', s.auto, '#fb5450')}
    ${toggle('showText', 'Eye', '通知显示正文', s.showText, '#3486ff')}
    ${toggle('scene', 'MessagesSquare', '允许角色当面回应', s.scene, '#6752c4')}</section>
    <p class="hint">开启后，角色可以在微信回复、在正文当面回应，或两者同时发生。群组聊天仅支持微信回复。</p>
    <p class="hint">从锁屏底部向上滑或轻点通知进入桌面。轻点顶部灵动岛收起，轻点底部横条回桌面。长按拖动桌面外的小鸡可换位置。</p></main>`
    );
}
export function view(v) {
    const p = v.p;
    if (!p.ready)
        return (
            header('咕叽Phone', '', false) +
            '<main class="empty">请先在酒馆里打开一段角色聊天。<br>轻点顶部灵动岛收起手机。</main>'
        );
    if (v.route === 'settings' || !p.enabled) return controls(v);
    if (isApp(v.route)) return readerView(v, header, characterRows(p, v.route));
    if (v.route === 'music') return v.music.render(characterRows(p, '音乐'));
    switch (v.route) {
        case 'home':
            return desktop(v);
        case 'characterPhone':
        case 'characterScreen':
            return characterPhone(v);
        case 'album':
            return albumView(v, header);
        case 'lock':
            return lockScreen(v);
        case 'inbox':
        case 'inboxItem':
        case 'groupThread':
            return inboxView(v, header, badge, v.route === 'inbox' ? characterRows(p, v.channel) : '');
        case 'sms':
        case 'smsThread':
            return smsView(v, header, characterRows(p, '短信'));
        case 'list':
        case 'people':
            return list(v, v.route === 'people');
        case 'blacklist':
        case 'removedFriends':
            return header(v.route === 'blacklist' ? '黑名单' : '已删除的好友') + managedPage(p, v.route === 'blacklist');
        case 'newFriends':
            return header('新的朋友') + friendPage(p, !v.stack?.length && v.story?.scene.route === 'newFriends'
                ? v.story.scene.id : undefined);
        case 'chat':
            if (p.relation(v.who)?.deleted) return header('已删除的好友') + managedPage(p, false);
            if (p.needsVerification(v.who)) return header('新的朋友') +
                friendPage(p, v.story ? p.timeline.friends.get(v.who).id : undefined);
            return dialogue(
                v,
                header(
                    p.pending?.who === v.who ? '对方正在输入…' : v.who,
                    slot('details', '聊天详情', 'Ellipsis'),
                ),
            );
        case 'wallet':
        case 'bills':
            return walletView(v, header(v.route === 'bills' ? '账单' : '钱包'));
        case 'wechatPay':
            return header('微信支付') + payHistory(p);
        case 'stars':
        case 'history':
            return lookup(v, header({ stars: '我的收藏', history: '查找聊天记录' }[v.route]));
        case 'voiceCall': {
            const call = p.timeline.voiceCalls.get(v.callId || v.story?.scene.id);
            if (!call) return header('电话') + '<main class="empty">这通来电已不在当前剧情</main>';
            if (!v.story) p.seen([call]);
            const back = v.story && !v.stack?.length ? '' : slot('back', '返回', 'ChevronDown');
            return voiceScreen(p, call, back);
        }
        case 'records': {
            const records = p.timeline.stream
                .filter((e) => e.kind === 'record' && e.owner === p.owner && e.channel === v.channel &&
                    !isWeChatPay(e) && p.timeline.currentIds.has(e.id))
                .reverse();
            p.seen(records);
            return (
                header(v.channel) +
                '<main class="pad">' +
                (characterRows(p, v.channel) + records.map(e => serviceCard(p, e)).join('') || '<div class="empty">暂无记录</div>') +
                '</main>'
            );
        }
        case 'profileMoments':
        case 'moments':
            return moments(v);
        case 'discover':
            return (
                header('发现', '', false) +
                '<main class="pad"><section>' +
                row('moments', 'Moments', '朋友圈', p.unbox().some(momentNotice) ? '有新动态' : '') +
                '</section></main>' +
                tabs(v)
            );
        case 'me':
            return (
                header('我', '', false) +
                '<main class="pad"><div class="profile">' +
                showAvatar(p, p.owner, 57) +
                '<b>' +
                esc(p.owner) +
                '</b></div><section>' +
                (p.guest
                    ? ''
                    : row('avatar', 'UserRound', '我的头像', '', p.me) +
                      row('stars', 'Star', '收藏', '', '', '#ee9b32') +
                      row('wallet', 'Wallet', '钱包', '', '', '#21b376')) +
                row('moments', 'Moments', '朋友圈') +
                row('ledger', 'BookOpen', '剧情记录', '', '', '#db8749') +
                row('settings', 'Settings', '设置', '', '', '#888b90') +
                '</section>' +
                (p.guest ? '' : '<section>' + row('resetPhone', 'Trash2', '重置当前小手机', '', '', '#ee5852') + '</section>') +
                '</main>' +
                tabs(v)
            );
        case 'details':
            return (
                header('聊天详情') +
                '<main class="pad"><div class="profile">' +
                showAvatar(p, v.who, 53) +
                '<div><b>' +
                esc(v.who) +
                '</b><small>微信私聊</small></div></div><section>' +
                row('history', 'Search', '查找聊天记录') +
                (p.guest
                    ? ''
                    : (p.relation(v.who) ? '' : row('profileMoments', 'Moments', v.who + '的朋友圈', '', v.who) +
                      row('music', 'Headphones', '一起听', '', v.who, '#ef4659')) +
                      row('contactSpeech', 'AudioLines', '语音设置', voiceLabel(p, v.who), '', '#8656e9') +
                      row('avatar', 'UserRound', '更换对方头像', '', v.who) +
                      row('avatar', 'Smile', '更换我的头像', '', p.me) +
                      row('bg', 'Image', '聊天背景') +
                      toggle('pin', 'Pin', '置顶聊天', p.profile(v.who).pin) +
                      toggle('muted', 'BellOff', '消息免打扰', p.profile(v.who).muted)) +
                '</section>' +
                friendTools(p, v.who) +
                '<section>' +
                row('ledger', 'BookOpen', '剧情记录') +
                row('settings', 'Settings', '设置', '', '', '#858a91') +
                '</section><p class="hint">长按气泡可以引用、收藏、转发或撤回。输入文字时点发送，先将消息放进待发区。继续输入可再加一条，回到酒馆发正文，待发消息会一起送出。只想聊微信时点确认发送。</p></main>'
            );
        case 'ledger': {
            const items = ledgerItems(p);
            return (
                header('剧情记录') +
                '<main class="pad">' +
                (items
                    .reverse()
                    .map(
                        (e) =>
                            `<section class="entry"><small>第 ${e.ix} 楼 · ${e.channel || apps[e.app] || (e.kind === 'song' ? '音乐' : e.kind === 'music' ? '一起听' : ['msg', 'action'].includes(e.kind) ? '微信' : '朋友圈')}　${esc(e.time)}</small><b>${esc(e.from)}${e.to ? ' → ' + esc(e.to) : ''}</b><p>${esc(e.app ? [e.title, e.text, e.status, e.media ? '[图片]' : ''].filter(Boolean).join(' · ') : preview(e, p.owner))}</p></section>`,
                    )
                    .join('') || '<div class="empty">还没有已发送的记录</div>') +
                '</main>'
            );
        }
        default:
            return desktop(v);
    }
}
