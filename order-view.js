import { btn, esc, icon } from './art.js';
import { cover } from './app-art.js';
import { dollars } from './messages.js';
import { returned } from './ledger.js';
import { orderGroup, orderFinished } from './world.js';
import { sharedItem } from './shares.js';
import { deliveryWindow, remaining } from './delivery.js';
import { hash } from './engine.js';
import { stats } from './market-view.js';
import { truck, parcel, routeArt, riderIcon } from './order-art.js';

const filters = {
    food: { all: '全部', active: '进行中', done: '已完成', closed: '退款/取消' },
    shop: { all: '全部', new: '待发货', moving: '待收货', done: '已完成', closed: '退款/关闭' },
};
const phases = ['已下单', '商家接单', '配送中', '已送达'];
const arrow = icon('ChevronRight', 14, 2);
const rootId = (e) => e.orderKey || e.id;
const action = (key, label, id, cls = '', content = esc(label)) => btn('w-' + key, label, content, id, cls);
const amount = (cents) => (cents ? '<span class="od-price"><i>¥</i>' + dollars(cents) + '</span>' : '');
const totalName = (e) => (e.payment !== 'wallet' ? '合计' : returned(e.status) ? '已退款' : '实付');
const delivery = (e) => [e.recipient, e.place, e.memo].filter(Boolean).join(' · ');
const updateText = (e) => (e.text && e.text !== delivery(e) && e.text !== e.title ? e.text : '');
const items = (e) => (e.lines?.length ? e.lines : [{ title: e.title || e.text, cents: e.cents }]);

function title(e) {
    if (e.app === 'shop' && e.status === '已发货') return '卖家已发货';
    if (e.status === '已下单' && e.payment === 'wallet') return e.app === 'food' ? '等待商家接单' : '等待卖家发货';
    return e.status;
}
function store(e, linked = true) {
    return (
        '<span class="od-store">' +
        (e.app === 'food' ? icon('Store', 17, 2) : '<i>淘</i>') +
        '<b>' +
        esc(e.store || e.from) +
        '</b>' +
        (linked ? arrow : '') +
        '</span>'
    );
}

function goods(ui, e, detail) {
    const lines = items(e),
        food = ui.app === 'food';
    const count = lines.reduce((n, x) => n + (x.qty || 1), 0);
    return (detail ? lines : lines.slice(0, 1))
        .map((x) => {
            const product = ui.world.find(e.app, x.id) || e;
            const spec = product.kind === 'product' ? product.text : '';
            const sub =
                !detail && food
                    ? lines.length > 1
                        ? '等' + count + '件商品'
                        : '共' + count + '件'
                    : [lines.length > 1 && x.store, spec && x.title !== spec && spec].filter(Boolean).join(' · ');
            const price = !detail && food ? e.cents : x.cents * (detail && food ? x.qty || 1 : 1);
            const qty = !detail && food ? totalName(e) : x.qty && '×' + x.qty;
            return (
                '<span class="od-product"><span class="w-tiny" data-product="' +
                esc(product.id) +
                '">' +
                cover(product, ui.stock(product)) +
                '</span><span class="od-title"><b>' +
                esc(x.title) +
                '</b>' +
                (sub ? '<small>' + esc(sub) + '</small>' : '') +
                '</span><span class="od-count">' +
                amount(price) +
                (qty && (price || x.qty) ? '<small>' + esc(qty) + '</small>' : '') +
                '</span></span>'
            );
        })
        .join('');
}
function orderButtons(ui, e, detail) {
    if (ui.p.guest) return '';
    const food = e.app === 'food';
    const state = orderGroup(e);
    const active = ui.world.orderActions(e)[0];
    const again =
        orderFinished(e) && e.lines?.length && e.lines.every((x) => ui.world.find(e.app, x.id)?.kind === 'product');
    const label = food ? '再来一单' : '再次购买';
    const primary = !again && active !== '确认收货';
    const progress = food ? '查看进度' : state === 'moving' || state === 'done' ? '查看物流' : '订单进度';
    const share = e.privateOrder ? '' : action('share', '分享订单', e.id, 'od-share', icon('CornerUpRight', 16) + '分享订单');
    const control = active
        ? action('orderAction', active, e.id, active === '确认收货' ? 'od-cta' : '')
        : again
          ? action('orderAgain', label, e.id, 'od-cta')
          : '';
    const view =
        !detail && food && state !== 'closed' && state !== 'done'
            ? action('detail', '查看进度', e.id, active === '确认收货' ? '' : 'od-cta')
            : action('orderProgress', progress, e.id, primary ? 'od-cta' : '');
    return (
        '<div class="od-actions">' + share + (active === '取消订单' ? control + view : view + control) + '</div>'
    );
}
// A name generated for the order stays in the UI, even on a shared order.
// It never changes the actual order status or enters the conversation.
function riderName(e, state) {
    if (state === 'closed' || state === 'pay') return '';
    if (/等待骑手|待分配|未分配|待骑手|寻找骑手|匹配骑手/.test(e.status)) return '';
    if (e.rider) return e.rider;
    if (state === 'new' && ((e.payment === 'wallet' && e.status === '已下单') || /等待商家/.test(e.status)))
        return '';
    const names = '陈张李王刘赵吴孙周杨黄徐林许梁何朱高';
    return names[parseInt(hash(rootId(e)), 36) % names.length] + '师傅';
}

