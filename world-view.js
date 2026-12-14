import { storefront, marketPhoto, marketCard, marketDetailInfo } from './market-view.js';
import { OnlineGallery, photoSubject } from './gallery.js';
import { noteDetail, noteAction, composeNote, sendNote, showComment } from './xhs-view.js';
import { socialNav, socialIndex, noteCover, richText } from './social-view.js';
import { hotList, topicView } from './weibo-view.js';
import { batchSize, formatCount, galleryIndex } from './social.js';
import { apps, market, price, isApp } from './world.js';
import { btn, esc, icon, avatar } from './art.js';
import { fileUrl, prepareImage, saveFile } from './attachments.js';
import { cover } from './app-art.js';
import { appShare, sharedItem } from './shares.js';
import { dollars } from './messages.js';
import { actor } from './engine.js';
import { wallet, returned } from './ledger.js';
import { apiLabel } from './api-view.js';

const hit = (action, title, glyph, id = '', cl = '') =>
    btn('w-' + action, title, icon(glyph, 21), id, 'w-hit ' + cl);
const button = (action, label, id = '', cl = '') => btn('w-' + action, label, esc(label), id, cl);
const small = (action, label, glyph, id = '', cl = '') =>
    btn('w-' + action, label, icon(glyph, 17) + '<span>' + esc(label) + '</span>', id, cl);
function photoCredit(item) {
    if (!item) return '';
    const link = (href, label) =>
        '<a href="' + esc(href) + '" target="_blank" rel="noreferrer noopener">' + esc(label) + '</a>';
    return (
        '<div class="photo-credit">' +
        link('https://commons.wikimedia.org/?curid=' + item.id, item.artist || 'Wikimedia Commons') +
        ' · ' +
        (item.link ? link(item.link, item.license) : esc(item.license)) +
        '</div>'
    );
}
const picture = (e, canDraw, local = '') =>
    !fileUrl(e.media) && (local || !market(e.app))
        ? local
            ? btn('w-enlarge', '查看配图', cover(e, local), e.id, 'w-picture')
            : ''
        : fileUrl(e.media) || canDraw
          ? btn(
                'preview',
                fileUrl(e.media) ? '查看大图' : '用叽叽画室生成配图',
                cover(e) + (fileUrl(e.media) ? '' : '<span>' + icon('ImagePlus', 15) + ' 生成配图</span>'),
                e.id,
                'w-picture',
            )
          : '<div class="w-picture">' + cover(e) + '</div>';
