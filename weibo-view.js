import { avatar, btn, esc, icon } from './art.js';
import { formatCount, heat, topicKey } from './social.js';
import { cover } from './app-art.js';

// Classify this chat's current chart locally, without asking for another batch.
const sections = {
    文娱: /明星|文娱|娱乐|艺人|颁奖|剧|歌手|电影|综艺|演员|演出|新歌|音乐|演唱|男团|女团|首映|票房|粉丝|乐队|热播|官宣|专辑|影院|影后|影帝|开播|播出|导演|舞台|出道|红毯/,
    社会: /社会|警方|通报|事件|新规|政策|预警|地震|暴雨|调查|法院|教育|工作|上班|学校|医院|医保|经济|毕业|消费|房价|交通|事故|通勤|停运|末班车|地铁|就业|考研|高考|公布|公司|发布会/,
    体育: /体育|世界杯|奥运|比赛|冠军|联赛|运动员|赛事|季后赛|男单|女单|球队|跑步|夜跑|马拉松|决赛|首发|网球|乒乓|足球|篮球|国足|排球|夺冠|电竞|晋级|世锦|公开赛|羽毛球|游泳|赛车|WTT|NBA/i,
    同城: /同城|本地|公园|海边|海岸|海港|江边|在.+市|街|夜市|小区|地铁|展览|花市|公交|市集|路口|书店|路上|开店|新开|大学|广场|图书馆|车站|景区|巷|码头|社区|附近|演唱会|音乐节|美术馆|商场|店开|美食节|咖啡店|画展/,
    生活: /生活|日常|好物|散步|穿搭|旅行|餐|咖啡|茶|日落|日出|落日|宠物|早餐|朋友|恋爱|减肥|食|花|晚霞|做饭|穿|照片|拍照|周末|美食|吃|猫|狗|书|搬家|天气|房间|睡眠|结婚|生日|毕业|下雨|小时候|年轻人|家里/,
};
const nav = ['我的', '热搜', ...Object.keys(sections)];
const tabs = ['综合', '智搜', '实时', '视频', '图片', '关注'];
const ctrl = (action, title, glyph, id = '') => btn('w-' + action, title, icon(glyph, 24, 2), id, 'w-hit');
const empty = (text) => '<div class="wb-empty">' + esc(text) + '</div>';
const strip = (items, current, action) =>
    items.map((label) => btn('w-' + action, label, label, label, current === label ? 'on' : '')).join('');