function deliverySummary(p, e, original, state) {
    if (e.app !== 'food' || !['moving', 'new'].includes(state) || /自提|到店取餐/.test(e.status)) return '';
    const name = riderName(e, state);
    const { label, due, base, date } = deliveryWindow(e, original, stats(e.lines?.[0] || e).minutes);
    const countdown =
        due == null
            ? ''
            : '<span class="od-remaining" data-due="' +
              due +
              '" data-base="' +
              base +
              '" data-day="' +
              esc(date) +
              '">' +
              remaining(due, base, date, p.time(), p.date()) +
              '</span>';
    return (
        '<span class="od-eta"><span class="od-eta-time"><b>' +
        esc(label) +
        '</b>' +
        countdown +
        '</span><span class="od-rider">' +
        riderIcon +
        (name ? '骑手 ' + esc(name) : '等待骑手接单') +
        '</span></span>'
    );
}

export function refreshDeliveryClock(root, p) {
    for (const node of root.querySelectorAll('.od-remaining[data-due]')) {
        const { due, base, day } = node.dataset;
        const label = remaining(Number(due), Number(base), day, p.time(), p.date());
        if (node.textContent !== label) node.textContent = label;
    }
}

function listCard(ui, e, original) {
    const state = orderGroup(e),
        food = ui.app === 'food';
    const text = updateText(e);
    const names = [e.store, e.title, e.recipient, e.status, title(e), rootId(e), e.place].filter(Boolean).join(' ');
    const found = matches(names, ui.orderQuery);
    const head = '<span class="od-vendor">' + store(e) + '<em>' + esc(title(e)) + '</em></span>';
    const total =
        !food && e.cents
            ? '<span class="od-sum">' +
              (e.lines?.length > 1 ? '共' + e.lines.length + '种商品　' : '') +
              totalName(e) +
              amount(e.cents) +
              '</span>'
            : '';
    const extra =
        (state === 'moving' || (food && state === 'new')) && (text || e.place || e.recipient)
            ? '<span class="od-update">' +
              (food ? icon('MapPin', 15) : truck) +
              '<span>' +
              esc(text || [food ? '送至' : '收货', e.recipient, e.place].filter(Boolean).join(' · ')) +
              '</span></span>'
            : '';
    const time = food
        ? '<span class="od-when">' +
          esc([original.time, e.recipient && '送给 ' + e.recipient].filter(Boolean).join(' · ')) +
          '</span>'
        : '';
    return (
        '<div class="od-panel w-order od-' +
        state +
        '" data-order-find="' +
        esc(names) +
        '"' +
        (found ? '' : ' hidden') +
        '>' +
        action(
            'detail',
            '查看订单 · ' + e.store,
            e.id,
            'od-open',
            head + time + goods(ui, e, false) + total + deliverySummary(ui.p, e, original, state) + extra,
        ) +
        orderButtons(ui, e, false) +
        '</div>'
    );
}
const matches = (names, query = '') => names.toLowerCase().includes(query.trim().toLowerCase());

export function filterOrders(ui, input) {
    ui.orderQuery = input.value;
    for (const node of ui.v.page.querySelectorAll('[data-order-find]'))
        node.hidden = !matches(node.dataset.orderFind, ui.orderQuery);
    ui.v.$('main').scrollTop = 0;
}

