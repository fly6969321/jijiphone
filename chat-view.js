import { btn, icon, esc, avatar } from './art.js';
import { fileUrl } from './attachments.js';
import { builtInPack, stickerSrc } from './sticker-library.js';
import { labels, preview, cash, dollars, quoted, voiceWidth, transcriptKey } from './messages.js';
import { readShare, shareSource, shareNames, songIndex } from './shares.js';
import { cover, logos } from './app-art.js';
import { noteCover } from './social-view.js';
import { neteaseURL } from './player.js';
import { stickerArt } from './stickers.js';
import { paymentArt, placeArt } from './chat-card-art.js';

export const faces = [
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
    '🥹',
    '😄',
    '😎',
    '😅',
    '😤',
    '😇',
    '🤯',
    '😈',
    '🤗',
    '😔',
    '🤨',
    '🫣',
    '🥳',
    '😵‍💫',
    '🤫',
    '🫶🏻',
    '☀️',
    '🌙',
    '✨',
    '🤝',
    '🍓',
    '🎂',
    '☕',
    '💐',
];
const quick = (action, label, name, cl = 'face') => btn(action, label, icon(name, 25), '', cl);
export function showAvatar(p, name, size) {
    return p.guest
        ? avatar(name, p, size)
        : name !== p.owner
          ? btn('profileMoments', name + '的朋友圈', avatar(name, p, size), name, 'avatar-button')
          : btn('avatar', name + '的头像', avatar(name, p, size), name, 'avatar-button');
}
function panel(v) {
    if (!v.panel) return '';
    if (v.panel === 'plus') {
        const tools = [
            ['photo', '照片', 'Image', '#3b79ce'],
            ['camera', '拍摄', 'Camera', '#525e68'],
            ['red', '红包', 'Gift', '#eb5445'],
            ['transfer', '转账', 'ArrowLeftRight', '#f39a3d'],
            ['pat', '拍一拍', 'Hand', '#c99353'],
            ['place', '位置', 'MapPin', '#15ac79'],
            ['stars', '收藏', 'Star', '#eba133'],
            ['contact', '名片', 'UserRound', '#408cde'],
            ['m-chat', '一起听', 'Headphones', '#ee4051'],
            ['reroll', '整轮重roll', 'RefreshCw', '#7388ba'],
        ];
        return (
            '<div class="tray tools">' +
            tools
                .map(([a, label, name, color]) =>
                    btn(a, label, '<i style="color:' + color + '">' + icon(name, 28) + '</i>' + label),
                )
                .join('') +
            '</div>'
        );
    }
    const tabs = [
        ['faces', '表情'],
        ['pack', '咕叽'],
        ['custom', '我的表情'],
    ];
    const parts =
        '<div class="picker">' +
        tabs.map(([a, name]) => btn('tab', name, name, a, v.panel === a ? 'active' : '')).join('') +
        '</div>';
    let list;
    if (v.panel === 'faces')
        list = '<div class="faces">' + faces.map((e) => btn('emoji', e, e, e)).join('') + '</div>';
    else if (v.panel === 'pack')
        list =
            '<div class="pack">' +
            builtInPack(v.p)
                .map((item) => btn('sticker', item.note, stickerArt(item.builtin), item.builtin))
                .join('') +
            '</div>' +
            (v.p.db.hiddenStickers?.length
                ? btn('restoreStickers', '恢复已删除的咕叽表情', '恢复已删除的咕叽表情', '', 'restore-stickers')
                : '');
    else
        list =
            '<div class="pack">' +
            btn('uploadSticker', '批量导入表情包', icon('Plus', 26) + '<span>导入</span>', '', 'addSticker') +
            v.p.prefs.stickers
                .map((s, i) =>
                    btn(
                        'ownSticker',
                        s.note,
                        '<img referrerpolicy="no-referrer" loading="lazy" alt="" src="' +
                            esc(stickerSrc(s)) +
                            '">',
                        i,
                    ),
                )
                .join('') +
            '</div>' +
            '<p class="hint">所有聊天共用。可导入图片、DOCX、TXT、JSON 或 ZIP。长按编辑。</p>';
    return '<div class="tray">' + parts + list + '</div>';
}
export function quoteBody(p, id, edit = false, item = { quote: id }, who = '') {
    const orig = quoted(item, p.timeline.messages, who);
    if (!orig) return '<span>原消息不在当前记录中</span>';
    if (orig.recalled) return '<span>原消息已撤回</span>';
    const t = esc(orig.from) + '：' + esc(preview(orig, p.owner).slice(0, 128));
    return edit || !orig.id ? '<span>' + t + '</span>' : btn('jump', '查看引用原文', t, id, 'quote-link');
}
// Reuse only artwork from the current phone. History never performs a new
// gallery search, loads a model-supplied URL, or regenerates a missing post.
function shareCard(share, id, v) {
    const { app, title, by, kind, amount, status } = share;
    const music = app === 'music';
    const shop = app === 'food' || app === 'shop';
    const brand = shareNames[app];
    let artwork = '';
    if (music) {
        const player = (v.music || v.ui?.music)?.player;
        const track = player?.queue?.[songIndex(player, share)];
        const src = neteaseURL(track?.cover);
        artwork =
            (src ? '<img alt="" referrerpolicy="no-referrer" src="' + esc(src) + '">' : '') +
            '<i>' +
            icon('Play', 15) +
            '</i>';
    } else {
        const world = v.p?.world;
        const item = shareSource(world, share);
        const first = item?.kind === 'order' && world.find(app, item.lines?.[0]?.id);
        const product = first || item;
        if (product) artwork = cover(product, v.apps?.stock?.(product));
        if (!artwork && item && app === 'xhs') artwork = noteCover(item);
        if (!artwork && item && app === 'weibo' && item.from) artwork = avatar(item.from, v.p, 60);
        if (!artwork) artwork = logos[app];
    }
    const detail = by && by !== title ? (app === 'weibo' ? '@' : '') + by : '';
    const label = brand + (kind === 'order' ? '订单' : '');
    const source =
        '<span class="wx-source">' +
        logos[app] +
        esc(label) +
        (status ? '<em>' + esc(status) + '</em>' : '') +
        '</span>';
    const thumb = '<span class="wx-thumb">' + artwork + '</span>';
    const meta =
        '<span class="wx-meta">' +
        (shop && amount ? '<strong>' + esc(amount) + '</strong>' : '') +
        '<span>' +
        esc(detail || (music ? (share.local ? '本地音乐' : '音乐分享') : '')) +
        '</span></span>';
    const copy = '<span class="wx-copy"><b>' + esc(title) + '</b>' + meta + '</span>';
    return btn(
        'openShare',
        '查看' + label + ' · ' + title,
        '<span class="wx-body">' + (music ? thumb + copy : copy + thumb) + '</span>' + source,
        id,
        'wx-share wx-' + app,
    );
}
export function cardHtml(e, id, v) {
    if (cash(e)) {
        if (v.story) e = v.story.payment(e);
        const red = e.format === 'red';
        const state =
            e.receipt === 'accept'
                ? e.from === v.p.owner
                    ? red ? '对方已领取' : '对方已收款'
                    : '已领取'
                : e.receipt === 'refund'
                  ? '已退回'
                  : red
                    ? '微信红包'
                    : '请收款';
        return btn(
            'payment',
            '查看' + (red ? '红包' : '转账'),
            `<div class="cashline">${paymentArt(red, e.receipt)}<div><strong>${red ? esc(e.note) : '¥' + dollars(e.cents)}</strong><small>${red && !e.receipt ? '' : state}</small></div></div>
         <div class="cashfoot">${red ? '微信红包' : esc(e.note || '微信转账')}</div>`,
            id,
            'payment ' + (red ? 'packet' : 'transfer') + (e.receipt ? ' received' : ''),
        );
    }
    if (e.format === 'voice') {
        const seconds = v.voiceDurations?.get(id) || Math.max(1, Math.min(60, Number(e.seconds) || 1));
        const unread = !e.played && e.to === v.p.owner && !v.p.guest;
        const open = v.transcripts?.has(transcriptKey(v, id));
        return (
            '<div class="voice-row" style="--voice-size:' +
            voiceWidth(seconds) +
            '">' +
            btn(
                'play',
                (unread ? '未听，' : '') + '播放语音 ' + seconds + ' 秒',
                icon('VoiceWaves', 19, 2.2) +
                    '<span>' +
                    seconds +
                    '″</span>' +
                    (unread ? '<i class="unplayed"></i>' : ''),
                id,
                'bubble voice',
            ) +
            '</div>' +
            (open && e.note ? btn('transcript', '收起文字', esc(e.note), id, 'caption') : '')
        );
    }
    if (e.format === 'photo' || e.format === 'sticker') {
        const src = stickerSrc(e);
        const busy = v.p?.studio?.jobs.has(id);
        const failed = v.p?.studio?.errors.has(id);
        const img = src
            ? '<img referrerpolicy="no-referrer" decoding="async" alt="微信图片" data-chat-src="' + esc(src) + '">'
            : e.format === 'sticker'
              ? stickerArt(e.builtin || e.note || '咕叽')
              : icon('Image', 32) +
                '<span>' +
                (busy ? '正在生图…' : failed ? '轻点重试' : v.p?.guest ? '暂无照片' : '点按生成照片') +
                '</span>';
        return (
            btn('preview', '查看图片', img, id, e.format + (src ? '' : ' described')) +
            (busy && src ? '<div class="piclabel">正在重画…</div>' : '') +
            (e.note &&
            (e.format === 'photo'
                ? e.from === v.p?.owner && !e.forwarded
                : !src && !e.builtin && !labels.includes(e.note))
                ? '<div class="piclabel">' + esc(e.note) + '</div>'
                : '')
        );
    }
    if (e.format === 'place' || e.format === 'contact') {
        const loc = e.format === 'place';
        return btn(
            'preview',
            loc ? '查看位置' : '查看名片',
            `<span class="paper-title">${loc ? '' : avatar(e.note, v.p, 43)}<strong>${esc(e.note)}</strong></span>${loc ? placeArt(e.note) : '<small>个人名片</small>'}`,
            id,
            'paper',
        );
    }
    const share = readShare(e, v.p?.world);
    if (share) return shareCard(share, id, v);
    return textBubble(e.text);
}
function textBubble(text) {
    return '<div class="bubble">' + esc(text) + '</div>';
}
function bubble(v, e, n = -1) {
    const p = v.p,
        mine = e.from === p.owner,
        id = n < 0 ? e.id : 'draft-' + n;
    if (e.recalled) return '<div class="note">' + (mine ? '你' : esc(e.from)) + '撤回了一条消息</div>';
    if (e.format === 'pat') {
        const text = mine ? '你拍了拍「' + v.who + '」' : '「' + e.from + '」拍了拍你';
        return `<div class="note pat" data-mid="${esc(id)}" data-msg="${esc(id)}" tabindex="0">${esc(text)}</div>`;
    }
    return bubbleRow(mine, showAvatar(p, e.from, 39), `
        ${cardHtml(e, id, v)}
        ${e.quote ? '<div class="quoted">' + quoteBody(p, e.quote, false, e, v.who) + '</div>' : ''}
        ${e.reaction ? '<span class="reaction">' + esc(e.reaction) + '</span>' : ''}
        ${p.db.stars.includes(e.id) ? '<i class="starred">' + icon('Star', 12) + '</i>' : ''}
        `, id);
}

