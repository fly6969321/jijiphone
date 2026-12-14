import { avatar, btn, esc, icon } from './art.js';
import { hash } from './engine.js';
import { formatCount } from './social.js';

const tab = (id, label, active, body = esc(label)) => btn('w-tab', label, body, id, active ? 'on' : '');
const control = (action, label, glyph, id = '', css = '') =>
    btn('w-' + action, label, icon(glyph, 22), id, 'w-hit ' + css);
const xhsNav = [
    ['feed', '首页'],
    ['shop', '购物'],
    ['publish', '发布'],
    ['inbox', '消息'],
    ['mine', '我'],
];
const wbNav = [
    ['feed', '首页', 'Home'],
    ['topics', '超话', 'Hash'],
    ['hot', '发现', 'Search'],
    ['inbox', '消息', 'Mail'],
    ['mine', '我', 'UserRound'],
];
const profileTabs = ['mine', 'saved', 'liked'];

export function socialNav(ui) {
    const { app, p, tab: key } = ui;
    const red = app === 'xhs';
    const selected = profileTabs.includes(key) ? 'mine' : ['near', 'follow'].includes(key) ? 'feed' : key;
    const count = p.guest ? 0 : p.unbox().filter((e) => e.app === app && e.kind === 'activity').length;
    const items = (red ? xhsNav : wbNav).filter(([id]) => !p.guest || ['feed', 'hot', 'topics'].includes(id));
    return (
        '<div class="w-nav social-nav">' +
        items
            .map(([id, label, g]) => {
                if (id === 'publish') return btn('w-tab', label, icon('Plus', 23), id, 'write');
                const badge = id === 'inbox' && count ? '<i>' + count + '</i>' : '';
                return tab(
                    id,
                    id === 'hot' ? '发现 · 微博热搜' : label,
                    id === selected,
                    (g ? icon(g, 21) : '') + '<span>' + label + '</span>' + badge,
                );
            })
            .join('') +
        '</div>'
    );
}
export function searchBar(ui) {
    return (
        '<div class="w-search">' +
        control('closeSearch', '返回', 'ChevronLeft') +
        '<label>' +
        icon('Search', 17) +
        '<input id="w-query" type="search" maxlength="80" aria-label="搜索" placeholder="' +
        (ui.app === 'xhs' ? '搜笔记、作者或话题' : '搜索微博、用户') +
        '" value="' +
        esc(ui.search) +
        '"></label>' +
        btn('w-search', '搜索', '搜索') +
        '</div>'
    );
}
function top(ui) {
    const { p, app, tab: key, channel } = ui;
    const red = app === 'xhs';
    const follow = p.guest ? '' : tab('follow', '关注', key === 'follow');
    const homeLabel = red ? '发现' : '推荐';
    const home =
        !p.guest && key === 'feed' && channel === 'all'
            ? btn('w-refresh', homeLabel, homeLabel, '', 'on')
            : tab('feed', homeLabel, key === 'feed');
    const center = red ? follow + home + tab('near', '附近', key === 'near') : home + follow;
    const right =
        control('openSearch', '搜索', 'Search') +
        (!red && !p.guest ? control('tab', '发微博', 'Plus', 'publish', 'compose-post') : '');
    const head =
        '<div class="social-top">' +
        control('back', '返回', 'ChevronLeft') +
        '<div class="social-tabs">' +
        center +
        '</div><div class="social-right">' +
        right +
        '</div></div>';
    if (red || key !== 'feed') return head;
    const channels = [
        ['all', '综合'],
        ['popular', '热门'],
        ['latest', '最新'],
        ['near', '同城'],
        ['hot', '热搜榜'],
        ['images', '图文'],
    ];
    return (
        head +
        '<div class="wb-channels">' +
        channels
            .map(([id, title]) =>
                id === 'hot'
                    ? tab('hot', title, false)
                    : btn('w-channel', title, title, id, channel === id ? 'on' : ''),
            )
            .join('') +
        '</div>'
    );
}
function profile(ui, rows) {
    const { p, app, tab: key, world } = ui;
    const following = new Set(rows.filter((e) => world.state(e).followed).map((e) => e.from)).size;
    const likes = rows
        .filter((e) => e.from === p.owner)
        .reduce((n, e) => n + (e.likes || 0) + Number(world.state(e).liked), 0);
    const info =
        '<div class="social-profile">' +
        avatar(p.owner, p, 60) +
        '<div><b>' +
        esc(p.owner) +
        '</b><div>' +
        tab('follow', '关注', false, '<strong>' + following + '</strong> 关注') +
        '<span><strong>' +
        formatCount(likes) +
        '</strong> 获赞</span></div></div></div>';
    return (
        info +
        '<div class="social-tabs profile-tabs">' +
        tab('mine', app === 'xhs' ? '笔记' : '微博', key === 'mine') +
        tab('saved', '收藏', key === 'saved') +
        tab('liked', '赞过', key === 'liked') +
        '</div>'
    );
}
function inbox(ui) {
    const { p, world, app } = ui;
    const rows = world
        .events(app)
        .filter(
            (e) =>
                e.kind === 'activity' &&
                e.from !== p.owner &&
                (e.author === p.owner || e.replyTo === p.owner || e.reaction) &&
                world.find(app, e.post),
        )
        .reverse();
    p.seen(rows);
    return (
        rows
            .map((e) => {
                const post = world.find(app, e.post);
                const what =
                    e.op === 'comment'
                        ? e.replyTo === p.owner
                            ? '回复了你'
                            : '评论了你的动态'
                        : e.op === 'follow'
                          ? '关注了你'
                          : '赞了你';
                return btn(
                    'w-detail',
                    '查看互动',
                    avatar(e.from, p, 40) +
                        '<div><b>' +
                        esc(e.from) +
                        '</b><small>' +
                        what +
                        '　' +
                        esc(e.time) +
                        '</small>' +
                        (e.text ? '<p>' + esc(e.text) + '</p>' : '') +
                        '</div><span>' +
                        esc((post.title || post.text || '图片').slice(0, 25)) +
                        '</span>',
                    post.id,
                    'social-inbox',
                );
            })
            .join('') || '<div class="w-empty">还没有收到互动消息</div>'
    );
}
function community(ui) {
    const { world } = ui;
    const { titles } = world.chart();
    const topics = new Set(
        world
            .catalog('weibo')
            .map((e) => e.topic)
            .filter(Boolean),
    );
    return (
        '<div class="wb-topics">' +
        [...titles]
            .sort((a, b) => Number(topics.has(b)) - Number(topics.has(a)))
            .map((t) =>
                btn(
                    'w-topic',
                    t,
                    '<i>' + icon('Hash', 21) + '</i><span>' + esc(t) + '</span>' + icon('ChevronRight', 16),
                    t,
                ),
            )
            .join('') +
        '</div>'
    );
}
const localPost = (e) =>
    /附近|同城|周边|街|巷|本地|小区|楼下|邻居|路口|路边|广场|市集|夜市|路上|公园|地铁|公交|打卡|探店|餐厅|商场|商圈|咖啡|展览|画展|社区|校区|学校|门店|酒店|码头|步行|车站|海边|江边|市区|城区|早茶|大厦|小店|这家店/.test(
        e.title + e.text,
    );
