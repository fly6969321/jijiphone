import { btn, esc, icon } from './art.js';
import { cover } from './app-art.js';
import { hash } from './engine.js';
import { price } from './world.js';

// These are local filters. Selecting a category never sends an API request.
const categories = {
    food: [
        ['快餐便当', 'breakfast', /饭|餐|便当|盖浇|汉堡|炸鸡/],
        ['面食小吃', 'dumpling', /面|粉|饺|包子|小吃|早茶|馄饨/],
        ['咖啡茶饮', 'tea', /咖啡|茶饮|拿铁|奶茶|果汁|饮品/],
        ['甜点烘焙', 'cake', /蛋糕|烘焙|甜品|甜点|面包|奶油|饼干/],
        ['轻食沙拉', 'kitchen', /蔬菜|轻食|沙拉|低脂|低卡/],
    ],
    shop: [
        ['数码', 'camera', /相机|耳机|手机|电脑|数码|键盘|充电/],
        ['美妆', 'blush', /美妆|眼影|粉底|腮红|口红|唇|护肤|香水/],
        ['服饰', 'clothes', /衫|衣|裤|鞋|裙|包|服饰|袜/],
        ['家居', 'room', /家居|枕|灯|床|沙发|摆件|花瓶|桌/],
        ['文具', 'books', /文具|笔|书|手账|字帖|本子/],
    ],
};
const photo = (name) => new URL('./social/' + name + '.jpg', import.meta.url).href;
const stock = {
    basket: 'dumpling',
    coffee: 'coffee',
    noodles: 'noodles',
    breakfast: 'breakfast',
    kitchen: 'kitchen',
    bread: 'bread',
    camera: 'camera',
    palette: 'palette',
    clothes: 'clothes',
    skincare: 'skincare',
};
export const marketPhoto = (e) => (e.local && Object.hasOwn(stock, e.art) ? photo(stock[e.art]) : '');

// Cosmetic numbers are stable per fictional listing. They never enter orders, prompts or saved events.
export function stats(e) {
    const n = parseInt(hash(e.store + '|' + e.title), 36);
    const sold = (1 + (n % 48)) * 100;
    const distance = (4 + ((n >>> 8) % 38)) / 10;
    const minutes = 16 + Math.floor(distance * 4) + ((n >>> 16) % 9);
    return { sold, distance, minutes, rating: (4.5 + ((n >>> 11) % 6) / 10).toFixed(1) };
}
const money = (e) =>
    e.cents
        ? '<strong class="mk-money"><i>¥</i>' + price(e.cents).slice(1) + '</strong>'
        : '<span class="mk-unknown">价格待定</span>';
const choice = (key, value, active, label = esc(value)) =>
    btn('w-' + key, value, label, value, active ? 'selected' : '');

export function marketCard(ui, e, qty = 0) {
    const food = e.app === 'food';
    const { rating, distance, minutes, sold } = stats(e);
    const thumb = '<div class="w-thumb">' + cover(e, ui.stock(e)) + '</div>';
    const title = esc(e.title || e.text);
    const store = esc(e.store || e.from);
    const info = food
        ? '<div class="mk-vendor"><b>' +
          store +
          '</b>' +
          '<div class="mk-meta"><em>★ ' +
          rating +
          '</em>月售' +
          sold +
          '+<span>' +
          minutes +
          '分钟 · ' +
          distance +
          'km</span></div><div class="mk-dish">' +
          title +
          '</div>' +
          '<div class="mk-price">' +
          money(e) +
          '<small>免配送费</small></div></div>'
        : '<div class="mk-item"><b>' +
          (e.local ? '<i>好物</i>' : '') +
          title +
          '</b><div class="mk-price">' +
          money(e) +
          '<small>' +
          sold +
          '+人付款</small></div>' +
          '<div class="mk-store">' +
          icon('Store', 12) +
          store +
          '</div></div>';
    const add =
        e.cents && !ui.p.guest
            ? btn(
                  'w-add',
                  '加入购物车',
                  icon(food ? 'Plus' : 'Cart', food ? 18 : 16, 2.3) + (qty ? '<i>' + qty + '</i>' : ''),
                  e.id,
                  'mk-add',
              )
            : '';
    return (
        '<div class="w-card mk-card">' +
        btn('w-detail', title ? e.title || e.text : e.store, thumb + info, e.id, 'w-open') +
        add +
        '</div>'
    );
}

export function marketDetailInfo(e) {
    const { rating, distance, minutes, sold } = stats(e);
    const food = e.app === 'food';
    return (
        '<div class="mk-detail-price">' +
        money(e) +
        '<small>' +
        (food ? '月售' + sold + '+' : '已售 ' + sold + '+ 件') +
        '</small></div>' +
        '<div class="mk-item-name">' +
        esc(e.title) +
        '</div>' +
        (e.text && e.text !== e.title ? '<p>' + esc(e.text) + '</p>' : '') +
        '<div class="mk-service"><span>' +
        (food ? '配送' : '快递') +
        '</span>' +
        (food ? '预计 ' + minutes + ' 分钟送达 · 距离 ' + distance + 'km' : '包邮 · 送至下单时填写的地点') +
        '</div><div class="mk-service">' +
        icon('Store', 18) +
        '<b>' +
        esc(e.store) +
        '</b><em>★ ' +
        rating +
        '</em></div>'
    );
}

