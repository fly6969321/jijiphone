import { avatar, btn, esc, icon } from './art.js';
import { fileUrl } from './attachments.js';
import { discussionView } from './discussion-view.js';
import { isDiscussion, inboxItems, groupThread } from './inbox.js';

const unread = (p, e) => !e.silent && e.from !== p.owner && !p.read.has(e.id);
const shortName = (name) => (name === '邮件' ? '邮箱' : name === '微信群' ? '群聊' : name);
const scheme = { 微信群: 'groups', 邮件: 'mail', 豆瓣小组: 'douban', 论坛: 'forum' };

export function groupRows(p, badge, index) {
    const groups = new Map();
    for (const e of inboxItems(p, '微信群')) {
        if (!groups.has(e.title)) groups.set(e.title, []);
        groups.get(e.title).push(e);
    }
    return [...groups].map(([who, thread]) => {
        const last = thread.at(-1);
        const preview = last.from + '：' + last.text;
        const faces = [...new Set(thread.map((e) => e.from).concat(last.members))].slice(0, 4);
        const picture =
            faces.length > 1 ? faces.map((name) => avatar(name, p, 20)).join('') : icon('UsersRound', 27);
        const body =
            '<div class="withBadge"><i class="group-picture">' +
            picture +
            '</i>' +
            badge(thread.filter((e) => unread(p, e)).length) +
            '</div>' +
            '<div class="lines"><div><b>' +
            esc(who) +
            '</b><time>' +
            esc(last.time) +
            '</time></div>' +
            '<span>' +
            (last.member ? '' : '［旁观］') +
            esc(preview) +
            '</span></div>';
        return {
            who,
            order: index.get(last.id),
            html:
                '<div data-find="' +
                esc(who + ' ' + preview) +
                '">' +
                btn('groupThread', who, body, who, 'thread') +
                '</div>',
        };
    });
}

function empty(name) {
    return (
        '<div class="inbox-empty">' +
        icon(name === '邮件' ? 'Mail' : 'MessagesSquare', 36) +
        '<p>暂无' + shortName(name) + '</p></div>'
    );
}
function mailRow(p, e) {
    const extra = e.files?.length ? e.files.length + ' 个附件' : '';
    return btn(
        'inboxItem',
        e.title || e.from,
        '<span class="inbox-meta">' +
            (unread(p, e) ? '<i></i>' : '') +
            '<b>' +
            esc(e.from) +
            '</b><time>' +
            esc(e.displayTime || e.time) +
            '</time></span>' +
            (e.title ? '<strong>' + esc(e.title) + '</strong>' : '') +
            (e.text ? '<span class="inbox-snippet">' + esc(e.text) + '</span>' : '') +
            (extra ? '<small>' + esc(extra) + '</small>' : ''),
        e.id,
        'inbox-row',
    );
}
export function mailDetail(p, e) {
    return (
        '<div class="inbox-detail"><h2>' +
        esc(e.title || '（无主题）') +
        '</h2><div class="inbox-author">' +
        avatar(e.from, p, 34) +
        '<div><b>' +
        esc(e.from) +
        '</b>' +
        (e.recipient ? '<small>发给 ' + esc(e.recipient) + '</small>' : '') +
        '</div><time>' +
        esc(e.displayTime || e.time) +
        '</time></div>' +
        '<p>' +
        esc(e.text) +
        '</p>' +
        (e.files || [])
            .map((f) => '<div class="mail-file">' + icon('Receipt', 20) + esc(f) + '</div>')
            .join('') +
        '</div>'
    );
}

export function inboxView(v, header, badge, extra = '') {
    const { p, channel: name } = v;
    if (v.route === 'groupThread') return groupView(v, header);
    const records = inboxItems(p, name).reverse();
    if (isDiscussion(name)) {
        if (extra) return header(name) + '<main class="pad"><section>' +
            records.map((e) => mailRow(p, e)).join('') + extra + '</section></main>';
        const entry = v.route === 'inboxItem' ? records.find((r) => r.id === v.inboxId) : records[0];
        if (entry) return discussionView(v, entry);
        return header(name) + '<main class="inbox inbox-' + scheme[name] + '">' + empty(name) + '</main>';
    }
    const heading = shortName(name);
    let body;
    if (v.route === 'inboxItem') {
        const e = records.find((r) => r.id === v.inboxId);
        if (e) p.seen([e]);
        body = e ? mailDetail(p, e) : '<div class="empty">这条记录已不在当前剧情</div>';
    } else if (!records.length) body = extra ? '' : empty(name);
    else if (name === '微信群')
        body = groupRows(p, badge, new Map(records.map((r, i) => [r.id, i])))
            .sort((a, b) => a.order - b.order)
            .map((r) => r.html)
            .join('');
    else body = records.map((e) => mailRow(p, e)).join('');
    return header(heading) + '<main class="inbox inbox-' + scheme[name] + '">' + body + extra + '</main>';
}

function groupRow(p, from, text, owner = p.owner) {
    return (
        '<div class="group-bubble' +
        (from === owner ? ' mine' : '') +
        '">' +
        avatar(from, p, 35) +
        '<div>' +
        (from !== owner ? '<small>' + esc(from) + '</small>' : '') +
        '<p>' +
        esc(text) +
        '</p></div>' +
        '</div>');
}
export function groupMessages(p, thread) {
    return thread
        .map(
            (e, i) =>
                (e.time && e.time !== thread[i - 1]?.time ? '<time>' + esc(e.time) + '</time>' : '') +
                groupRow(p, e.from, e.text, e.deviceName),
        )
        .join('');
}
function groupView(v, header) {
    const { p, group } = v;
    const thread = groupThread(p, group);
    if (!thread.length) return header(group) + '<main class="empty">此群聊已不在当前剧情</main>';
    const member = thread.at(-1).member;
    if (member) p.seen(thread);
    const messages = groupMessages(p, thread);
    const canEdit = member && !p.guest;
    const bg = canEdit && fileUrl(p.profile(group).groupBackground);
    const change = canEdit ? btn('groupBg', '群聊背景', icon('Image', 20), '', 'hit') : '';
    return header(group, change) +
        `<main class="group-messages${bg ? ' has-bg' : ''}"${bg ? ' style="background-image:url(' + esc(bg) + ')"' : ''}>` +
        messages + '</main>';
}
