// Read a story clock only from a status field, a standalone header, or a dated line.
// Exclude ordinary dialogue, model notes, media tags and the host's send_date.
const datePattern = /(?:^|[^\d])(\d{4})\s*[年./-]\s*(\d{1,2})\s*[月./-]\s*(\d{1,2})(?:日|号)?(?!\d)/;
const clockPattern =
    /(?:^|[^\d])(?:(凌晨|清晨|上午|早上|中午|下午|傍晚|晚上|晚间|夜里|深夜|am|pm)\s*)?(\d{1,2})\s*(?::\s*(\d{1,2})(?!\d)|[时点](?!点|也|都|儿|间|候|刻)\s*(?:(半)|(\d{1,2})分?)?)\s*(am|pm)?/i;
export function chineseNumber(value) {
    const digit = (x) => '〇一二三四五六七八九'.indexOf(x.replace('零', '〇').replace('两', '二'));
    const parts = value.split('十');
    if (parts.length === 1) return parts[0].length === 1 ? digit(value) : value;
    return (parts[0] ? digit(parts[0]) : 1) * 10 + (parts[1] ? digit(parts[1]) : 0);
}
const pad = (n) => String(n).padStart(2, '0');
function readLine(line, field = false) {
    const date = line.match(datePattern);
    const output = {};
    if (date) {
        const [year, month, day] = date.slice(1).map(Number);
        const d = new Date(year, month - 1, day, 12);
        if (d.getFullYear() === year && d.getMonth() + 1 === month && d.getDate() === day)
            output.date = year + '-' + pad(month) + '-' + pad(day);
    }
    const t = line.match(clockPattern);
    if (!t) return output;
    if (
        !field &&
        !date &&
        !t[1] &&
        !t[3] &&
        !t[4] &&
        !t[5] &&
        !/(?:时间|时刻|日期|状态栏|time|status)/i.test(line) &&
        /[\p{L}]/u.test(line.slice(t.index + t[0].length).replace(/^钟/, ''))
    )
        return output;
    const lead = line.slice(0, t.index + 1);
    if (
        !field &&
        !date &&
        !/(?:当前时间|时间|时刻|时辰|日期|现在是|状态栏|当前|status|time\b|🕐|🕰|⌚|⏰|🕒|📆|📅|⏱|[|│])/i.test(
            lead,
        ) &&
        !/^[^\p{L}\d]*(?:(?:星期|周)[一二三四五六日天])?[^\p{L}\d]*$/u.test(line.slice(0, t.index))
    )
        return output;
    let hour = +t[2],
        minute = t[4] ? 30 : Number(t[3] || t[5] || 0);
    const half = t[1] || t[6] || '';
    if (hour >= 24 || minute >= 60) return output;
    if (/下午|傍晚|晚上|晚间|夜里|深夜|pm/i.test(half) && hour < 12) hour += 12;
    if (/中午/.test(half) && hour > 0 && hour < 6) hour += 12;
    if (/凌晨|上午|am/i.test(half) && hour === 12) hour = 0;
    output.time = pad(hour) + ':' + pad(minute);
    return output;
}
export function statusClock(value, field = false) {
    const text = String(value || '')
        .replace(
            /<!--[\s\S]*?-->|<(think|thinking|reasoning|analysis|script|style|pre|code)\b[^>]*>[\s\S]*?(?:<\/\1>|$)/gi,
            '',
        )
        .replace(/<br\s*\/?>|<\/(?:p|tr|div|li|summary)>/gi, '\n')
        .replace(/<(?:time|时间|当前时间|时刻|日期)(?:\s[^>]*)?>/gi, '\n时间 ')
        .replace(/<[^>\n]{1,512}>/g, ' ')
        .replace(/&nbsp;|&#160;|\*\*/g, ' ')
        .normalize('NFKC')
        .replace(/([〇零一二三四五六七八九十两]{1,3})(?=[点时])/g, (_, n) => chineseNumber(n));
    const status = {};
    for (const line of text.split(/\r?\n/)) {
        const s = line.trim();
        if (!s || s.length > 320 || !/\d/.test(s)) continue;
        if (!field && /[“「『"]/.test(s) && !/(?:时间|日期|time)\s*["']?\s*[:=]/i.test(s)) continue;
        Object.assign(status, readLine(s, field));
    }
    return status;
}
export function variableClock(m) {
    const vars = Array.isArray(m?.variables) ? m.variables[m.swipe_id ?? 0] : m?.variables;
    const data = vars?.stat_data ?? m?.extra?.stat_data ?? m?.extra?.variables?.stat_data ?? vars;
    if (!data || typeof data !== 'object') return {};
    const out = {};
    for (const group of [data, data.世界, data.环境, data.场景, data.当前场景, data.状态栏, data.world]) {
        if (!group || typeof group !== 'object') continue;
        for (const k of ['日期', '当前日期', 'date', '时间', '当前时间', '日期时间', 'time', 'current_time']) {
            const value = Array.isArray(group[k]) ? group[k][0] : group[k];
            if (typeof value === 'string') Object.assign(out, statusClock(value, true));
        }
    }
    return out;
}
export function renderedClock(index) {
    if (index < 0 || !globalThis.document?.querySelector) return {};
    const row = document.querySelector('#chat .mes[mesid="' + index + '"]');
    if (!row) return {};
    const out = {};
    const body = row.querySelector('.mes_text');
    if (body) {
        for (const el of body.querySelectorAll(
            'time,[data-time],[data-date],.time,.date,[class*="status" i],[class*="clock" i]',
        )) {
            if (el.closest('pre,code,script,style,[hidden]')) continue;
            for (const value of [el.textContent, el.getAttribute('datetime'), el.dataset.date, el.dataset.time]) {
                if (value && value.length <= 220) Object.assign(out, statusClock(value, true));
            }
        }
    }
    // Some themes place a separate, formatted calendar above the message.
    if (!out.time) {
        const header = row.querySelector('.timestamp, .mes_time, .mes_date');
        const text = header?.textContent || '';
        if (datePattern.test(text) && text.length <= 90 && !header.closest('[hidden]'))
            return { ...statusClock(text), ...out, header: true };
    }
    return out;
}
export function calendarLabel(iso) {
    const d = iso ? new Date(iso + 'T12:00:00') : new Date();
    return d.getMonth() + 1 + '月' + d.getDate() + '日 星期' + '日一二三四五六'[d.getDay()];
}
