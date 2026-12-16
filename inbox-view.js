import { avatar, btn, esc, icon } from './art.js';
import { inboxItems, groupThread, groupDraft } from './inbox.js';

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
function stats(e, list = false) {
    const count = e.replies || e.comments?.length;
    return [
        !list && e.views && e.views + ' 浏览',
        count != null && count + (e.channel === '论坛' ? ' 回复' : ' 回应'),
        e.likes != null && e.likes + ' 赞',
    ].filter(Boolean).join('　');
}
function listing(p, e) {
    const mail = e.channel === '邮件';
    const board = e.board || (e.channel === '论坛' ? '本地讨论' : '小组讨论');
    const heading = mail ? e.from : board;
    const extra = mail
        ? e.files?.length
            ? e.files.length + ' 个附件'
            : ''
        : e.from + '　·　' + stats(e, true);
    return btn(
        'inboxItem',
        e.title || e.from,
        '<span class="inbox-meta">' +
            (unread(p, e) ? '<i></i>' : '') +
            '<b>' +
            esc(heading) +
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
function detail(p, e) {
    p.seen([e]);
    if (e.channel === '邮件') {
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
    const forum = e.channel === '论坛';
    const all = [e, ...(e.comments || [])];
    return (
        '<div class="inbox-detail"><h2>' +
        esc(e.title) +
        '</h2>' +
        all
            .map((r, i) => {
                const quote = r.replyTo && all[r.replyTo - 1];
                return (
                    '<div class="inbox-author">' +
                    avatar(r.from, p, 29) +
                    '<b>' +
                    esc(r.from) +
                    (r.from === e.from ? '<em>楼主</em>' : '') +
                    '</b><time>' +
                    (i === 0 ? esc(e.displayTime || e.time) : r.likes != null ? r.likes + ' 赞' : '') +
                    (forum ? '　' + (i + 1) + ' 楼' : '') +
                    '</time></div>' +
                    (r.quote
                        ? '<blockquote>' + esc(r.quote) + '</blockquote>'
                        : quote
                          ? '<blockquote>' +
                            (forum ? '回复 ' + r.replyTo + ' 楼　' : '') +
                            esc(quote.from + '　' + quote.text.slice(0, 100)) +
                            '</blockquote>'
                          : '') +
                    '<p>' +
                    esc(r.text) +
                    '</p>' +
                    (i === 0 && e.pic
                        ? '<div class="inbox-pic">' + icon('Image', 20) + esc(e.pic) + '</div>'
                        : '') +
                    (i === 0 && (e.views || e.replies || e.likes != null || e.comments?.length)
                        ? '<small class="inbox-stats">' + esc(stats(e)) + '</small>'
                        : '')
                );
            })
            .join('') +
        '</div>'
    );
}

export function inboxView(v, header, badge) {
    const { p, channel: name } = v;
    if (v.route === 'groupThread') return groupView(v, header);
    const records = inboxItems(p, name).reverse();
    let heading = shortName(name),
        body;
    if (v.route === 'inboxItem') {
        const e = records.find((r) => r.id === v.inboxId);
        if (e?.board) heading = e.board;
        body = e ? detail(p, e) : '<div class="empty">这条记录已不在当前剧情</div>';
    } else if (!records.length) body = empty(name);
    else if (name === '微信群')
        body = groupRows(p, badge, new Map(records.map((r, i) => [r.id, i])))
            .sort((a, b) => a.order - b.order)
            .map((r) => r.html)
            .join('');
    else body = records.map((e) => listing(p, e)).join('');
    return header(esc(heading)) + '<main class="inbox inbox-' + scheme[name] + '">' + body + '</main>';
}

function groupView(v, header) {
    const { p, group } = v;
    const thread = groupThread(p, group);
    if (!thread.length) return header(esc(group)) + '<main class="empty">此群聊已不在当前剧情</main>';
    p.seen(thread);
    const member = thread.at(-1).member;
    const draft = groupDraft(p, group);
    const pending = p.world.inboxJob?.group === group;
    const row = (from, text, queued = '') =>
        '<div class="group-bubble' +
        (from === p.owner ? ' mine' : '') +
        '">' +
        avatar(from, p, 35) +
        '<div>' +
        (from !== p.owner ? '<small>' + esc(from) + '</small>' : '') +
        '<p>' +
        esc(text) +
        '</p></div>' +
        queued +
        '</div>';
    const messages = thread
        .map(
            (e, i) =>
                (e.member !== thread[i - 1]?.member && (i || !e.member)
                    ? '<time>' + (e.member ? '已加入群聊' : '群聊小剧场 · 仅供旁观') + '</time>'
                    : '') +
                (e.time && e.time !== thread[i - 1]?.time ? '<time>' + esc(e.time) + '</time>' : '') +
                row(e.from, e.text),
        )
        .join('');
    const staged =
        draft?.queue
            .map((text, i) =>
                row(
                    p.me,
                    text,
                    pending
                        ? ''
                        : btn('groupRemove', '移除待发消息', icon('X', 15), String(i), 'group-remove'),
                ),
            )
            .join('') || '';
    const action = pending ? '回复中…' : draft?.queue.length && !draft.text.trim() ? '确认发送' : '发送';
    const composer =
        member && !p.guest
            ? '<div class="group-compose"><textarea rows="1" id="groupDraft" maxlength="1200" placeholder="发消息…" ' +
              (pending ? 'disabled' : '') +
              '>' +
              esc(draft?.text) +
              '</textarea><button data-act="groupSend" ' +
              (pending ? 'disabled' : '') +
              '>' +
              action +
              '</button></div>'
            : '';
    return header(esc(group)) + '<main class="group-messages">' + messages + staged + '</main>' + composer;
}

export function groupAction(v, action, arg) {
    const { p, group } = v;
    if (v.route !== 'groupThread' || p.world.inboxJob?.group === group || !p.current()) return;
    p.refresh();
    const draft = groupDraft(p, group);
    if (!draft) return v.paint(true);
    if (action === 'groupRemove') draft.queue.splice(Number(arg), 1);
    else if (draft.text.trim()) {
        if (draft.queue.length >= 20) return v.tip('请先确认发送这组消息');
        draft.queue.push(draft.text.trim());
        draft.text = '';
    } else if (draft.queue.length) return p.world.fillInbox('微信群', group);
    p.save();
    v.paint();
}
