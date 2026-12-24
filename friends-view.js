import { relationLabel } from './relations.js';
import { avatar, btn, esc, icon } from './art.js';

export function waiting(p) {
    if (p.guest) return 0;
    let n = 0;
    for (const e of p.timeline.friends.values()) if (!e.accepted) n++;
    return n;
}

export function friendsLink(p, people) {
    if (p.guest) return '';
    const count = waiting(p);
    if (!people && !count) return '';
    return (
        '<div data-find="新的朋友 好友申请">' +
        btn(
            'newFriends',
            '新的朋友',
            '<i class="friend-icon">' +
                icon('UserRoundPlus', 23, 2.1) +
                '</i>' +
                '<span>新的朋友</span>' +
                (count ? '<i class="friend-number">' + count + '</i>' : '') +
                icon('ChevronRight', 17),
            '',
            'friend-link',
        ) +
        '</div>'
    );
}

export function friendPage(p, focus) {
    if (p.guest) return '';
    const requests = [...p.timeline.friends.values()].reverse().filter((e) => !focus || e.id === focus);
    if (!focus) p.seen(requests);
    const rows = requests
        .sort((a, b) => Number(!!a.accepted) - Number(!!b.accepted))
        .map((e) => {
            const note = e.outgoing ? '对方已通过你的好友申请' : e.text || '请求添加你为微信好友';
            const state = e.accepted ? '<span>已添加</span>' : '<b>查看</b>';
            return btn(
                e.accepted ? 'chat' : 'verifyFriend',
                e.accepted ? '与' + e.from + '聊天' : '查看' + e.from + '的好友申请',
                avatar(e.from, p, 48) +
                    '<div><strong>' +
                    esc(e.from) +
                    '</strong><small>' +
                    esc(note) +
                    '</small></div>' +
                    state,
                e.accepted ? e.from : e.id,
                'friend-row',
            );
        })
        .join('');
    return (
        '<main class="friend-page">' +
        (rows ? '<div class="friend-title">好友申请</div>' + rows : '<div class="empty">暂无好友申请</div>') +
        '</main>'
    );
}

export function verifyFriend(v, id) {
    const p = v.p;
    const e = [...p.timeline.friends.values()].find((x) => x.id === id);
    if (!e || e.accepted || p.guest || !p.current()) return v.tip('这条好友申请已失效');
    v.tools.sheet(
        '朋友验证',
        '<div class="friend-check"><div>' +
            avatar(e.from, p, 52) +
            '<div><b>' +
            esc(e.from) +
            '</b><small>请求添加你为微信好友</small></div></div>' +
            (e.text ? '<p><b>' + esc(e.from) + '：</b>' + esc(e.text) + '</p>' : '') +
            '<small>通过验证后，你们可以在微信里聊天。</small>' +
            btn('acceptFriend', '通过验证', '通过验证', e.id, 'done') +
            btn('cancel', '暂不处理', '暂不处理', '', 'friend-later') +
            '</div>',
    );
}

const operations = {
    delete: ['删除好友', '从通讯录和聊天列表移除，清空草稿与待发消息。重新加回后可以查看以前的聊天记录。', '确认删除'],
    block: ['加入黑名单', '暂停私聊和朋友圈互动，对方无法发来好友申请。聊天记录保留，可在通讯录的黑名单中解除。', '确认拉黑'],
    unblock: ['解除拉黑', '移出你的黑名单，保留先前的聊天记录。期间被拦截的消息不会补发。', '解除拉黑'],
    restore: ['重新添加好友', '恢复到通讯录和聊天列表，可以继续查看以前的聊天记录。', '重新添加'],
    request: ['发送好友申请', '申请将随下一轮正文交给对方。通过验证后才能继续私聊。', '发送申请'],
};

export function friendTools(p, who) {
    if (p.guest) return '';
    const s = p.relation(who);
    if (s?.blocked || s?.deleted) return '';
    return '<section class="friend-tools">' +
        btn('friend-block', '加入黑名单', '加入黑名单', who) +
        btn('friend-delete', '删除好友', '删除好友', who, 'remove-friend') + '</section>';
}