export function socialIndex(ui) {
    const { p, world, app, tab: key, channel } = ui;
    const red = app === 'xhs',
        me = profileTabs.includes(key);
    const frame = (header, body) => header + '<main>' + body + '</main>' + ui.bottom({});
    if (key === 'inbox') return frame(ui.header('消息'), inbox(ui));
    if (key === 'topics')
        return frame(ui.header('超话广场', control('openSearch', '搜索', 'Search')), community(ui));
    let rows = world.catalog(app);
    const head = ui.searchOpen
        ? searchBar(ui)
        : me
          ? ui.header('我', control('openSearch', '搜索', 'Search'))
          : top(ui);
    let body = me ? profile(ui, rows) : '';
    const search = ui.search.trim().toLowerCase();
    if (red && key === 'feed' && !search && ui.dislikes.size) rows = rows.filter((x) => !ui.dislikes.has(x.id));
    if (key === 'follow') rows = rows.filter((e) => world.state(e).followed);
    if (key === 'mine') rows = rows.filter((e) => e.from === p.owner);
    if (key === 'saved') rows = rows.filter((e) => world.state(e).saved);
    if (key === 'liked') rows = rows.filter((e) => world.state(e).liked);
    if (key === 'near' || channel === 'near') rows = rows.filter(localPost);
    if (key === 'feed') {
        if (search)
            rows = rows.filter(
                (e) =>
                    ui.matches?.includes(e.id) ||
                    [e.from, e.title, e.text, e.topic].join(' ').toLowerCase().includes(search),
            );
        else if (channel === 'popular') rows.sort((a, b) => (b.likes || 0) - (a.likes || 0));
        else if (channel === 'latest') rows.sort((a, b) => b.ix - a.ix || (a.age || 0) - (b.age || 0));
        else if (channel === 'images') rows = rows.filter((e) => e.media || ui.stock(e));
        else if (channel === 'all')
            rows.sort(
                (a, b) =>
                    Number(!!b.source && b.ix === p.timeline.lastActor) -
                    Number(!!a.source && a.ix === p.timeline.lastActor),
            );
    }
    p.seen(rows.filter((x) => x.source));
    const loading = p.pending?.app === app;
    const refresh = key === 'feed' && !p.guest && (channel === 'all' || search);
    if (rows.length) {
        const cards = red ? waterfall(ui, rows) : rows.map((e) => ui.card(e)).join('');
        body += '<div class="w-cards">' + cards + '</div>';
    } else {
        const hint = loading
            ? ui.loading()
            : search
              ? '没找到相关内容'
              : key === 'follow'
                ? '关注作者后，在这里查看动态'
                : me
                  ? '这里还没有内容'
                  : key === 'near' || channel === 'near'
                    ? '附近还没有动态'
                    : channel === 'images'
                      ? '还没有带图的微博'
                      : red
                        ? '发现身边的新鲜事'
                        : '看看大家在聊什么';
        body +=
            '<div class="social-empty">' +
            icon(red ? 'Compass' : 'MessagesSquare', 37, 1.4) +
            esc(hint) +
            '</div>';
    }
    if (refresh && (!loading || rows.length)) {
        const label = loading ? ui.loading() : search ? '搜索新内容' : rows.length ? '换一批' : '刷新推荐';
        body += btn('w-refresh', label, icon('RefreshCw', 15) + label, '', 'w-more');
    }
    return frame(head, body);
}
// The initial HTML keeps both columns usable even when a view is rendered offscreen.
// Retain feed order separately from DOM order when the column lengths change.
function waterfall(ui, rows) {
    const columns = ['', ''];
    rows.forEach((e, i) => {
        columns[i % 2] += ui.card(e);
    });
    return columns.map((col) => '<div class="note-column">' + col + '</div>').join('');
}

