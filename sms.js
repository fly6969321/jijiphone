import { btn, esc, icon } from './art.js';

// SMS comes from the current story branch. A contact need not be a WeChat friend.
export const smsPeer = (e) => (e.from === (e.deviceName || e.owner) ? e.to || e.owner : e.from);
const text = (e) => [e.title, e.text].filter(Boolean).join('\n');

export function smsMessages(p, thread) {
    return thread.map((e, i) =>
        (e.time && e.time !== thread[i - 1]?.time ? '<time>' + esc(e.time) + '</time>' : '') +
        '<div class="sms-bubble' + (e.from === (e.deviceName || p.owner) ? ' outgoing' : '') + '">' + esc(text(e)) + '</div>',
    ).join('');
}
export function smsView(v, header, extra = '') {
    const { p } = v;
    const messages = p.timeline.stream.filter(
        (e) => e.owner === p.owner && e.kind === 'record' && e.channel === '短信' && p.timeline.currentIds.has(e.id),
    );
    if (v.route === 'smsThread') {
        const thread = messages.filter((e) => smsPeer(e) === v.smsWho);
        p.seen(thread);
        const rows = smsMessages(p, thread);
        return (
            header(v.smsWho) +
            '<main class="sms-dialogue">' +
            (rows + extra || '<div class="empty">这段剧情中暂无短信</div>') +
            '</main>'
        );
    }

    const threads = new Map();
    for (const entry of messages) {
        const who = smsPeer(entry);
        const unread =
            (threads.get(who)?.unread || 0) +
            Number(!entry.silent && entry.from !== p.owner && !p.read.has(entry.id));
        threads.delete(who);
        threads.set(who, { entry, unread });
    }
    const rows = Array.from(threads)
        .reverse()
        .map(([who, { entry, unread }]) => {
            const title = who + (unread ? '，' + unread + ' 条未读' : '');
            return btn(
                'smsThread',
                title,
                '<i class="sms-mark' +
                    (unread ? ' unread' : '') +
                    '"></i>' +
                    '<i class="sms-person">' +
                    icon('UserRound', 26) +
                    '</i>' +
                    '<span class="sms-summary"><b>' +
                    esc(who) +
                    '</b><time>' +
                    esc(entry.time || '') +
                    '</time>' +
                    icon('ChevronRight', 14) +
                    '<span>' +
                    esc(text(entry)) +
                    '</span></span>',
                who,
                'sms-row',
            );
        })
        .join('');
    return (
        header('短信') +
        '<main class="sms-inbox">' +
        (rows + extra ||
            '<div class="sms-empty">' +
                icon('MessageCircle', 42) +
                '<b>暂无短信</b><span>剧情里的短信会显示在这里</span></div>') +
        '</main>'
    );
}