const brand = `<svg class="wb-brand" viewBox="0 0 244 82" aria-label="微博热搜" role="img">
  <g transform="translate(13 5) skewX(-11)" font-weight="1000" stroke-linejoin="round">
    <path fill="#fb3154" stroke="#fff3cd" stroke-width="2" d="M-2 53 105 42 100 74H-5Z"/>
    <g font-size="51" stroke-width="10" paint-order="stroke" stroke="#ff3354" fill="white" letter-spacing="0">
      <text y="51">微博</text><text x="111" y="69">热搜</text>
    </g>
    <text x="4" y="70" fill="white" font-size="10.3" letter-spacing="1.3">新鲜 · 热门 · 有料</text>
    <path d="m120 15-20 25 9 2-8 18 22-26-9-2z" fill="#fff12d" stroke="#f9ab12" stroke-width="1.1"/>
  </g>
</svg>`;
function relevant(ui) {
    const { world, p } = ui;
    return world
        .catalog('weibo')
        .filter((e) => {
            const s = world.state(e);
            return (
                e.from === p.owner ||
                s.liked ||
                s.followed ||
                s.saved ||
                s.comments.some((x) => x.from === p.owner)
            );
        })
        .map((e) => topicKey([e.topic, e.title, e.text].join(' ')));
}
function row(title, index, position) {
    const label =
        index === 0 ? '爆' : index === 1 || index % 8 === 6 ? '新' : index === 3 || index % 11 === 10 ? '热' : '';
    return btn(
        'w-topic',
        title,
        '<b>' +
            position +
            '</b><span>' +
            esc(title) +
            '</span><small>' +
            heat(title, index) +
            '</small>' +
            (label
                ? '<em class="' +
                  (label === '新' ? 'fresh' : label === '爆' ? 'peak' : '') +
                  '">' +
                  label +
                  '</em>'
                : ''),
        title,
        position <= 3 ? 'top' : '',
    );
}
// Use the same ranked rows in the story, without filling missing topics,
// opening a feed or acknowledging notifications on the reader's behalf.
export function hotScreen(events, back = '') {
    const titles = [...new Set(events.flatMap((e) => e.titles || [e.title]))];
    return '<div class="wb-rank-head">' +
        back + brand + '</div><main class="rank-scroll" style="background:white">' +
        '<div class="w-hotbar"><span>实时热点　' + esc(events[0].time) + '</span></div>' +
        '<div class="w-ranking" inert>' + titles.map((title, i) =>
            '<button disabled type="button"' + (i < 3 ? ' class="top"' : '') + '><b>' + (i + 1) +
            '</b><span>' + esc(title) + '</span></button>').join('') + '</div></main>';
}
export function hotList(ui) {
    const { world, p, category } = ui;
    const { titles, id, time, generated, fromStory } = world.chart();
    const busy = p.pending?.ranking || ui.waitForFeed;
    const mine = category === '我的' ? relevant(ui) : [];
    const list = titles
        .map((title, index) => ({ title, index }))
        .filter(
            ({ title }) =>
                category === '热搜' ||
                (category === '我的'
                    ? mine.some((x) => x.includes(topicKey(title)))
                    : sections[category]?.test(title)),
        );
    const status = busy
        ? '正在更新热搜…'
        : !id
          ? '本地热点'
          : time + ' 更新' + (!fromStory && generated < 50 ? ' · 含补位话题' : '');
    p.seen(world.events('weibo').filter((e) => e.kind === 'trend'));
    const leading =
        !fromStory && category === '热搜' &&
        world.catalog('weibo').find((e) => e.source && (e.title || e.text) && !titles.includes(e.title || e.text));
    const pinned = leading
        ? btn(
              'w-detail',
              '查看置顶微博',
              '<b>↟</b><span>' + esc(leading.title || leading.text) + '</span><em>热</em>',
              leading.id,
              'wb-pinned',
          )
        : '';
    return (
        '<div class="wb-rank-head"><div class="wb-rail">' +
        ctrl('back', '返回', 'ChevronLeft') +
        (p.guest ? '' : ctrl('tab', '我的微博', 'HotProfile', 'mine')) +
        ctrl('hotMenu', '更多操作', 'Ellipsis') +
        '</div>' +
        brand +
        '</div>' +
        '<div class="wb-tabs rank-tabs">' +
        strip(nav, category, 'category') +
        '</div>' +
        '<main class="rank-scroll"><div class="w-hotbar"><span>' +
        esc(category === '热搜' ? '实时热点' : category) +
        '　' +
        esc(status) +
        '</span>' +
        (p.guest ? '' : btn('w-ranks', '更新热搜', icon('RefreshCw', 14), '', busy ? 'spinning' : '')) +
        '</div>' +
        '<div class="w-ranking">' +
        pinned +
        list.map(({ title, index }, i) => row(title, index, i + 1)).join('') +
        '</div>' +
        (list.length
            ? ''
            : empty(category === '我的' ? '关注、点赞或评论过的上榜话题会出现在这里' : '这一期暂时没有相关话题')) +
        '</main>'
    );
}

const hasImage = (ui, e) => ui.hasPicture(e);
function selectPosts(ui, posts) {
    switch (ui.topicTab) {
        case '实时':
            return [...posts].sort((a, b) => b.ix - a.ix || (a.age || 0) - (b.age || 0));
        case '图片':
            return posts.filter((e) => hasImage(ui, e));
        case '视频':
            return posts.filter((e) => /视频|录像|直播|回放|短片|vlog/i.test(e.title + e.text));
        case '关注':
            return posts.filter((e) => ui.world.state(e).followed);
        case '智搜': {
            const words = ui.topicQuery.toLowerCase().split(/\s+/).filter(Boolean);
            return posts.filter((e) => {
                const text = [
                    e.from,
                    e.title,
                    e.text,
                    ...ui.world.state(e).comments.flatMap((c) => [c.from, c.text]),
                ]
                    .join(' ')
                    .toLowerCase();
                return words.every((w) => text.includes(w));
            });
        }
        default:
            return posts;
    }
}