export function orderList(ui, cart) {
    const { world, app, p } = ui;
    const food = app === 'food',
        orders = world.orders(app);
    p.seen(world.events(app).filter((e) => e.kind === 'order'));
    const choices = { ...filters[app] };
    if (!food && orders.some((e) => orderGroup(e) === 'pay')) choices.pay = '待付款';
    const selected = Object.hasOwn(choices, ui.orderFilter) ? ui.orderFilter : 'all';
    const tabs = Object.entries(choices)
        .map(([key, label]) => action('orderFilter', label, key, selected === key ? 'on' : ''))
        .join('');
    const search =
        '<label class="od-search">' +
        icon('Search', 16) +
        '<input type="search" id="order-query" maxlength="80" aria-label="搜索订单" placeholder="' +
        (food ? '搜索商家、菜品或收件人' : '搜索订单、宝贝或收件人') +
        '" value="' +
        esc(ui.orderQuery) +
        '"></label>';
    const back = action('back', '返回', '', 'w-hit', icon('ChevronLeft', 23));
    const heading = '<div class="od-heading">' + back + '<b>我的订单</b>' + search + '</div>';
    const cards = orders
        .filter((e) => {
            const state = orderGroup(e);
            return (
                selected === 'all' ||
                (selected === 'active' ? ['new', 'moving', 'pay'].includes(state) : selected === state)
            );
        })
        .map((e) => listCard(ui, e, world.find(app, rootId(e)) || e))
        .join('');
    const blank =
        '<div class="od-blank">' +
        icon(food ? 'Receipt' : 'Bag', 47, 1.4) +
        (orders.length ? '没有符合条件的订单' : '暂时没有订单') +
        action('tab', food ? '去看看吃什么' : '去逛逛', 'feed', 'od-cta') +
        '</div>';
    return (
        '<div class="od-head">' +
        heading +
        '<div class="od-tabs">' +
        tabs +
        '</div></div><main class="od-list">' +
        cards +
        blank +
        '</main>' +
        ui.bottom(cart)
    );
}

function info(name, value) {
    return value ? '<div class="od-info"><span>' + name + '</span><b>' + esc(value) + '</b></div>' : '';
}
function address(e) {
    if (!e.place && !e.recipient) return '';
    return (
        '<div class="od-address">' +
        icon('MapPin', 21, 2.2) +
        '<div><b>' +
        esc(e.place || e.recipient) +
        '</b>' +
        (e.place && e.recipient ? '<small>' + esc(e.recipient) + '</small>' : '') +
        '</div></div>'
    );
}
function foodProgress(p, e, original, state) {
    const stage =
        state === 'done' ? 3 : state === 'moving' ? 2 : /备餐|出餐|已接单|制作|待取餐/.test(e.status) ? 1 : 0;
    const active = !['closed', 'done', 'pay'].includes(state);
    const update =
        updateText(e) ||
        (state === 'closed' && returned(e.status) && e.payment === 'wallet' ? '已退回微信钱包' : '');
    const steps = active
        ? '<span class="od-stages">' +
          phases
              .map((label, i) => '<span class="' + (i <= stage ? 'passed' : '') + '"><i></i>' + label + '</span>')
              .join('') +
          '</span>'
        : '';
    return (
        (active ? routeArt(stage === 2) : '') +
        action(
            'orderProgress',
            '查看进度',
            e.id,
            'od-panel od-delivery',
            '<strong>' +
                esc(title(e)) +
                icon('ChevronRight', 19, 2.5) +
                '</strong>' +
                deliverySummary(p, e, original, state) +
                (update ? '<span class="od-note">' + esc(update) + '</span>' : '') +
                steps,
        )
    );
}
function shopProgress(e, state) {
    return (
        '<div class="od-headline"><strong>' +
        esc(title(e)) +
        '</strong>' +
        parcel +
        '</div>' +
        '<div class="od-panel od-destination">' +
        action(
            'orderProgress',
            '查看物流和订单进度',
            e.id,
            'od-logistics',
            truck +
                '<span><b>' +
                esc(updateText(e) || e.status) +
                '</b><small>' +
                esc(
                    [e.time, state === 'moving' || state === 'done' ? '查看物流' : '查看订单进度']
                        .filter(Boolean)
                        .join(' · '),
                ) +
                '</small></span>' +
                arrow,
        ) +
        address(e) +
        '</div>'
    );
}

