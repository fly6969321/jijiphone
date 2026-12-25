// Story and phone share a record. A voice invitation only records the
// player's decision in this story. It never dials a number or requests audio.
import { callLabels, voiceEvent } from './calls.js';
import { avatar, btn, esc, icon, wechat } from './art.js';
import { wallet } from './ledger.js';
import { dollars } from './messages.js';

const payMark = '<svg viewBox="0 0 32 32" width="25" height="25" aria-hidden="true">' +
    '<path fill="#07c160" d="M30 15.2C30 22 23.7 27 16 27a17 17 0 0 1-5-.75L5.8 29l1.4-5C4 21.8 2 18.7 2 15.2 2 8.4 8.3 3 16 3s14 5.4 14 12.2Z"/>' +
    '<path fill="white" d="m8 13 6.5 3L26 8.4l-11.2 12a1 1 0 0 1-1.6-.1Z"/></svg>';
const handset = '<svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">' +
    '<path fill="currentColor" d="M4 2h4l1.8 5.5-2.5 2.3a18 18 0 0 0 7 7l2.3-2.5L22 16v4a2 2 0 0 1-2.2 2C11 21.2 2.8 13 2 4.2A2 2 0 0 1 4 2Z"/></svg>';

// Older screen annotations store the app name as a title prefix.
function service(e) {
    const [app, ...rest] = e.channel === '屏幕记录' ? (e.title || '').split(' · ') : [e.channel, e.title];
    const title = rest.join(' · ');
    const payment = /微信支付|微信收款|微信付款|收款助手|支付宝|支付通知|收款通知|银行到账/.test(app) ||
        (/^(?:微信|通知|服务通知|支付|屏幕记录)$/.test(app) && /微信支付|收款助手|支付宝|收款到账/.test(e.from + title));
    return { ...e, app, title, payment };
}
function money(text) {
    // Never treat a time, order number, balance or one of several amounts
    // as the amount of a transaction.
    if (/余额|额度|尾号|汇率/.test(text)) return;
    const found = [...text.matchAll(/(?:[¥￥]\s*(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d{1,2})?(?![.\d])\s*元?|(?<![\d.,])(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d{1,2})?\s*元)/gu)];
    if (found.length !== 1) return;
    const value = Number(found[0][0].replace(/[¥￥,元\s]/g, ''));
    if (!Number.isSafeInteger(Math.round(value * 100))) return;
    const prefix = text.slice(0, found[0].index);
    const sign = prefix.match(/([+＋−-])\s*$/)?.[1] || '';
    const detail = (prefix.replace(/[+＋−-]\s*$/, '') + text.slice(found[0].index + found[0][0].length))
        .replace(/^[，,·\s：:]+|[，,·\s：:。]+$/g, '');
    return { value: value.toFixed(2), sign, detail };
}
export function isWeChatPay(event) {
    if (event.kind !== 'record' || event.deviceName) return false;
    const e = service(event);
    return e.payment && !/支付宝/.test(e.app) && /微信|收款助手/.test(e.app + e.from + e.title + e.text);
}