const tabNames = {
    shop: [
        ['feed', '首页', 'Home'],
        ['cart', '购物车', 'Cart'],
        ['orders', '订单', 'Receipt'],
    ],
    food: [
        ['feed', '外卖', 'Store'],
        ['cart', '购物袋', 'Bag'],
        ['orders', '订单', 'Receipt'],
    ],
};
const ageLabel = (n) => (n <= 1 ? '刚刚' : n < 60 ? n + '分钟前' : Math.floor(n / 60) + '小时前');
const empty = (s) => '<div class="w-empty">' + esc(s) + '</div>';
export class AppUI {
    constructor(v) {
        this.v = v;
        this.p = v.p;
        this.world = v.p.world;
        this.gallery = new OnlineGallery(this.p);
        this.enter();
    }
    enter(id = '') {
        this.request = null;
        this.returnLink = '';
        this.noteSort = '默认';
        this.dislikes = new Set();
        this.expanded = new Set();
        this.topic = '';
        this.category = '热搜';
        this.topicTab = '综合';
        this.topicQuery = '';
        this.rankOffset = 0;
        this.waitForFeed = false;
        const e = this.world.find(this.v.route, id);
        this.tab = e?.kind === 'order' ? 'orders' : e?.kind === 'trend' ? 'hot' : 'feed';
        this.id = e?.kind === 'trend' ? '' : e?.id || '';
        this.searchOpen = false;
        this.channel = 'all';
        this.marketSort = '推荐';
        this.marketCategory = '';
        this.search = '';
        this.matches = null;
        this.offset = 0;
    }
    get app() {
        return this.v.route;
    }
    get shop() {
        return market(this.app);
    }
    back() {
        if (this.id && this.id === this.returnLink) return false;
        if (this.shop && !this.id && (this.search || this.marketCategory || this.tab !== 'feed')) {
            this.enter();
            this.v.paint();
            return true;
        }
        if (!this.id && this.searchOpen) {
            const { offset, ...origin } = this.searchOrigin;
            this.enter();
            Object.assign(this, origin);
            this.v.paint();
            this.v.$('main').scrollTop = offset;
            return true;
        }
        if (!this.id && this.topic) {
            this.topic = '';
            this.topicTab = '综合';
            this.topicQuery = '';
            this.waitForFeed = false;
            this.v.paint();
            this.v.$('main').scrollTop = this.rankOffset;
            return true;
        }
        if (!this.id && !this.shop && this.tab !== 'feed') {
            this.enter();
            this.v.paint();
            return true;
        }
        if (!this.id) return false;
        this.id = '';
        this.v.paint();
        this.v.$('main').scrollTop = this.offset;
        return true;
    }
    header(title, actions = '') {
        return (
            '<div class="w-head">' +
            hit('back', '返回', 'ChevronLeft') +
            '<strong>' +
            esc(title) +
            '</strong><div>' +
            actions +
            '</div></div>'
        );
    }
    bottom(cart) {
        if (!this.shop) return socialNav(this);
        const p = this.p;
        return (
            '<div class="w-nav">' +
            tabNames[this.app]
                .filter(([k]) => !p.guest || ['feed', 'orders'].includes(k))
                .map(([key, label, g]) =>
                    btn(
                        'w-tab',
                        label,
                        icon(g, 21) +
                            (key === 'cart' && cart.count ? '<i>' + cart.count + '</i>' : '') +
                            '<span>' +
                            label +
                            '</span>',
                        key,
                        key === this.tab ? 'on' : '',
                    ),
                )
                .join('') +
            '</div>'
        );
    }
    render() {
        const { app, world } = this;
        const item = this.id && world.find(app, this.id);
        if (!item) this.id = '';
        const body = item ? this.detail(item) : this.index();
        return (
            '<div class="world w-' +
            app +
            (this.shop && !item && this.tab === 'feed' ? ' mk-home' : '') +
            '">' +
            body +
            '</div>'
        );
    }
    modelHint() {
        return '<small class="w-model">' + esc(apiLabel(this.p)) + ' · 点按后请求一次' + '</small>';
    }
    ensure() {
        const { p, world, app, tab, topic } = this;
        this.waitForFeed = false;
        if (!isApp(app) || this.id || this.shop || this.searchOpen || p.prefs.autoSocial === false || p.guest)
            return;
        const ranking = tab === 'hot' && !topic;
        if (tab === 'hot' || topic) {
            if (
                ranking
                    ? world.chart().id
                    : world
                          .discussion(topic)
                          .filter((e) => e.topic === topic && world.state(e).comments.length >= 2).length >=
                      batchSize
            )
                return;
        } else if (tab !== 'feed' || world.catalog(app).some((e) => e.feed)) return;
        // When changing screens during a request, load only the last visible destination.
        const job = p.pending;
        if (job) {
            this.waitForFeed = !(job.app === app && !job.postId && job.ranking === ranking && job.topic === topic);
            return;
        }
        if (world.writable && !p.generating) world.generate(app, '', '', { ranking, topic });
    }
    resume() {
        if (this.waitForFeed && !this.p.pending) this.ensure();
    }
    loading() {
        const n = this.p.pending?.remaining;
        return n ? '正在补齐 ' + n + ' 条…' : '正在加载…';
    }
    hot() {
        return this.topic ? topicView(this) : hotList(this);
    }
    index() {
        const { p, app, world, tab } = this,
            cart = world.cart(app);
        if (tab === 'hot' || this.topic) return this.hot();
        if (!this.shop) return socialIndex(this);
        if (tab === 'feed') return storefront(this, cart);
        const name =
            tab === 'orders'
                ? '我的订单'
                : (app === 'food' ? '购物袋' : '购物车') + (cart.count ? '（' + cart.count + '）' : '');
        let body = '',
            foot = '';
        if (tab === 'orders') {
            const orders = world.orders(app);
            p.seen(world.events(app).filter((e) => e.kind === 'order'));
            body =
                orders
                    .map((e) =>
                        btn(
                            'w-detail',
                            '查看订单',
                            '<div><b>' +
                                esc(e.store) +
                                '</b><em>' +
                                esc(e.status) +
                                '</em></div><strong>' +
                                esc(e.title) +
                                '</strong><div><small>' +
                                esc(e.time) +
                                '</small><b>' +
                                (e.cents ? price(e.cents) : '') +
                                '</b></div>',
                            e.id,
                            'w-order',
                        ),
                    )
                    .join('') || empty('暂时没有订单');
        } else if (tab === 'cart') {
            body = this.cartList(cart, true) || empty('还没有选购商品');
            if (cart.count)
                foot =
                    '<div class="w-pay"><span>共 ' +
                    cart.count +
                    ' 件</span><b>' +
                    price(cart.total) +
                    '</b>' +
                    button('checkout', '去结算', '', 'w-primary') +
                    '</div>';
        }
        return this.header(name) + '<main>' + body + '</main>' + foot + this.bottom(cart);
    }
    author(e, detail = false, pinned = false) {
        const s = this.world.state(e);
        const red = this.app === 'xhs';
        return (
            '<div class="w-author">' +
            avatar(e.from, this.p, red ? 34 : 41) +
            '<div><b>' +
            esc(e.from) +
            '</b>' +
            (red
                ? ''
                : '<small>' +
                  (pinned ? '<i class="wb-pin">置顶</i>' : '') +
                  esc(e.age ? ageLabel(e.age) : e.time || '刚刚') +
                  '</small>') +
            '</div>' +
            (this.p.guest || e.from === this.p.owner
                ? ''
                : button(
                      'follow',
                      s.followed ? '已关注' : red ? '关注' : '＋ 关注',
                      e.id,
                      'w-follow' + (s.followed ? ' active' : ''),
                  )) +
            (this.p.guest || detail || red ? '' : hit('options', '更多操作', 'ChevronDown', e.id, 'wb-more')) +
            '</div>'
        );
    }
    socialBar(e) {
        const { liked, saved, comments } = this.world.state(e);
        const likes = (e.likes || 0) + Number(liked);
        if (this.p.guest) return '';
        const red = this.app === 'xhs';
        const like = btn(
            'w-like',
            liked ? '取消点赞' : '点赞',
            icon(red ? 'Heart' : 'Thumb', red ? 24 : 18) + (likes ? formatCount(likes) : '赞'),
            e.id,
            liked ? 'hot' : '',
        );
        const comment = btn(
            'w-comment',
            '评论',
            icon(red ? 'MessageCircle' : 'WbReply', red ? 24 : 18) +
                (comments.length ? formatCount(comments.length) : '评论'),
            e.id,
        );
        if (red)
            return (
                '<div class="w-actions note-actions">' +
                btn('w-comment', '写评论', icon('Pencil', 15) + '说点什么...', e.id, 'say-something') +
                like +
                btn(
                    'w-save',
                    saved ? '取消收藏' : '收藏',
                    icon('Star', 24) + (saved ? '已收藏' : '收藏'),
                    e.id,
                    saved ? 'gold' : '',
                ) +
                comment +
                '</div>'
            );
        return (
            '<div class="w-actions wb-actions">' +
            small('repost', '转发', 'WbForward', e.id) +
            comment +
            like +
            '</div>'
        );
    }

