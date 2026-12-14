import { avatar, btn, esc, icon } from './art.js';
import { dollars } from './messages.js';
import { logos } from './app-art.js';
import { shareNames } from './shares.js';
import { wallet } from './ledger.js';
export { wallet };

export function setOpening(p, value) {
    if (
        p.guest ||
        !p.enabled ||
        !p.current() ||
        typeof value !== 'string' ||
        !/^\d+(?:\.\d{1,2})?$/.test(value.trim())
    )
        return false;
    const [units, part = ''] = value.trim().split('.');
    const cents = Number(units + part.padEnd(2, '0'));
    if (!Number.isSafeInteger(cents)) return false;
    p.db.wallets = [...(p.db.wallets || []).filter((x) => x.owner !== p.me), { owner: p.me, cents }];
    p.save();
    return true;
}
const counterparty = (e, p) => (e.from === p.owner ? e.to : e.from);
const category = (e, p) =>
    e.receipt === 'accept'
        ? e.format !== 'purchase' && e.to === p.owner
            ? 'in'
            : 'out'
        : e.receipt === 'refund'
          ? 'refund'
          : 'pending';
const filters = { all: '全部', in: '收入', out: '支出', pending: '待领取', refund: '已退回' };
function bill(p, e) {
    const peer = counterparty(e, p);
    const kind = category(e, p);
    const red = e.format === 'red';
    const purchase = e.format === 'purchase';
    const title = (purchase ? shareNames[e.app] : red ? '红包' : '转账') + ' · ' + peer;
    const amount =
        red && e.to === p.owner && kind !== 'in'
            ? ''
            : (kind === 'in' ? '+' : kind === 'out' ? '−' : '') + '¥' + dollars(e.cents);
    const state =
        purchase && kind === 'refund'
            ? '已退款'
            : kind === 'pending'
              ? e.to === p.owner
                  ? '待我领取'
                  : '等待对方领取'
              : filters[kind];
    const body =
        (purchase ? '<i class="app wallet-logo">' + logos[e.app] + '</i>' : avatar(peer, p, 38)) +
        '<span><b>' +
        esc(title) +
        '</b><small>' +
        esc([e.time, e.note].filter(Boolean).join('  ')) +
        '</small></span><span><b>' +
        amount +
        '</b><small>' +
        state +
        '</small></span>';
    return (
        '<div data-find="' +
        esc([title, state, e.note, amount, e.time].join(' ')) +
        '">' +
        btn(purchase ? 'wallet-order' : 'payment', title, body, e.id, 'wallet-bill ' + kind) +
        '</div>'
    );
}
export function walletView(v, heading) {
    const { p } = v;
    if (p.guest) return heading;
    const { income, spent, balance, rows } = wallet(p);
    const bills = v.route === 'bills';
    const filter = v.billFilter || 'all';
    const shown = bills ? rows.filter((e) => filter === 'all' || category(e, p) === filter) : rows.slice(0, 4);
    const summary =
        '<div class="wallet-totals"><span>累计收入<b>¥' +
        dollars(income) +
        '</b></span><span>累计支出<b>¥' +
        dollars(spent) +
        '</b></span></div>';
    const actions = [
        ['wallet-transfer', '转账', 'ArrowLeftRight'],
        ['wallet-red', '发红包', 'Gift'],
        ['bills', '账单', 'Receipt'],
    ];
    const hero =
        '<div class="wallet-hero"><div>零钱余额' +
        btn('wallet-edit', '设置初始余额', icon('Pencil', 16)) +
        '</div><strong><small>¥</small>' +
        dollars(balance) +
        '</strong>' +
        summary +
        '</div>';
    const top = bills
        ? '<div class="search"><label>' +
          icon('Search', 16) +
          '<input id="filter" placeholder="搜索联系人、店铺、商品或金额" aria-label="搜索账单"></label></div>' +
          summary +
          '<div class="wallet-filter">' +
          Object.entries(filters)
              .map(([k, s]) => btn('wallet-filter', s, s, k, k === filter ? 'selected' : ''))
              .join('') +
          '</div>'
        : hero +
          '<div class="wallet-actions">' +
          actions.map(([a, label, g]) => btn(a, label, icon(g, 25) + label)).join('') +
          '</div><div class="wallet-heading">最近交易' +
          btn('bills', '全部账单', '全部' + icon('ChevronRight', 14)) +
          '</div>';
    return (
        heading +
        '<main class="wallet-page ' +
        (bills ? 'wallet-log' : '') +
        '">' +
        top +
        '<div class="wallet-rows">' +
        shown.map((e) => bill(p, e)).join('') +
        '</div><div id="notfound" class="empty" ' +
        (shown.length ? 'hidden' : '') +
        '>' +
        (shown.length ? '暂无匹配记录' : '暂无交易记录') +
        '</div></main>'
    );
}
export function walletAction(tools, action, id) {
    const { v, p } = tools;
    if (p.guest || !p.enabled || !p.current()) return;
    switch (action) {
        case 'wallet-order': {
            const row = wallet(p).rows.find((e) => e.id === id && e.format === 'purchase');
            if (!row) return v.tip('当前剧情中找不到这笔订单');
            v.go(row.app, row.id);
            v.apps.returnLink = row.id;
            break;
        }
        case 'wallet-edit': {
            const { opening, income, spent } = wallet(p);
            tools.sheet(
                '初始余额',
                '<label class="amount">金额 <span>¥</span><input id="wallet-start" inputmode="decimal" aria-label="初始余额" value="' +
                    dollars(opening) +
                    '"></label><p class="hint">余额按初始金额加已收、减已付计算。当前已收 ¥' +
                    dollars(income) +
                    '，已付 ¥' +
                    dollars(spent) +
                    '。</p>' +
                    btn('wallet-save', '保存', '保存', '', 'done'),
            );
            v.$('#wallet-start').select();
            break;
        }
        case 'wallet-save': {
            const value = v.$('#wallet-start')?.value;
            if (value == null || !setOpening(p, value)) return v.tip('请输入非负金额，最多保留两位小数');
            v.dismiss();
            v.paint(true);
            break;
        }
        case 'wallet-filter': {
            if (!Object.hasOwn(filters, id)) return;
            const search = v.$('#filter')?.value;
            v.billFilter = id;
            v.paint();
            if (search) {
                const el = v.$('#filter');
                el.value = search;
                v.input(el);
            }
            break;
        }
        case 'wallet-transfer':
        case 'wallet-red':
            if (!p.contacts().length) return v.tip('请先在微信添加联系人');
            tools.contacts(action + '-to');
            break;
        case 'wallet-transfer-to':
        case 'wallet-red-to':
            if (!p.contacts().includes(id)) return;
            v.go('chat', id);
            tools.paymentForm(action === 'wallet-red-to' ? 'red' : 'transfer');
            break;
    }
}