function managedList(p, blocked) {
    const names = [];
    for (const [who, state] of p.timeline.relations)
        if (blocked ? state.blocked : state.deleted) names.push(who);
    return names;
}

export function managementLinks(p) {
    if (p.guest || !p.timeline.relations.size) return '';
    return [true, false].map((blocked) => {
        const count = managedList(p, blocked).length;
        if (!count) return '';
        const name = blocked ? '黑名单' : '已删除的好友';
        return '<div data-find="' + name + '">' + btn(blocked ? 'blacklist' : 'removedFriends', name,
            '<i class="friend-icon ' + (blocked ? 'blocked' : 'removed') + '">' +
            icon(blocked ? 'Ban' : 'UserRoundMinus', 22) + '</i><span>' + name + '</span><small>' +
            count + '</small>' + icon('ChevronRight', 17), '', 'friend-link') + '</div>';
    }).join('');
}

export function managedPage(p, blocked) {
    if (p.guest) return '';
    const rows = managedList(p, blocked).map((who) => {
        const verify = p.needsVerification(who);
        const action = verify ? 'newFriends' : blocked ? 'friend-unblock' : 'friend-restore';
        const label = verify ? '查看申请' : blocked ? '解除拉黑' : '重新添加';
        return btn(action, label + ' · ' + who,
            avatar(who, p, 44) + '<div><strong>' + esc(who) + '</strong><small>' +
            (verify ? '对方发来了好友申请' : blocked ? '已加入黑名单' : '聊天记录已保留') +
            '</small></div><b>' + label + '</b>', verify ? '' : who, 'friend-row');
    }).join('');
    return '<main class="friend-page">' + (rows || '<div class="empty">暂无联系人</div>') + '</main>';
}

export function relationBar(p, who) {
    const state = p.relation(who);
    if (!state || p.guest) return '';
    const op = state.blocked ? 'unblock' : state.deleted ? 'restore' :
        !state.blockedMe && state.deletedMe && !state.request ? 'request' : '';
    return '<div class="friend-status" role="status"><span>' + relationLabel(state) + '</span>' +
        (op ? btn('friend-' + op, operations[op][0], operations[op][0], who) : '') + '</div>';
}

export function manageFriendSheet(v, op, who) {
    const p = v.p;
    if (!Object.hasOwn(operations, op) || !p.enabled || p.guest || !p.current()) return;
    if (p.pending || p.generating || p.writing) return v.tip('请等本次回复结束');
    const [title, detail, action] = operations[op];
    const state = p.relation(who);
    const stillLimited = (op === 'restore' || op === 'unblock') && (state?.deletedMe || state?.blockedMe);
    v.tools.sheet(title, '<div class="friend-check"><div>' + avatar(who, p, 48) + '<div><b>' +
        esc(who) + '</b><small>' + (relationLabel(state) || '微信好友') + '</small></div></div><p>' + detail +
        (stillLimited ? '对方的设置仍然有效。' : '') + '</p>' +
        (op === 'request' ? '<textarea id="friend-note" aria-label="验证消息" placeholder="验证消息（选填）" maxlength="160"></textarea>' : '') +
        btn('friend-confirm', action, action, op, 'done' + (op === 'delete' || op === 'block' ? ' caution' : '')) +
        btn('cancel', '取消', '取消', '', 'friend-later') + '</div>');
    v.friendEdit = { who, op, serial: p.serial, at: p.timeline.last };
}

export function confirmFriendEdit(v, op, button) {
    const p = v.p, edit = v.friendEdit;
    if (!edit || edit.op !== op || !v.sheet.contains(button) || edit.serial !== p.serial) return;
    if (p.pending || p.generating || p.writing) return v.tip('请等本次回复结束');
    const { who } = edit;
    const note = v.$('#friend-note')?.value || '';
    v.dismiss();
    if (!p.manageFriend(who, op, note, edit.at))
        return v.tip('好友状态已变化，请重新查看');
    if (op === 'delete' || op === 'block') {
        v.stack = [];
        v.go('people', '', true);
    } else if (op === 'request') v.paint(true);
    else v.openThread(who);
}
