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
            const note = e.text || '请求添加你为微信好友';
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