function marketHeader(ui) {
    const food = ui.app === 'food';
    const hour = Number(ui.p.time().split(':')[0]);
    const period =
        hour < 5 || hour >= 21
            ? '夜宵'
            : hour < 10
              ? '早餐'
              : hour < 14
                ? '午餐'
                : hour < 17
                  ? '下午茶'
                  : '晚餐';
    const bar = food
        ? '<b>' + icon('MapPin', 18, 2.3) + '美团外卖</b><span class="mk-time">' + period + '时段</span>'
        : '<b class="mk-tao">淘宝</b><div class="mk-tabs">' +
          ['推荐', '销量', '低价'].map((s) => choice('sort', s, ui.marketSort === s)).join('') +
          '</div>';
    return (
        '<div class="mk-head"><div class="mk-top">' +
        btn('w-back', '返回', icon('ChevronLeft', 22, 2.3)) +
        bar +
        btn('w-tab', '我的订单', icon('Receipt', 19), 'orders') +
        '</div><div class="mk-search"><label>' +
        icon('Search', 17, 2) +
        '<input id="w-query" type="search" maxlength="80" aria-label="搜索" placeholder="' +
        (food ? '搜索商家、菜品' : '搜宝贝、搜店铺') +
        '" value="' +
        esc(ui.search) +
        '"></label>' +
        btn('w-search', '搜索', '搜索') +
        '</div></div>'
    );
}

export function storefront(ui, cart) {
    const { app, p, world, marketSort: sort } = ui;
    const food = app === 'food';
    const query = ui.search.trim().toLowerCase();
    const category = categories[app].find(([name]) => name === ui.marketCategory);
    let rows = world.catalog(app);
    if (query)
        rows = rows.filter(
            (e) =>
                ui.matches?.includes(e.id) ||
                [e.from, e.store, e.title, e.text].join(' ').toLowerCase().includes(query),
        );
    if (category) rows = rows.filter((e) => category[2].test(e.store + ' ' + e.title));
    if (sort === '低价') rows.sort((a, b) => (a.cents || Infinity) - (b.cents || Infinity));
    if (sort === '销量') rows.sort((a, b) => stats(b).sold - stats(a).sold);
    if (sort === '距离') rows.sort((a, b) => stats(a).distance - stats(b).distance);
    p.seen(rows.filter((e) => e.source));
    const filters = query
        ? '<div class="mk-query"><b>搜索结果 · ' +
          rows.length +
          '</b>' +
          btn('w-clear', '清除搜索', '清除搜索') +
          '</div>'
        : '<div class="mk-categories">' +
          categories[app]
              .map(([name, key]) =>
                  choice(
                      'marketCategory',
                      name,
                      category?.[0] === name,
                      '<img src="' + esc(photo(key)) + '" alt=""><span>' + name + '</span>',
                  ),
              )
              .join('') +
          '</div>';
    const busy = p.pending?.app === app;
    const reload = query ? '搜索新内容' : '换一批';
    const sortBar =
        '<div class="mk-controls">' +
        (food
            ? ['推荐', '销量', '距离', '低价']
                  .map((s) =>
                      choice('sort', s, sort === s, s === '推荐' ? '综合推荐' : s === '距离' ? '距离近' : s),
                  )
                  .join('')
            : '<b>' + esc(category?.[0] || (sort === '推荐' ? '猜你喜欢' : sort + '优先')) + '</b>') +
        (p.guest
            ? ''
            : btn(
                  'w-refresh',
                  reload,
                  icon('RefreshCw', 13) + (busy ? ui.loading() : reload),
                  '',
                  'mk-refresh' + (busy ? ' spinning' : ''),
              )) +
        '</div>';
    const counts = new Map(cart.items.map(({ product, qty }) => [product.id, qty]));
    const body = rows.length
        ? '<div class="w-cards">' + rows.map((e) => marketCard(ui, e, counts.get(e.id))).join('') + '</div>'
        : '<div class="w-blank">' +
          icon('Search', 30) +
          '<b>' +
          (busy ? ui.loading() : '暂时没有匹配的商品') +
          '</b>' +
          btn('w-clear', '查看全部', '查看全部', '', 'w-primary') +
          (p.guest ? '' : ui.modelHint()) +
          '</div>';
    return (
        marketHeader(ui) + '<main class="mk-feed">' + filters + sortBar + body + '</main>' + ui.bottom(cart)
    );
}
