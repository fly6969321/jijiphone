import { chineseNumber } from './scene-clock.js';

const clock = /^(?:[01]?\d|2[0-3]):[0-5]\d$/;
const arrival = /^(?:送达|送到|送来|到达|到(?!店|机场|家|公司|车站))/;
const duration = /([〇零一二三四五六七八九十两]{1,3}|\d{1,3})\s*分钟|半小时/;
const normalize = (s) => (typeof s === 'string' ? s.normalize('NFKC').trim() : '');

function estimate(value) {
    const s = typeof value === 'number' ? String(value) : normalize(value);
    if (clock.test(s)) return { eta: s.padStart(5, '0') };
    if (!s) return;
    const part = s.match(duration);
    if (part && part[0] !== s) return;
    const n = part?.[1] || s;
    if (n === '半小时') return { minutes: 30 };
    if (!/^(?:\d{1,3}|[一二两三四五六七八九]?十[一二三四五六七八九]?|[一二两三四五六七八九])$/.test(n)) return;
    const minutes = /^\d/.test(n) ? Number(n) : chineseNumber(n);
    if (Number.isInteger(minutes) && minutes > 0 && minutes <= 360) return { minutes };
}

// A food cue and the arrival have to refer to the same sentence. Do not use a
// passenger's arrival, the time to prepare a meal or an unrelated clock header.
function fromText(text, inOrder = false) {
    const found = {};
    for (const sentence of normalize(text).split(/[。！？!?；;\n]/)) {
        const start = inOrder ? 0 : sentence.search(/外卖|骑手|配送员|送餐员|餐品|美团|送餐/);
        if (start < 0) continue;
        const s = sentence.slice(start, start + 120);
        const rider = s.match(
            /(?:骑手|外卖员|送餐员|配送员)\s*(?:是|叫|为|:)?\s*([\p{Script=Han}]{1,2}师傅|[小老][\p{Script=Han}])/u,
        );
        if (rider && !['小哥', '老哥'].includes(rider[1])) found.rider = rider[1];
        const time =
            s.match(/预计送达(?:时间)?\s*:?\s*((?:[01]?\d|2[0-3]):[0-5]\d)/) ||
            s.match(/\b((?:[01]?\d|2[0-3]):[0-5]\d)\s*(?:左右|前)?(?:送达|送到|送来|到达|到)/);
        const span = time || s.match(duration);
        if (
            !span ||
            /(?:我|他|她|飞机|火车|航班)(?:还[有要]|大概|再|也|预计|得|要|约|\s)*$/.test(s.slice(0, span.index))
        )
            continue;
        const tail = s.slice(span.index + span[0].length).replace(/^(?:左右|后|内|就|会|能|可|即将|大概|\s)*/, '');
        if (!time && !arrival.test(tail)) continue;
        const item = estimate(time ? time[1] : span[0]);
        if (item) found.estimate = item;
    }
    return found;
}

export function deliveryFields(d, body) {
    const fields = fromText(body, true);
    const rider = normalize(d.rider || d.courier || d.riderName || d.骑手);
    if (/^[\p{L}·* ]{1,20}$/u.test(rider) && !/待分配|暂无|未知|未接单/.test(rider)) fields.rider = rider;
    const time = estimate(d.eta) || estimate(d.minutes ?? d.etaMinutes ?? d.预计送达);
    if (time) fields.estimate = time;
    return fields;
}

// Only enrich the existing order. Never infer an order from a conversation,
// combine unrelated turns, or write the derived values back to saved messages.
export function linkDelivery(items, visible = '', owner = '') {
    const orders = items.filter((e) => e.app === 'food' && e.kind === 'order');
    if (orders.length !== 1) return items;
    const order = orders[0];
    if (order.rider && order.estimate?.eta) return items;
    const details = order.owner === owner ? fromText(visible) : {};
    for (const e of items) {
        if (e.kind !== 'msg' || e.from !== order.from || e.owner !== order.owner || e.format === 'share') continue;
        const hint = fromText(e.text);
        if (hint.estimate && e.time) hint.estimate.start = e.time;
        Object.assign(details, hint);
    }
    if (!details.estimate && !details.rider) return items;
    const linked = { ...details, ...order };
    if (details.estimate && !order.estimate?.eta) linked.estimate = details.estimate;
    return items.map((e) => (e === order ? linked : e));
}

const minutesOfDay = (s) => Number(s.slice(0, 2)) * 60 + Number(s.slice(3));
const pad = (n) => String(n).padStart(2, '0');

// Keep the original time until an actual new estimate arrives. The due time
// may be greater than 1440 for a delivery on the following day.
export function deliveryWindow(order, original, fallback) {
    const hint = order.estimate || {};
    const start = hint.start || original.time;
    const date = hint.date || original.orderDate || '';
    const minutes = hint.minutes || fallback;
    if (!clock.test(start))
        return { label: hint.eta ? '预计 ' + hint.eta + ' 送达' : '预计 ' + minutes + ' 分钟送达' };
    const base = minutesOfDay(start);
    let due = hint.eta ? minutesOfDay(hint.eta) : base + minutes;
    if (due < base - 720) due += 1440;
    const time = pad(Math.floor(due / 60) % 24) + ':' + pad(due % 60);
    return { label: '预计 ' + time + ' 送达', due, date, base };
}

// The story may give just the month and day, with or without a weekday.
// Delivery windows last at most six hours, so a day change is enough here.
const monthDay = (date) => date.split(' ')[0].replace(/^\d{4}-0?(\d+)-0?(\d+)$/, '$1月$2日');

export function remaining(due, base, date, now, today) {
    if (!clock.test(now)) return '';
    let elapsed = minutesOfDay(now);
    if (date && today && date !== today) {
        if (!date.includes('月') && !today.includes('月')) elapsed += (Date.parse(today) - Date.parse(date)) / 60000;
        else if (monthDay(date) !== monthDay(today)) elapsed += 1440;
    } else if (elapsed < base - 720) elapsed += 1440;
    const left = due - elapsed;
    if (!Number.isFinite(left) || elapsed < base || left > 360) return '';
    return left > 0 ? '还需 ' + left + ' 分钟' : '已到预计时间';
}