// Read the active wallet and the owner's notifications. A notice on another
// device is never evidence that the user paid, and viewing cannot create a bill.
function payEntries(p) {
    const notices = p.timeline.stream.filter(e => e.owner === p.owner && isWeChatPay(e));
    const outgoing = wallet(p).rows.filter(e => e.from === p.owner);
    if (!notices.length) return outgoing;
    if (!outgoing.length) return notices.reverse();
    const order = new Map(p.timeline.stream.map((e, i) => [e.id, i]));
    return [...outgoing, ...notices].sort((a, b) => b.ix - a.ix ||
        (order.get(b.id) ?? -1) - (order.get(a.id) ?? -1));
}
function payLabel(e) {
    if (e.kind === 'record') return service(e).title || e.text || '支付通知';
    const kind = e.format === 'red' ? '红包' : e.format === 'purchase' ? '付款' : '转账';
    return kind + (e.receipt === 'accept' ? '成功' : e.receipt === 'refund' ?
        (e.format === 'purchase' ? '已退款' : '已退回') : '待领取');
}
export function payThread(p, badge) {
    const latest = payEntries(p)[0];
    const preview = latest ? payLabel(latest) + (latest.kind === 'record' ? '' :
        ' · ' + latest.to + ' ¥' + dollars(latest.cents)) : '暂无付款记录';
    const unread = p.unbox().filter(isWeChatPay).length;
    return '<div data-find="微信支付 ' + esc(preview) + '">' + btn('wechatPay', '微信支付',
        '<div class="withBadge"><i class="pay-avatar">' + payMark + '</i>' + badge(unread) + '</div>' +
        '<div class="lines"><div><b>微信支付</b><time>' + esc(latest?.time || '') + '</time></div>' +
        '<span>' + esc(preview) + '</span></div>', '', 'thread pay-thread') + '</div>';
}
export function payHistory(p) {
    const entries = p.guest ? [] : payEntries(p);
    p.seen(entries.filter(e => e.kind === 'record'));
    const cards = entries.map(e => e.kind === 'record' ? serviceCard(p, e) :
        paymentNotice({ id: e.id, app: '微信支付', from: e.to, title: payLabel(e),
            text: '¥' + dollars(e.cents), time: e.time }, e));
    return '<main class="service-page pay-page">' +
        (cards.join('') || '<div class="empty">暂无付款记录</div>') + '</main>';
}
function paymentNotice(e, bill) {
    const wechat = /微信|收款助手/.test(e.app + e.from + e.title + e.text);
    const amount = money(e.text);
    const direction = !bill && /收款|到账|入账/.test(e.title + e.text) ? '收款' : '付款';
    const brand = wechat ? '微信支付' : e.app;
    const source = e.from && e.from !== e.deviceName && e.from !== brand ? e.from : '';
    const detail = amount ? amount.detail : e.text;
    const field = (key, value) => value ? '<div><dt>' + key + '</dt><dd>' + esc(value) + '</dd></div>' : '';
    const caption = /^(?:微信|支付宝)?(?:收款|付款|支付|转账|退款|到账|入账)(?:金额|成功)?$/.test(detail) ? detail : '';
    const title = e.title || (source && !caption ? source : brand + '通知');
    const details = icon('Receipt', 17) + '<span>' + (amount ? direction + '详情' : '通知详情') +
        '</span>' + icon('ChevronRight', 16);
    return '<div class="pay-notice' + (wechat ? ' wx-pay' : '') + '" data-record="' + esc(e.id) + '">' +
        (e.time ? '<time>' + esc(e.time) + '</time>' : '') +
        '<section><div class="pay-source">' + (wechat ? payMark : icon('Wallet', 21)) +
        '<span>' + esc(brand) + '</span></div><h3>' + esc(title) + '</h3>' +
        (amount ? '<div class="pay-total"><small>' + esc(caption || '金额') +
            '</small><strong style="--amount-size:' + (amount.value.length > 10 ? 22 : amount.value.length > 7 ? 30 : 40) +
            'px"><span>' + esc(amount.sign) + '¥</span>' + amount.value + '</strong></div>' : '') +
        '<dl>' + (bill ? field('收款方', bill.to) + field('发起时间', e.time) + field('备注', bill.note) :
            field('通知来源', source !== title ? source : '') + field('通知时间', e.time) +
            field('通知内容', !caption && detail !== title ? detail : '')) + '</dl>' +
        (bill ? btn(bill.format === 'purchase' ? 'wallet-order' : 'payment', '付款详情', details, e.id, 'pay-bill') :
            '<div class="pay-bill">' + details + '</div>') + '</section></div>';
}
function callKey(e, action, label) {
    return btn('voice-' + action, label, '<i>' + handset + '</i><span>' + label + '</span>', e.id, 'voice-key ' + action);
}