function bubbleRow(mine, face, content, id) {
    const row = id ? ' data-mid="' + esc(id) + '"' : '';
    const tools = id ? ' data-msg="' + esc(id) + '" tabindex="0" aria-label="消息操作"' : '';
    return `<div class="brow ${mine ? 'out' : ''}"${row}>
        ${face}
        <div class="content"${tools}>${content}</div></div>`;
}

// Reuse the chat layout with plain text and avatars, without message
// actions, drafts, profile links or changes to the viewer's read state.
export function chatSnapshot(p, rows) {
    return '<main class="dialogue">' + rows.map((e, i) =>
        (e.time && rows[i - 1]?.time !== e.time ? '<time>' + esc(e.time) + '</time>' : '') +
        bubbleRow(e.from === e.deviceName, avatar(e.from, p, 39), textBubble(e.text)),
    ).join('') + '</main>';
}

// A receipt is a view of the accepted payment, never a second message or bill.
function paymentReceipt(p, event, original) {
    const mine = event.from === p.owner;
    const red = original.format === 'red';
    const source = red ? '微信红包' : '微信转账';
    const amount = '¥' + dollars(original.cents);
    const card = btn(
        'payment',
        source + '已收款 ' + amount + '，查看详情',
        '<span class="cashline">' + paymentArt(red, 'accept') + '<span><strong>' + amount +
            '</strong><small>已收款</small></span></span><span class="cashfoot">' + source + '</span>',
        original.id,
        'payment cash-receipt' + (red ? ' red-receipt' : ''),
    );
    return '<div class="brow' + (mine ? ' out' : '') + '">' + showAvatar(p, event.from, 39) +
        '<div class="content">' + card + '</div></div>';
}