export function noteColumns(heights, gap) {
    const bottom = [0, 0];
    return heights.map((height) => {
        const i = bottom[0] <= bottom[1] ? 0 : 1;
        bottom[i] += height + gap;
        return i;
    });
}

export function layoutNotes(container) {
    if (!container) return;
    const cols = [...container.children];
    if (cols.length !== 2 || !cols[0].firstElementChild) return;
    const cards = [...cols[0].children].flatMap((card, i) => [card, cols[1].children[i]]).filter(Boolean);
    const arrange = () => {
        if (!container.isConnected || !container.offsetWidth) return;
        const gap = parseFloat(getComputedStyle(cards[0]).marginBottom) || 0;
        const sides = noteColumns(
            cards.map((card) => card.offsetHeight),
            gap,
        );
        const next = [0, 0];
        // All size reads happen before the first move. Leave unchanged nodes alone.
        cards.forEach((card, i) => {
            const side = sides[i],
                column = cols[side];
            const current = column.children[next[side]++];
            if (current !== card) column.insertBefore(card, current || null);
        });
    };
    arrange();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(arrange);
    for (const card of cards) observer.observe(card);
    return observer;
}
// Text notes keep their own cover. No remote image search or image generation.
export function noteCover(e, detail = false) {
    const source = (e.title || e.text || '').trim();
    const chars = Array.from(source);
    const variant = parseInt(hash(source || e.id), 36) % 10;
    const cap = detail ? 60 : 33;
    const cut = chars.length > cap;
    const snippet = chars.slice(0, cap).join('').replace(/\s+/g, ' ') + (cut ? '…' : '');
    const size = chars.length > 28 ? ' compact' : chars.length < 17 ? ' brief' : '';
    if (!detail)
        return '<div class="note-paper paper-' + variant + size + '"><span>' + esc(snippet) + '</span></div>';
    const emphasized = snippet.split(
        /(按量|按次|为什么|怎么办|有没有|第一次|到底|怎么|救命|谁能|一定|真的|谁懂|求助|千万|别再|绝了|居然|终于|[0-9]+(?:分钟|块|元|天|次))/u,
    );
    const content = emphasized
        .map((part, i) => (i % 2 && i <= 3 ? '<mark>' + esc(part) + '</mark>' : esc(part)))
        .join('');
    const css =
        'note-letter paper-' + variant + (chars.length > 38 ? ' compact' : chars.length < 17 ? ' brief' : '');
    return '<div class="' + css + '"><span>' + content + '</span></div>';
}

export function richText(text) {
    return String(text || '')
        .split(/(#[^#\s][^#\n]{0,48}[^#\s]#|#[\p{L}\p{N}_]{1,32}|@[\p{L}\p{N}_-]{1,30})/gu)
        .map((part, i) => (i % 2 ? '<span class="social-tag">' + esc(part) + '</span>' : esc(part)))
        .join('');
}