export function orderDetail(ui, e) {
    const { app, world, p } = ui;
    const entry = sharedItem(world, app, e.id) || e;
    const original = world.find(app, rootId(entry)) || entry;
    const state = orderGroup(entry),
        food = app === 'food';
    p.seen([entry]);
    const caption = food ? '外卖订单' : '订单详情';
    const head = ui.header(
        caption,
        p.guest ? '' : action('share', '分享订单', entry.id, 'w-hit', icon('NoteShare', 21)),
    );
    const summary = food ? foodProgress(p, entry, original, state) : shopProgress(entry, state);
    const total = entry.cents ? '<div class="od-total">' + totalName(entry) + amount(entry.cents) + '</div>' : '';
    const receipt =
        '<div class="od-panel od-receipt"><div class="od-vendor">' +
        store(entry, false) +
        '</div>' +
        goods(ui, entry, true) +
        total +
        '</div>';
    const details = info('收件人', entry.recipient) + info('收货地址', entry.place);
    const rider = food && state === 'done' && !/自提/.test(entry.status) ? info('配送骑手', riderName(entry, state)) : '';
    const destination =
        food && (details || entry.memo || rider)
            ? '<div class="od-panel od-details"><b>配送信息</b>' + rider + details + info('订单备注', entry.memo) + '</div>'
            : '';
    const id = rootId(entry);
    const bill =
        '<div class="od-panel od-details"><b>订单信息</b>' +
        '<div class="od-info"><span>订单编号</span><b class="od-number">' +
        esc(id) +
        '</b>' +
        action('copyOrder', '复制', entry.id) +
        '</div>' +
        info('下单时间', original.time) +
        (!entry.recipient && entry.from && entry.from !== entry.store ? info('下单人', entry.from) : '') +
        (entry.payment === 'wallet'
            ? info('支付方式', returned(entry.status) ? '已退回微信钱包' : '微信钱包余额')
            : '') +
        (!food ? info('订单备注', entry.memo) : '') +
        (updateText(original) && updateText(original) !== updateText(entry)
            ? info('下单说明', updateText(original))
            : '') +
        '</div>';
    return (
        head +
        '<main class="w-tracking od-detail od-' +
        state +
        '">' +
        summary +
        receipt +
        destination +
        bill +
        '</main>' +
        orderButtons(ui, entry, true)
    );
}
function history(ui, entry) {
    const rows = ui.world.events(ui.app).filter((x) => x.kind === 'order' && rootId(x) === rootId(entry));
    const events = rows.slice(0, rows.findIndex((x) => x.id === entry.id) + 1);
    const original = ui.world.find(entry.app, rootId(entry)) || entry;
    const progress = deliverySummary(ui.p, entry, original, orderGroup(entry));
    const body = events
        .map((x, i) => {
            const text =
                x.text && x.text !== delivery(entry) && x.text !== events[i - 1]?.text && x.text !== x.title
                    ? x.text
                    : '';
            return (
                '<div><b>' +
                esc(x.status) +
                '</b><time>' +
                esc(x.time) +
                '</time>' +
                (text ? '<p>' + esc(text) + '</p>' : '') +
                '</div>'
            );
        })
        .reverse()
        .join('');
    ui.v.tools.sheet(
        ui.app === 'food' ? '配送进度' : '订单与物流进度',
        progress + '<div class="od-history">' + body + '</div>',
        'od-' + ui.app,
    );
}
async function copyNumber(v, id) {
    try {
        await navigator.clipboard.writeText(id);
        v.tip('订单编号已复制');
    } catch {
        v.tools.sheet(
            '长按复制订单编号',
            '<input class="od-copy" aria-label="订单编号" readonly value="' + esc(id) + '">',
        );
        v.$('.od-copy')?.select();
    }
}
export function orderControl(ui, key, id) {
    if (key === 'orderFilter') {
        ui.orderFilter = id;
        ui.v.paint();
        return true;
    }
    if (!['orderProgress', 'copyOrder', 'orderAgain'].includes(key)) return false;
    const e = sharedItem(ui.world, ui.app, id);
    if (e?.kind !== 'order') return true;
    if (key === 'orderProgress') history(ui, e);
    if (key === 'copyOrder') copyNumber(ui.v, rootId(e));
    if (key === 'orderAgain') {
        if (!ui.world.repeatOrder(ui.app, id)) {
            ui.v.tip('商品或数量已变化，未加入购物车');
            return true;
        }
        ui.enter();
        ui.tab = 'cart';
        ui.v.paint();
        ui.v.tip(ui.app === 'food' ? '已加入购物袋，请确认后下单' : '已加入购物车，请确认后下单');
    }
    return true;
}