export function storyBar(v) {
    if (!v.scene) return '';
    return btn('story', v.story || v.inline?.active ? '查看最新剧情' : '收起手机查看最新剧情',
        icon('BookOpen', 18) + '<span>' + esc(v.scene) + '</span>' + icon('ChevronRight', 16), '', 'story');
}

export function dialogue(v, head) {
    const p = v.p,
        w = v.who,
        d = p.draft(w),
        busy = p.pending?.who === w;
    if (!v.story || v.readingWeChat) p.seen(p.history(w));
    let previous = '';
    const entries = p.timeline.stream.filter((e) =>
        (!v.story || v.story.includes(e)) &&
        e.owner === p.owner && ['msg', 'action', 'music', 'friendAccept'].includes(e.kind) && (e.to === w || e.from === w));
    // A reply may confirm the friendship after the previous user floor
    // already supplied the very first payment. Leave source anchors intact.
    const added = entries.findIndex((e) => e.kind === 'friendAccept' && e.source);
    if (added > 0 && entries.slice(0, added).every((e) => e.from === p.owner && e.ix === entries[added].ix - 1))
        entries.unshift(...entries.splice(added, 1));
    const messages = entries.map((e) => {
            if (e.kind === 'friendAccept')
                return '<div class="note">你已添加了' + esc(w) + '，现在可以开始聊天了。</div>';
            if (e.kind === 'music')
                return btn(
                    'music',
                    '返回播放器',
                    icon('Headphones', 15) + '<span>' + esc(e.text) + '</span>',
                    w,
                    'note m-snapshot',
                );
            if (e.kind === 'action') {
                if (!['accept', 'refund'].includes(e.op)) return '';
                const orig = p.timeline.messages.get(e.target);
                if (!orig) return '';
                if (e.op === 'accept') {
                    const time = e.time && e.time !== previous ? '<time>' + esc(e.time) + '</time>' : '';
                    previous = e.time;
                    return time + paymentReceipt(p, e, orig);
                }
                const name = (n) => (n === p.owner ? '你' : n);
                const text =
                    name(e.from) +
                    '退回了' +
                    name(orig.from) +
                    '的' +
                    (orig.format === 'red' ? '红包' : '转账');
                return btn('payment', '查看详情', esc(text), orig.id, 'note receipt');
            }
            const divider = e.time && previous !== e.time ? '<time>' + esc(e.time) + '</time>' : '';
            previous = e.time;
            return divider + bubble(v, e);
        })
        .join('');
    const bg = fileUrl(p.profile(w).background);
    return (
        head +
        ((v.music || v.ui?.music)?.banner(w) || '') +
        `<main class="dialogue ${bg ? 'has-bg' : ''}" ${bg ? 'style="background-image:url(' + esc(bg) + ')"' : ''}>
       ${messages || '<div class="empty intro">给 ' + esc(w) + ' 发一条微信吧</div>'}
       ${d.queue.map((item, i) => bubble(v, { ...(typeof item === 'string' ? { text: item } : item), from: p.owner }, i)).join('')}
       ${busy ? '<div class="typing"><i></i><i></i><i></i></div>' : ''}</main>
       ${storyBar(v)}
       ${
           p.guest
               ? ''
               : `<div class="composer">${quick('audio', '语音消息', 'AudioLines', 'mic')}
       <textarea id="draft" aria-label="微信消息" maxlength="1200" rows="1" placeholder="发消息…">${esc(d.text)}</textarea>
       ${quick('faces', '表情与表情包', v.panel && v.panel !== 'plus' ? 'ChevronDown' : 'Smile')}
       ${quick('plus', '更多功能', v.panel === 'plus' ? 'ChevronDown' : 'CirclePlus', 'extra')}
       ${btn('send', '发送', '发送', '', 'send')}</div>
       ${d.quote ? '<div class="quote-edit">' + quoteBody(p, d.quote, true) + btn('unquote', '取消引用', icon('X', 17)) + '</div>' : ''}
       ${panel(v)}`
       }`
    );
}
export function lookup(v, heading) {
    const p = v.p,
        stars = v.route === 'stars';
    const log = p.timeline.stream
        .filter(
            (x) =>
                x.kind === 'msg' &&
                x.owner === p.owner &&
                !x.recalled &&
                (stars ? p.db.stars.includes(x.id) : x.from === v.who || x.to === v.who),
        )
        .reverse();
    return (
        heading +
        '<main class="pad results">' +
        '<div class="search"><label>' +
        icon('Search', 16) +
        '<input placeholder="搜索" aria-label="搜索记录" id="filter"></label></div>' +
        log
            .map(
                (e) =>
                    `<div data-find="${esc(e.from + ' ' + e.to + ' ' + preview(e, p.owner))}">${btn('locate', '定位消息', avatar(e.from, p, 36) + '<span><b>' + esc(e.from) + ' → ' + esc(e.to) + '　' + esc(e.time) + '</b>' + esc(preview(e, p.owner)) + (cash(e) ? ' · ' + (e.receipt === 'accept' ? '已领取' : e.receipt ? '已退回' : '待领取') : '') + '</span>', e.id, 'result')}</div>`,
            )
            .join('') +
        '<div id="notfound" class="empty" ' +
        (log.length ? 'hidden' : '') +
        '>暂无匹配记录</div></main>'
    );
}