function topicCover(ui, posts) {
    const post = posts.find((e) => hasImage(ui, e));
    if (post)
        return btn(
            'w-detail',
            '查看封面微博',
            cover(post, ui.stock(post)) || avatar(post.from, ui.p, 80),
            post.id,
            'wb-topic-cover',
        );
    return (
        '<div class="wb-topic-cover">' +
        (posts.length ? avatar(posts[0].from, ui.p, 80) : icon('Hash', 43, 2.6)) +
        '</div>'
    );
}
export function topicView(ui) {
    const { topic, world, p, topicTab } = ui;
    const { titles } = world.chart();
    const index = titles.indexOf(topic);
    const posts = world.discussion(topic);
    const busy = p.pending?.topic === topic || ui.waitForFeed;
    const rows = selectPosts(ui, posts);
    const authors = [...new Set(posts.map((e) => e.from))];
    const comments = posts.flatMap((e) => world.state(e).comments);
    const participants = new Set([...authors, ...comments.map((c) => c.from)]);
    const category = Object.keys(sections).find((k) => sections[k].test(topic));
    const catRank = category ? titles.filter((t) => sections[category].test(t)).indexOf(topic) : -1;
    const chips =
        (index >= 0 ? btn('w-goRank', '返回热搜榜', '热搜 TOP ' + (index + 1) + ' ›', '热搜') : '') +
        (catRank >= 0
            ? btn('w-goRank', '查看' + category + '榜', category + ' TOP ' + (catRank + 1) + ' ›', category)
            : '') +
        (posts.length ? btn('w-topicTab', '查看实时微博', '实时讨论 ' + posts.length + ' 条', '实时') : '');
    const head =
        '<div class="wb-topic-rail">' +
        ctrl('back', '返回', 'ChevronLeft') +
        '<div class="wb-input">' +
        btn('w-topicTab', '搜索这个话题', '#' + esc(topic) + '#', '智搜') +
        ctrl('openSearch', '搜索其他微博', 'X') +
        '</div>' +
        ctrl('topicMenu', '话题操作', 'Ellipsis') +
        '</div>';
    const topicName =
        '<div class="w-topic-banner">' +
        topicCover(ui, posts) +
        '<div class="wb-subject"><b>#' +
        esc(topic) +
        '#</b>' +
        (index >= 0 ? '<i>热搜</i>' : '') +
        '</div><div class="wb-stats"><span>' +
        (index >= 0 ? '阅读量 ' + formatCount(heat(topic, index)) + '　' : '') +
        '讨论量 ' +
        (posts.length + comments.length) +
        '</span><span>' +
        (authors.length
            ? '主持人 · ' + esc(authors[0]) + ' | ' + authors.length + ' 位博主发布'
            : busy
              ? '正在加载讨论…'
              : '暂无人发布') +
        '</span></div></div>';
    const nav =
        '<div class="wb-tabs topic-tabs">' +
        strip(tabs, topicTab, 'topicTab') +
        ctrl('topicMenu', '更多话题操作', 'Plus') +
        '</div>';
    const filter =
        topicTab === '智搜'
            ? '<div class="wb-filter"><input type="search" id="topic-filter" maxlength="80" aria-label="搜话题内的博主、微博和评论" placeholder="搜话题内的博主、微博和评论" value="' +
              esc(ui.topicQuery) +
              '">' +
              btn('w-filterTopic', '搜索', '搜索') +
              '</div>'
            : '';
    const noRows = busy
        ? ui.loading()
        : topicTab === '关注'
          ? '关注的博主还没有参与讨论'
          : topicTab === '视频'
            ? '暂无视频相关微博'
            : topicTab === '图片'
              ? '暂无带图微博'
              : '没有匹配的微博';
    const more =
        p.guest || busy
            ? ''
            : btn(
                  'w-moretopic',
                  '加载更多微博',
                  icon('RefreshCw', 15) + (posts.length ? '更多微博' : '加载话题微博'),
                  '',
                  'w-more',
              );
    const firstComment = comments.find((c) => c.text);
    const footer = p.guest
        ? ''
        : '<div class="wb-discuss"><div><b>' +
          (participants.size ? participants.size + ' 人正在讨论' : '参与话题讨论') +
          '</b>' +
          (firstComment
              ? '<small>' + avatar(firstComment.from, p, 19) + esc(firstComment.text) + '</small>'
              : '') +
          '</div>' +
          btn('w-join', '发布话题微博', icon('SquarePen', 24) + '讨论') +
          btn('w-topicTab', '搜索本话题', icon('MessageCircle', 24) + '问智搜', '智搜') +
          '</div>';
    return (
        head +
        '<main class="topic-scroll">' +
        topicName +
        '<div class="wb-chips">' +
        chips +
        '</div>' +
        nav +
        filter +
        (rows.length
            ? '<div class="w-cards">' +
              rows.map((e, i) => ui.card(e, i === 0 && topicTab === '综合')).join('') +
              '</div>'
            : empty(noRows)) +
        more +
        '</main>' +
        footer
    );
}