export function voiceScreen(p, e, back = '') {
    const state = e.callState || 'ringing';
    const face = avatar(e.from, p, 88);
    const controls = state === 'ringing'
        ? callKey(e, 'decline', '拒绝') + callKey(e, 'answer', '接听')
        : state === 'connected' ? callKey(e, 'end', '挂断') : '';
    return '<main class="voice-invite" data-record="' + esc(e.id) + '" data-call="' + esc(state) + '">' +
        '<div class="voice-blur" aria-hidden="true">' + face + '</div>' +
        '<div class="voice-body">' + back +
        '<div class="voice-person">' + face + '<strong>' + esc(e.from) + '</strong>' +
        '<span role="status">' + callLabels[state] + '</span></div>' +
        '<div class="voice-keys">' + controls + '</div>' +
        '<div class="voice-brand">' + wechat + '微信语音通话</div></div></main>';
}

function callLog(p, e) {
    const missed = ['declined', 'missed'].includes(e.callState) || /未接|没有接听|已拒接/.test(e.title + e.text);
    const label = e.callState ? '微信语音 · ' + callLabels[e.callState] : e.title || e.text || '来电';
    const detail = [e.text, e.callStatus].filter((text) => text && text !== label).join(' · ');
    return '<section class="call-log' + (missed ? ' missed' : '') + '" data-record="' + esc(e.id) + '">' +
        '<div class="call-contact">' + avatar(e.from, p, 72) + '<strong>' + esc(e.from) + '</strong></div>' +
        '<div class="call-summary">' + handset + '<b>' + esc(label) + '</b>' +
        '<time>' + esc(e.time) + '</time></div>' +
        (!e.callState && detail ? '<p>' + esc(detail) + '</p>' : '') + '</section>';
}
function notePage(e) {
    return '<div class="notes-page" data-record="' + esc(e.id) + '"><time>' + esc(e.time) + '</time>' +
        '<h2>' + esc(e.title) + '</h2><p>' + esc(e.text) + '</p></div>';
}
function notification(e) {
    const parcel = /快递|驿站|物流|取件|菜鸟|丰巢/.test(e.app);
    const clock = /闹钟|时钟/.test(e.app);
    const calendar = /日历|日程/.test(e.app);
    const ride = /打车|出行|车票|铁路|航班/.test(e.app);
    const color = parcel ? ' parcel' : calendar ? ' calendar' : clock ? ' alarm' : ride ? ' transit' : '';
    const mark = parcel ? 'Bag' : clock || calendar ? 'Clock3' : ride ? 'MapPin' : 'Bell';
    const source = e.from && e.from !== e.deviceName && e.from !== e.app ? e.from : e.app;
    const code = parcel && e.text.match(/(?:取件码|取货码|提货码|取件号)[为是：:\s]*([A-Za-z0-9]+(?:[-－][A-Za-z0-9]+)*)/);
    const body = code ? esc(e.text.slice(0, code.index)) + '<strong class="parcel-code">' + esc(code[0]) +
        '</strong>' + esc(e.text.slice(code.index + code[0].length)) : esc(e.text);
    return '<section class="service-notice' + color + '" data-record="' + esc(e.id) + '"><div><i>' +
        icon(mark, 16) + '</i><span>' + esc(source) + '</span><time>' + esc(e.time) + '</time></div>' +
        (e.title ? '<h3>' + esc(e.title) + '</h3>' : '') + '<p>' + body + '</p></section>';
}
export function serviceCard(p, event) {
    const e = service(event);
    if (e.payment) return paymentNotice(e);
    if (e.app === '电话') {
        const log = callLog(p, e);
        return e.callState === 'ringing' || e.callState === 'connected'
            ? btn('voiceCall', '查看微信语音通话', log, e.id, 'voice-open') : log;
    }
    if (e.app === '备忘录') return notePage(e);
    return notification(e);
}
export function serviceScreen(p, event, back = '') {
    const e = service(event);
    if (event.callState || voiceEvent(event) === 'incoming') return voiceScreen(p, event, back);
    const app = e.app || event.channel || '屏幕记录';
    const theme = e.payment ? ' pay-page' : app === '备忘录' ? ' notes' : app === '电话' ? ' calls' : '';
    return '<header class="service-head' + theme + '">' + (back || icon('ChevronLeft', 23)) + '<strong>' +
        esc(app) + '</strong><aside>' + icon('Ellipsis', 23) + '</aside></header>' +
        '<main class="service-page' + theme + '">' + serviceCard(p, event) + '</main>';
}