    stopPhotos() {
        this.photosObserver?.disconnect();
        this.photosObserver = null;
    }
    watchPhotos() {
        const { v, app, p, gallery } = this;
        if (p.prefs.onlinePhotos === false || p.guest) return;
        const serial = p.serial;
        const active = () =>
            p.serial === serial &&
            p.current() &&
            this.app === app &&
            !v.device.hidden &&
            p.prefs.onlinePhotos !== false;
        const main = v.$('main');
        const targets = new Map();
        const add = (node, e) => {
            if (!node || !e || p.studio.jobs.has(e.id) || e.media || e.coverType === 'text') return;
            const showing = node.querySelector('img.commons-photo');
            if (showing) {
                const failed = () => {
                    if (!active() || !node.isConnected) return;
                    gallery.drop(e);
                    this.showPhoto(node, e);
                };
                showing.addEventListener('error', failed, { once: true });
                if (showing.complete && !showing.naturalWidth) queueMicrotask(failed);
            } else targets.set(node, e);
        };
        for (const node of v.page.querySelectorAll(
            '.w-open[data-arg],.w-wb[data-arg],.wb-topic-cover[data-arg],.w-tiny[data-product]',
        )) {
            const id = node.dataset.arg || node.dataset.product;
            add(node, this.world.find(app, id));
        }
        const entry = this.id && this.world.find(app, this.id);
        if (entry && entry.kind !== 'order') add(main, entry);
        if (!targets.size) return;
        const run = (node) => {
            const e = targets.get(node);
            if (!e) return;
            targets.delete(node);
            const current = () => active() && node.isConnected;
            gallery.enqueue(current, async () => {
                const result = await gallery.match(e, active);
                if (result && current()) this.showPhoto(node, e);
            });
        };
        if (typeof IntersectionObserver === 'undefined') return targets.forEach((_, node) => run(node));
        const observer = (this.photosObserver = new IntersectionObserver(
            (entries) => {
                for (const { isIntersecting, target } of entries)
                    if (isIntersecting) {
                        observer.unobserve(target);
                        run(target);
                    }
            },
            { rootMargin: '120px' },
        ));
        targets.forEach((_, node) => observer.observe(node));
    }
    showPhoto(node, e) {
        const thumb = cover(e, this.stock(e));
        if (node.tagName === 'MAIN') return this.v.paint(true);
        if (node.matches('.w-wb')) {
            node.querySelector('.w-inline')?.remove();
            if (thumb) node.insertAdjacentHTML('beforeend', '<div class="w-inline">' + thumb + '</div>');
        } else if (node.matches('.w-open')) {
            const tpl = document.createElement('template');
            tpl.innerHTML = this.card(e);
            node.replaceChildren(...tpl.content.querySelector('.w-open').childNodes);
        } else node.innerHTML = thumb;
    }

