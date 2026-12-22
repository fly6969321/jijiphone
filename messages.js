// A draft may still be a v0.1 string. Only local messages can carry an attachment URL.
// Model-produced message strings always pass through decode(), never into media src.
export const labels = [
    '收到',
    '贴贴',
    '气鼓鼓',
    '晚安',
    '哈哈哈',
    '委屈',
    '想你',
    '好耶',
    '震惊',
    '求求了',
    '摸摸头',
    '吃瓜',
];
export const cash = (e) => e?.format === 'red' || e?.format === 'transfer';
export const reactionIcons = ['❤️', '👍🏻', '😂', '🥺', '😮', '😡'];
export const dollars = (cents) => (cents / 100).toFixed(2);
export function money(s) {
    const m = /^(\d{1,8})(?:\.(\d{1,2}))?$/.exec(String(s).trim());
    if (!m) return 0;
    return Number(m[1]) * 100 + Number((m[2] || '').padEnd(2, '0'));
}
export function packet(format, cents, note) {
    if (!['red', 'transfer'].includes(format) || !Number.isSafeInteger(cents) || cents < 1 || cents > 9999999999)
        return null;
    note =
        String(note || '')
            .trim()
            .slice(0, 120) || (format === 'red' ? '恭喜发财，大吉大利' : '转账给你');
    return {
        format,
        cents,
        note,
        text: '[' + (format === 'red' ? '红包' : '转账') + '] ¥' + dollars(cents) + '（' + note + '）',
    };
}
// Draft positions are reused after sending or removing an item. A caption
// follows the draft object, not the next recording at the same position.
export function transcriptKey(v, id) {
    return /^draft-\d+$/.test(id) ? v.p.draft(v.who).queue[Number(id.slice(6))] : id;
}
export function voiceWidth(seconds) {
    return (
        Math.round(62 + (163 * Math.log1p(Math.max(0, Math.min(60, seconds) - 1) / 14)) / Math.log1p(59 / 14)) +
        'px'
    );
}
export function card(format, note, media = '', seconds = 0) {
    const label = {
        voice: '语音',
        photo: '图片',
        sticker: '表情包',
        place: '位置',
        contact: '名片',
        pat: '拍一拍',
    }[format];
    const content = String(note || '').trim();
    const body = format === 'sticker' ? content : content.slice(0, 500);
    if (typeof label !== 'string') return null;
    const item = {
        format,
        note: body,
        text: '[' + label + '] ' + (body || (format === 'voice' ? '没有提供文字内容' : '没有提供图片说明')),
    };
    if (media) item.media = media;
    if (format === 'voice')
        item.seconds = Math.min(60, Math.max(1, Math.round(Number(seconds) || Array.from(body).length / 4)));
    return item;
}
export function decode(raw) {
    if (typeof raw !== 'string') return raw;
    const text = raw.trim();
    if (/^[【\[]拍一拍[】\]]/.test(text))
        return card('pat', text.replace(/^[【\[]拍一拍[】\]]\s*/, '') || '拍了拍你');
    const match =
        /^\s*[【\[](微信红包|红包|微信转账|转账)[\]】]\s*[:：]?\s*[¥￥]?\s*((?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d{1,2})?)(?![\d.,]|[eE][+-]?\d)\s*元?\s*(?:请收款|请查收|请领取)?\s*([\s\S]*)$/.exec(
            text,
        );
    if (match) {
        const result = packet(
            match[1].endsWith('红包') ? 'red' : 'transfer',
            money(match[2].replaceAll(',', '')),
            match[3].replace(/^[（(](.*)[)）]$/, '$1').replace(/^[:：]\s*/, ''),
        );
        if (result) return result;
    }
    const m =
        /^[【\[](语音|表情包|表情|图片|照片|位置|名片)(?:\s*(\d{1,2})[秒"″]?)?[\]】]\s*[:：]?\s*([\s\S]+)$/.exec(
            text,
        );
    if (m)
        return card(
            {
                语音: 'voice',
                表情包: 'sticker',
                表情: 'sticker',
                图片: 'photo',
                照片: 'photo',
                位置: 'place',
                名片: 'contact',
            }[m[1]],
            m[3],
            '',
            m[2],
        );
    return { text };
}
export function summary(item) {
    if (typeof item === 'string') return item;
    if (item?.recalled) return '已撤回一条消息';
    return item?.text || '';
}
export function preview(item, owner) {
    if (item?.recalled) return summary(item);
    if (item?.format === 'red' && item.to === owner && item.receipt !== 'accept') return '[微信红包] ' + item.note;
    if (item?.format === 'photo' || /^[【\[](图片|照片)[】\]]/.test(item?.text || '')) return '[图片]';
    if (item?.format === 'voice') return '[语音] ' + item.seconds + '″';
    return summary(item);
}
// Preserve a short preview of an incoming source quote across third-party
// formatting changes. Never persist an extra copy of a retractable user message.
export function quoteSnapshot(ref, me) {
    if (!ref?.source || ref.to !== me || ref.recalled) return {};
    return { quotePreview: { from: ref.from, to: me, text: preview(ref, me).slice(0, 128) } };
}
export function quoted(item, history, who) {
    const ref = history.get(item.quote);
    if (ref) return ref;
    const snap = item.quotePreview;
    if (snap?.from && snap.from === (item.to || who) && (!item.from || item.from === snap.to)) return snap;
}
export function messageText(item) {
    return item?.format === 'sticker' && item.meaning ? item.text + '（释义：' + item.meaning + '）' : item.text;
}
export function asMessage(who, raw, history) {
    const item = typeof raw === 'string' ? { text: raw } : raw;
    if (item.recalled) return '撤回了一条消息，内容不再显示';
    const ref = item.quote && quoted(item, history, who);
    const intro = item.quote
        ? ref &&
          !ref.recalled &&
          [ref.from, ref.to].includes(who) &&
          (!item.to || [ref.from, ref.to].includes(item.to))
            ? '引用' + ref.from + '「' + summary(ref).slice(0, 120) + '」回复：'
            : '引用的消息已失效，回复：'
        : '';
    return intro + messageText(item);
}
export function actionText(e, original) {
    if (e.op === 'recall') return e.from + ' 撤回了一条微信消息';
    if (!original || original.recalled) return '';
    if (e.op === 'react')
        return (
            e.from +
            (e.icon ? ' 回应了 ' + e.icon : ' 取消了表情回应') +
            '「' +
            summary(original).slice(0, 70) +
            '」'
        );
    if (e.op === 'listen') return e.from + ' 已播放语音';
    const type = original.format === 'red' ? '红包' : '转账';
    return (
        e.from +
        (e.op === 'accept' ? ' 已领取' : ' 已退回') +
        original.from +
        '的' +
        type +
        ' ¥' +
        dollars(original.cents) +
        '（' +
        original.note +
        '）'
    );
}
// Apply receipts and recalls only to the current branch and the original participants.
export function applyAction(a, origin) {
    if (
        !origin ||
        origin.owner !== a.owner ||
        origin.recalled ||
        !((a.from === origin.from && a.to === origin.to) || (a.from === origin.to && a.to === origin.from))
    )
        return false;
    if (a.op === 'recall') {
        if (a.from !== origin.from || cash(origin)) return false;
        origin.recalled = true;
        origin.text = '已撤回一条消息';
        delete origin.share;
        delete origin.media;
        delete origin.stickerUrl;
        delete origin.meaning;
        delete origin.builtin;
        delete origin.note;
        delete origin.quote;
        delete origin.reaction;
    } else if (a.op === 'react' && (a.from === origin.from || a.from === origin.to)) {
        origin.reaction = a.icon;
    } else if (a.op === 'listen' && origin.format === 'voice' && origin.to === a.from && !origin.played) {
        origin.played = true;
    } else if (['accept', 'refund'].includes(a.op) && origin.to === a.from && cash(origin) && !origin.receipt) {
        origin.receipt = a.op;
    } else return false;
    return true;
}
export const directions =
    '特殊微信每条单发，格式可用 [红包] ¥88.00（祝福）、[转账] ¥520.00（备注）、[语音] 原话、[图片] 画面描述、[位置] 地名、[名片] 联系人姓名、[拍一拍] 拍了拍你、[音乐] 《歌名》 · 歌手。分享歌曲不代表已播放。看不见或听不到的内容别猜。{{char}}发给{{user}}的钱由{{user}}决定是否收取。';