    hasPicture(e) {
        return !!(e.media || this.stock(e) || photoSubject(this.p, e));
    }
    stock(e) {
        if (!e || e.media || this.p.studio.jobs.has(e.id)) return '';
        const online = this.gallery.get(e);
        if (online) return online.src;
        if (market(e.app)) return marketPhoto(e);
        const { timeline, owner, prefs } = this.p;
        const key = JSON.stringify([e.app, owner, prefs.stockPhotos, prefs.xhsGallery]);
        if (this.stockIndex?.timeline !== timeline || this.stockIndex.key !== key) {
            this.stockIndex = {
                timeline,
                key,
                urls: galleryIndex(this.p, this.world.catalog(e.app).reverse()),
            };
        }
        return this.stockIndex.urls.get(e.id) || '';
    }
    card(e, pinned = false) {
        if (this.shop) return marketCard(this, e);
        const thumb = cover(e, this.stock(e));
        const s = this.world.state(e);
        if (this.app === 'weibo')
            return (
                '<div class="w-card">' +
                this.author(e, false, pinned) +
                btn(
                    'w-detail',
                    '微博详情',
                    (this.topic && !(e.title + e.text).includes(this.topic)
                        ? '<span class="social-tag">#' + esc(this.topic) + '# </span>'
                        : '') +
                        this.postText(e) +
                        (thumb ? '<div class="w-inline">' + thumb + '</div>' : ''),
                    e.id,
                    'w-wb',
                ) +
                this.socialBar(e) +
                '</div>'
            );
        const textNote = !thumb;
        const title = textNote
            ? e.title && e.text !== e.title
                ? e.text.slice(0, 68)
                : ''
            : e.title || e.text.slice(0, 68);
        const post =
            (thumb ? '<div class="w-thumb">' + thumb + '</div>' : textNote ? noteCover(e) : '') +
            '<div class="w-intro">' +
            (title ? '<b>' + esc(title) + '</b>' : '') +
            '</div>';
        const actions =
            '<div class="w-by">' +
            avatar(e.from, this.p, 20) +
            '<span>' +
            esc(e.from) +
            '</span>' +
            (this.p.guest
                ? ''
                : btn(
                      'w-like',
                      s.liked ? '取消点赞' : '点赞',
                      icon('Heart', 16) +
                          (e.likes || s.liked ? formatCount((e.likes || 0) + Number(s.liked)) : ''),
                      e.id,
                      'w-like-count ' + (s.liked ? 'hot' : ''),
                  )) +
            '</div>';
        return (
            '<div class="w-card">' +
            btn('w-detail', e.title || e.text.slice(0, 60), post, e.id, 'w-open') +
            actions +
            '</div>'
        );
    }
    postText(e, canDraw = false) {
        const attr = canDraw
            ? ' data-post-art="' +
              esc(e.id) +
              '" tabindex="0" aria-haspopup="dialog" aria-label="长按打开配图操作"'
            : '';
        return (
            (e.title ? '<b' + attr + '>' + (this.shop ? esc(e.title) : richText(e.title)) + '</b>' : '') +
            (e.text && e.text !== e.title
                ? '<p' + attr + '>' + (this.shop ? esc(e.text) : richText(e.text)) + '</p>'
                : '')
        );
    }
    detail(e) {
        const { app, world, p } = this;
        p.seen([e, ...world.events(app).filter((x) => x.reaction && x.post === e.id)]);
        const draw = !p.guest && !!e.note && e.from !== p.me;
        if (e.kind === 'order') {
            const entry = sharedItem(world, app, e.id) || e;
            p.seen([entry]);
            const products = entry.lines || [{ title: entry.title }];
            const detail = products
                .map((x) => {
                    const product = world.find(app, x.id) || entry;
                    return (
                        '<div class="w-ordered"><div class="w-tiny" data-product="' +
                        esc(product.id) +
                        '">' +
                        cover(product, this.stock(product)) +
                        '</div><b>' +
                        esc(x.title) +
                        '</b>' +
                        (x.qty ? '<span>× ' + x.qty + '</span>' : '') +
                        '</div>'
                    );
                })
                .join('');
            const address = [entry.recipient, entry.place, entry.memo].filter(Boolean).join(' · ');
            const history = world
                .events(app)
                .filter((x) => x.kind === 'order' && (x.orderKey || x.id) === (entry.orderKey || entry.id));
            const steps = history
                .map((x) => '<div><i></i><b>' + esc(x.status) + '</b><small>' + esc(x.time) + '</small></div>')
                .join('');

            return (
                this.header('订单详情') +
                '<main class="w-tracking"><div class="w-progress">' +
                icon(app === 'food' ? 'Store' : 'Bag', 26) +
                '<strong>' +
                esc(entry.status) +
                '</strong></div><div class="w-detail"><b>' +
                esc(entry.store) +
                '</b>' +
                detail +
                (entry.cents
                    ? '<div class="w-line"><span>合计</span><strong>' + price(entry.cents) + '</strong></div>'
                    : '') +
                (entry.payment === 'wallet'
                    ? '<div class="mk-receipt">' +
                      icon('Wallet', 16) +
                      (returned(entry.status) ? '已退回微信钱包' : '微信钱包已支付') +
                      '</div>'
                    : '') +
                (address ? '<p>' + esc(address) + '</p>' : '') +
                (entry.text && entry.text !== address ? '<p>' + esc(entry.text) + '</p>' : '') +
                '</div><div class="w-steps">' +
                steps +
                '</div></main>' +
                (p.guest
                    ? ''
                    : '<div class="w-actions">' +
                      world
                          .orderActions(entry)
                          .map((a) => button('orderAction', a, entry.id, 'w-soft'))
                          .join('') +
                      small('share', '分享订单', 'CornerUpRight', entry.id) +
                      '</div>')
            );
        }
        if (this.shop) {
            const qty = world.cart(app).items.find((x) => x.product.id === e.id)?.qty;
            return (
                this.header(app === 'food' ? '餐品详情' : '商品详情') +
                '<main class="mk-detail"><div class="w-detail">' +
                picture(e, draw, this.stock(e)) +
                photoCredit(this.gallery.get(e)) +
                marketDetailInfo(e) +
                '</div></main>' +
                (p.guest
                    ? ''
                    : '<div class="w-actions">' +
                      hit('share', '分享', 'CornerUpRight', e.id) +
                      small('tab', app === 'food' ? '购物袋' : '购物车', 'Cart', 'cart') +
                      (e.cents
                          ? button('add', qty ? '已加 ' + qty + ' 件 · 再加一件' : '加入购物车', e.id, 'w-primary')
                          : '') +
                      '</div>')
            );
        }
        const media = picture(e, draw, this.stock(e)) + photoCredit(this.gallery.get(e));
        if (app === 'xhs') return noteDetail(this, e, media, draw, ageLabel);
        const { comments } = world.state(e);
        const more = p.guest ? '' : hit('options', '更多操作', 'Ellipsis', e.id);
        return (
            this.header('微博正文', more) +
            '<main><div class="w-detail">' +
            this.author(e, true) +
            this.postText(e, draw && !fileUrl(e.media)) +
            media +
            '<div class="w-line"><b>评论 ' +
            comments.length +
            '</b><small>赞 ' +
            formatCount((e.likes || 0) + Number(world.state(e).liked)) +
            '</small>' +
            (p.guest ? '' : hit('replies', '看看新回复', 'RefreshCw', e.id)) +
            '</div>' +
            comments
                .map(
                    (x) =>
                        '<div class="w-comment' +
                        (x.parent ? ' w-child' : '') +
                        '">' +
                        avatar(x.from, p, 30) +
                        '<div><b>' +
                        esc(x.from) +
                        (x.from === e.from ? '<span class="w-op">作者</span>' : '') +
                        '</b><p>' +
                        (x.replyTo ? '<span class="w-target">回复 @' + esc(x.replyTo) + ' </span>' : '') +
                        esc(x.text) +
                        '</p><small>' +
                        esc(x.background && e.age ? ageLabel(x.age || Math.floor(e.age / 2)) : x.time) +
                        (p.guest ? '' : button('reply', '回复', x.id, 'w-reply')) +
                        '</small></div>' +
                        (p.guest
                            ? ''
                            : small(
                                  'heart',
                                  x.likes || x.liked ? formatCount((x.likes || 0) + Number(!!x.liked)) : '赞',
                                  'Thumb',
                                  x.id,
                                  'w-heart' + (x.liked ? ' hot' : ''),
                              )) +
                        '</div>',
                )
                .join('') +
            (comments.length || p.guest ? '' : button('comment', '来抢沙发吧', e.id, 'w-soft')) +
            '</div></main>' +
            this.socialBar(e)
        );
    }
    cartList(cart, edit = false) {
        return cart.items
            .map(
                ({ product: e, qty }) =>
                    '<div class="w-cartrow"><div class="w-tiny" data-product="' +
                    esc(e.id) +
                    '">' +
                    cover(e, this.stock(e)) +
                    '</div><div><b>' +
                    esc(e.title) +
                    '</b><small>' +
                    esc(e.store) +
                    '</small><div><strong>' +
                    price(qty * e.cents) +
                    '</strong>' +
                    (edit ? hit('remove', '减少一件', 'Minus', e.id) : ' × ') +
                    qty +
                    (edit ? hit('add', '增加一件', 'Plus', e.id) : '') +
                    '</div></div></div>',
            )
            .join('');
    }
    publishForm() {
        const { v, app } = this;
        v.tools.sheet(
            app === 'xhs' ? '发布笔记' : '发微博',
            '<div class="w-form">' +
                '<label class="w-upload">' +
                icon('ImagePlus', 22) +
                '添加图片<input id="w-upload" type="file" accept="image/*" hidden></label><img class="w-uploaded" hidden alt="所选照片">' +
                (app === 'xhs' ? '<input id="w-title" maxlength="60" placeholder="填写标题">' : '') +
                '<textarea id="w-body" maxlength="1000" placeholder="分享此刻…"></textarea>' +
                button('publish', '发布', '', 'done') +
                '</div>',
        );
        const input = v.$('#w-upload'),
            img = v.$('.w-uploaded');
        input.onchange = () => {
            if (v.tools.temp) URL.revokeObjectURL(v.tools.temp);
            img.hidden = !input.files[0];
            if (!img.hidden) img.src = v.tools.temp = URL.createObjectURL(input.files[0]);
        };
    }
    async publish(b) {
        const { v, app, p } = this;
        const input = v.$('#w-upload'),
            file = input.files[0];
        const title = v.$('#w-title')?.value || '',
            body = v.$('#w-body').value.trim();
        if (!body && !file) return v.tip('请填写内容或选择图片');
        const serial = p.serial;
        b.disabled = true;
        input.disabled = true;
        try {
            let src = '';
            if (file) {
                const blob = await prepareImage(file, 'photo');
                if (!b.isConnected || serial !== p.serial || !p.current()) return;
                src = await saveFile(p, blob);
            }
            if (!b.isConnected || serial !== p.serial || app !== this.app) return;
            if (!this.world.publish(app, title, body, src)) return v.tip('请稍后发布');
            v.dismiss();
            if (this.topic && body.includes('#' + this.topic + '#')) {
                this.topicTab = '实时';
                this.id = '';
            } else this.enter();
            v.paint();
        } catch {
            v.tip('图片无法上传，请重新选择');
        } finally {
            b.disabled = false;
            input.disabled = false;
        }
    }
    checkoutForm() {
        const { p, v, world, app } = this;
        const cart = world.cart(app);
        if (!cart.count || !world.writable) return;
        this.signature = cart.signature;
        const { balance } = wallet(p);
        const low = balance < cart.total;
        const people = [p.me, ...p.contacts()]
            .map((name) =>
                btn(
                    'w-recipient',
                    '送给' + name,
                    avatar(name, p, 29) + '<span>' + esc(name === p.me ? '自己' : name) + '</span>',
                    name,
                    'mk-person',
                ),
            )
            .join('');
        v.tools.sheet(
            '确认订单',
            '<div class="w-form mk-checkout">' +
                '<section class="mk-address"><b>送给谁</b><div class="mk-people">' +
                people +
                '</div>' +
                '<label>收件人<input id="w-recipient" maxlength="40" placeholder="也可以输入其他人" value="' +
                esc(p.me) +
                '"></label>' +
                '<label>送到哪<input id="w-address" maxlength="80" placeholder="剧情地点（选填）"></label>' +
                '<label>备注<input id="w-memo" maxlength="100" placeholder="给商家留言（选填）"></label></section>' +
                '<div class="mk-review">' +
                this.cartList(cart) +
                '</div>' +
                '<label class="mk-balance">' +
                icon('Wallet', 22) +
                '<span>微信钱包余额<small>可用 ¥' +
                dollars(balance) +
                (low ? ' · 余额不足' : '') +
                '</small></span>' +
                '<input id="w-wallet" type="checkbox" aria-label="使用微信钱包余额"' +
                (low ? ' disabled' : '') +
                '></label>' +
                '<div class="mk-confirm"><span>合计 <b>' +
                price(cart.total) +
                '</b><small></small></span>' +
                button('buy', '确认下单') +
                '</div></div>',
            'mk-check ' + (app === 'food' ? 'mk-check-food' : 'mk-check-shop'),
        );
        const name = v.$('#w-recipient');
        name.oninput = () => {
            for (const pick of v.sheet.querySelectorAll('.mk-person'))
                pick.setAttribute('aria-pressed', String(pick.dataset.arg === name.value.trim()));
        };
        name.oninput();
        const pay = v.$('#w-wallet');
        pay.onchange = () => {
            v.$('.mk-confirm small').textContent = pay.checked
                ? '支付后余额 ¥' + dollars(balance - cart.total)
                : '不扣钱包余额';
            v.$('.mk-confirm button').textContent = pay.checked ? '确认支付' : '确认下单';
        };
        pay.onchange();
    }
    startLoad(id) {
        const { p, v } = this;
        if (p.pending) return v.tip('请等待这次回复完成');
        const query = id
            ? ''
            : (v.$('#w-query')?.value || '').trim() || (this.shop ? this.marketCategory : '');
        this.request = { app: this.app, query, id };
        const title = id ? '看看新回复' : query ? '搜索「' + query + '」' : '刷新' + apps[this.app] + '推荐';
        v.tools.sheet(
            title,
            '<div class="w-form"><p>使用 ' +
                esc(apiLabel(p)) +
                (id || this.shop
                    ? ' 生成一次，参考当前角色和最近正文。'
                    : ' 生成 6 条动态及评论。' +
                      (p.prefs.autoFill === false ? '' : '不足时继续请求缺少的条目，没有新增就停止。')) +
                '</p>' +
                button('load', '继续', '', 'done') +
                '</div>',
        );
    }
    async load() {
        const { v } = this;
        const req = this.request;
        v.dismiss();
        const ids = await this.world.generate(req.app, req.query, req.id);
        if (
            !ids ||
            this.request !== req ||
            this.app !== req.app ||
            this.id !== req.id ||
            v.device.hidden ||
            !v.sheet.hidden
        )
            return;
        if (req.id) {
            if (req.app === 'xhs' && ids.length) return showComment(this, ids.at(-1));
            const m = v.$('main');
            m.scrollTop = m.scrollHeight;
            return;
        }
        if (this.tab !== 'feed') return;
        this.marketCategory = '';
        this.search = req.query;
        this.marketSort = '推荐';
        this.matches = ids;
        v.paint();
    }
    act(a, id, b) {
        const { v, p, world, app } = this;
        if (!isApp(app) || !a.startsWith('w-')) return false;
        const key = a.slice(2),
            e = world.find(app, id);
        if (app === 'xhs' && this.id && noteAction(this, key, id)) return true;
        if (key === 'back') {
            v.back();
            return true;
        }
        if (key === 'closeSearch') return this.back();
        if (key === 'openSearch') {
            v.dismiss();
            const { tab, channel, category, topic, topicTab, topicQuery, rankOffset } = this;
            this.searchOrigin = {
                tab,
                channel,
                category,
                topic,
                topicTab,
                topicQuery,
                rankOffset,
                offset: v.$('main').scrollTop,
            };
            this.enter();
            this.searchOpen = true;
            v.paint();
            v.$('#w-query')?.focus();
            return true;
        }
        if (key === 'hotMenu' || key === 'topicMenu') {
            const topic = key === 'topicMenu';
            const options =
                small('openSearch', '搜索微博', 'Search') +
                (topic ? small('goRank', '返回热搜榜', 'ArrowLeftRight', '热搜') : '') +
                (p.guest
                    ? ''
                    : topic
                      ? small('moretopic', '更新讨论', 'RefreshCw') + small('join', '参与讨论', 'SquarePen')
                      : small('ranks', '更新热搜', 'RefreshCw'));
            v.tools.sheet(topic ? '话题操作' : '微博热搜', '<div class="wb-options">' + options + '</div>');
            return true;
        }
        if (key === 'goRank' || key === 'category') {
            v.dismiss();
            this.enter();
            this.tab = 'hot';
            this.category = id;
            v.paint();
            return true;
        }
        if (key === 'topicTab' || key === 'filterTopic') {
            if (!this.topic) return true;
            if (key === 'filterTopic') this.topicQuery = v.$('#topic-filter')?.value.trim() || '';
            else this.topicTab = id;
            v.paint();
            if (key === 'topicTab' && id === '智搜') v.$('#topic-filter')?.focus({ preventScroll: true });
            return true;
        }
        if (key === 'channel') {
            this.channel = id;
            v.paint();
            return true;
        }
        if (key === 'tab' && id === 'shop') {
            if (!p.guest) v.go('shop');
            return true;
        }
        if (key === 'tab' && id !== 'publish') {
            this.enter();
            this.tab = id;
            v.paint();
            if (id === 'hot' || id === 'feed') this.ensure();
            return true;
        }
        if (key === 'topic') {
            if (!world.chart().titles.includes(id)) return true;
            if (p.pending?.ranking || this.waitForFeed) {
                v.tip('正在更新热搜榜');
                return true;
            }
            this.rankOffset = v.$('main').scrollTop;
            this.topic = id;
            this.topicTab = '综合';
            this.topicQuery = '';
            v.paint();
            this.ensure();
            return true;
        }
        if (key === 'swapPhoto' && e && b) {
            const serial = p.serial;
            const current = () =>
                b.isConnected &&
                !v.sheet.hidden &&
                this.id === id &&
                p.serial === serial &&
                p.current() &&
                p.prefs.onlinePhotos !== false;
            b.disabled = true;
            b.querySelector('span').textContent = '正在找图…';
            this.gallery
                .match(e, current, true)
                .catch(() => null)
                .then((item) => {
                    if (!current()) return;
                    if (!item) {
                        b.disabled = false;
                        b.querySelector('span').textContent = '暂时没有其他配图';
                        return;
                    }
                    v.paint(true);
                    this.act('w-enlarge', id);
                });
            return true;
        }
        if (key === 'enlarge') {
            const src = this.stock(e);
            if (src)
                v.tools.sheet(
                    '配图',
                    '<img class="w-full-photo" referrerpolicy="no-referrer" src="' +
                        esc(src) +
                        '" alt="配图">' +
                        photoCredit(this.gallery.get(e)) +
                        (this.gallery.get(e) ? small('swapPhoto', '换一张', 'RefreshCw', e.id, 'photo-swap') : ''),
                );
            return true;
        }
        if (key === 'detail') {
            if (!e) return true;
            this.offset = v.$('main').scrollTop;
            this.id = id;
            v.paint();
            return true;
        }
        if (this.shop && key === 'sort') {
            this.marketSort = id;
            v.paint();
            return true;
        }
        if (this.shop && key === 'marketCategory') {
            this.marketCategory = this.marketCategory === id ? '' : id;
            this.matches = null;
            this.search = '';
            v.paint();
            return true;
        }
        if (['keyword', 'search', 'clear'].includes(key)) {
            this.marketCategory = '';
            this.search = key === 'search' ? v.$('#w-query').value.trim() : id;
            this.matches = null;
            v.paint();
            return true;
        }
        if (!world.writable) {
            v.tip('请等待当前请求完成');
            return true;
        }
        switch (key) {
            case 'repost':
                if (app === 'weibo' && e?.kind === 'post') {
                    this.publishForm();
                    const field = v.$('#w-body');
                    field.value = ('//@' + e.from + '：' + [e.title, e.text].filter(Boolean).join(' ')).slice(
                        0,
                        field.maxLength,
                    );
                    field.focus();
                    field.setSelectionRange(0, 0);
                }
                break;
            case 'options': {
                if (!e) break;
                const saved = world.state(e).saved;
                v.tools.sheet(
                    '微博',
                    '<div class="wb-options">' +
                        small('bookmark', saved ? '取消收藏' : '收藏', 'Star', e.id) +
                        small('forward', '分享给微信好友', 'CornerUpRight', e.id) +
                        '</div>',
                );
                break;
            }
            case 'bookmark':
            case 'forward':
                v.dismiss();
                return this.act(key === 'forward' ? 'w-share' : 'w-save', id, b);
            case 'join':
                if (this.topic) {
                    this.publishForm();
                    const field = v.$('#w-body');
                    field.value = '#' + this.topic + '# ';
                    field.focus();
                }
                break;
            case 'ranks':
                v.dismiss();
                world.generate('weibo', '', '', { ranking: true });
                break;
            case 'moretopic':
                v.dismiss();
                if (this.topic) world.generate('weibo', '', '', { topic: this.topic });
                break;
            case 'tab':
                this.publishForm();
                break;
            case 'publish':
                this.publish(b);
                break;
            case 'like':
            case 'save':
            case 'follow':
                if (world.act(app, id, key)) v.paint(true);
                break;
            case 'heart':
                world.likeComment(world.find(app, this.id), id);
                v.paint(true);
                break;
            case 'imageComment':
            case 'voiceComment':
                if (app === 'xhs' && e && this.id === id) composeNote(this, id, key);
                break;
            case 'sendNote':
                if (app === 'xhs' && e && this.id === id) void sendNote(this, id, b);
                break;
            case 'reply': {
                const post = world.find(app, this.id);
                const comment = post && world.state(post).comments.find((x) => x.id === id);
                if (!comment) break;
                this.act('w-comment', post.id);
                this.replyId = comment.id;
                v.$('#w-comment').value = '回复 @' + comment.from + ' ';
                break;
            }
            case 'comment':
                if (!e) break;
                this.replyId = '';
                v.tools.sheet(
                    '评论',
                    '<textarea id="w-comment" maxlength="400" placeholder="说点什么…"></textarea>' +
                        button('send', '发送', id, 'done'),
                );
                v.$('#w-comment').focus();
                break;
            case 'send':
                if (!world.act(app, id, 'comment', v.$('#w-comment').value, this.replyId))
                    v.tip('请输入评论或检查原文');
                else {
                    v.dismiss();
                    if (app === 'xhs' && this.id) showComment(this, world.state(e).comments.at(-1).id);
                    else {
                        v.paint(true);
                        if (this.id) v.$('main').scrollTop = v.$('main').scrollHeight;
                    }
                }
                break;
            case 'refresh':
            case 'replies':
                this.startLoad(id);
                break;
            case 'load':
                this.load();
                break;
            case 'share':
                if (!e) break;
                this.shared = id;
                if (p.contacts().length) v.tools.contacts('w-to');
                else v.tip('请先在微信里添加联系人');
                break;
            case 'to': {
                const entry = sharedItem(world, app, this.shared);
                if (!entry || !p.contacts().includes(id)) {
                    v.dismiss();
                    break;
                }
                if (p.stage(id, appShare(entry))) {
                    v.stack = ['list'];
                    v.go('chat', id, true);
                }
                break;
            }
            case 'add':
            case 'remove':
                if (!world.adjust(app, id, key === 'add' ? 1 : -1)) v.tip('无法继续调整数量');
                else v.paint(true);
                break;
            case 'checkout':
                this.checkoutForm();
                break;
            case 'recipient': {
                const name = v.$('#w-recipient');
                if (name && (id === p.me || p.contacts().includes(id))) {
                    name.value = id;
                    name.oninput();
                }
                break;
            }
            case 'buy': {
                const choice = v.$('#w-wallet');
                if (!choice || !v.$('#w-recipient')) break;
                if (!actor(v.$('#w-recipient').value).trim()) return v.tip('请选择或填写收件人');
                const order = world.checkout(
                    app,
                    this.signature,
                    v.$('#w-recipient').value,
                    v.$('#w-address').value,
                    v.$('#w-memo').value,
                    choice.checked ? 'wallet' : 'story',
                );
                if (!order) {
                    if (choice.checked && wallet(p).balance < world.cart(app).total)
                        return v.tip('钱包余额不足，未扣款');
                    v.dismiss();
                    v.tip('购物车已变化，请重新结算');
                    break;
                }
                v.dismiss();
                this.enter(order);
                v.paint();
                break;
            }
            case 'orderAction': {
                const order = world.orders(app).find((x) => x.id === id);
                const action = world.orderActions(order)[0];
                if (!action) break;
                this.orderAction = action;
                const refund =
                    action === '取消订单' && order.payment === 'wallet'
                        ? '<p class="hint">取消后 ' + price(order.cents) + ' 将退回微信钱包。</p>'
                        : '';
                v.tools.sheet(action, refund + button('confirmOrder', '确定' + action, id, 'done'));
                break;
            }
            case 'confirmOrder':
                if (!world.update(app, id, this.orderAction)) v.tip('订单状态已变化');
                v.dismiss();
                this.enter();
                this.tab = 'orders';
                v.paint();
                break;
        }
        return true;
    }
}
