// Read a story clock only from a status field, a standalone header, or a dated line.
// Exclude ordinary dialogue, model notes, media tags and the host's send_date.
const datePattern = /(?:^|[^\d])(\d{4})\s*[年./-]\s*(\d{1,2})\s*[月./-]\s*(\d{1,2})(?:日|号)?(?!\d)/;
const statusLabel =
    /(?:^|[^\p{L}\d])(?:(?:当前|剧情|故事|场景|世界|本地|北京|游戏|系统)?(?:日期时间|时间|日期|时刻|时辰)|现在是|状态栏|time\b|status\b)|[🕐-🕧🕰⌚⏰📆📅⏱]/iu;
const shortDate = /(?:^|[^\d])(\d{1,2})\s*月\s*(\d{1,2})\s*[日号]/;
const weekday = /(?:星期|礼拜|周)\s*[:：]?\s*([一二三四五六日天])/;
const days = [0, 31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
const clockPattern =
    /(?:^|[^\d])(?:(凌晨|清晨|上午|早上|中午|下午|傍晚|晚上|晚间|夜里|深夜|am|pm)\s*)?(\d{1,2})\s*(?::\s*(\d{1,2})(?!\d)|[时点](?!点|也|都|儿|间|候|刻)\s*(?:(半)|(\d{1,2})分?)?)\s*(am|pm)?/i;
export function chineseNumber(value) {
    const digit = (x) => '〇一二三四五六七八九'.indexOf(x.replace('零', '〇').replace('两', '二'));
    const parts = value.split('十');
    if (parts.length === 1) return parts[0].length === 1 ? digit(value) : value;
    return (parts[0] ? digit(parts[0]) : 1) * 10 + (parts[1] ? digit(parts[1]) : 0);
}
const pad = (n) => String(n).padStart(2, '0');
function readLine(line, field, marked) {
    const date = line.match(datePattern);
    const output = {};
    if (date) {
        const [year, month, day] = date.slice(1).map(Number);
        const d = new Date(year, month - 1, day, 12);
        if (d.getFullYear() === year && d.getMonth() + 1 === month && d.getDate() === day)
            output.date = year + '-' + pad(month) + '-' + pad(day);
    }
    const week = line.match(weekday);
    const compact = /日期|date\b/i.test(line) || (field && /^\d\d?[/-]\d\d?$/.test(line));
    const partial =
        !date &&
        (line.match(shortDate) || (compact && line.match(/(?:^|[^\d])(\d{1,2})[./-](\d{1,2})(?![\d./-])/)));
    const standalone = /^[^\p{L}\d]*\d{1,2}月\s*\d{1,2}[日号](?:\s|[|│·,，]|$)/u.test(line);
    if (partial && (field || marked || week || standalone)) {
        const month = +partial[1],
            day = +partial[2];
        if (day > 0 && day <= days[month]) output.date = month + '月' + day + '日';
    }
    if (week && (output.date || field || /^[【[(\s]*(?:星期|礼拜|周)/u.test(line))) {
        const tail = line.slice(week.index + week[0].length);
        if (output.date || field || !/^[\p{L}]/u.test(tail)) output.weekday = week[1].replace('天', '日');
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
    if (
        !field &&
        !date &&
        !marked &&
        !output.date &&
        !/[|│]/.test(line.slice(0, t.index + 1)) &&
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
        .replace(/<(time|时间|当前时间|时刻|日期|星期)(?:\s[^>]*)?>/gi, '\n$1 ')
        .replace(/<[^>\n]{1,512}>/g, ' ')
        .replace(/&nbsp;|&#160;|\*\*/g, ' ')
        .replace(/(?:^|\n)[ \t]*(日期|星期|时间)[ \t:：]*\r?\n[ \t]*(?=\S)/g, '\n$1 ')
        .replace(/星期[ \t:：]+(?=星期|周|礼拜)/g, '')
        .replace(/(时间\s*(?:深夜|凌晨|早上|上午|中午|下午|晚上))\s*\n\s*(?=\d)/g, '$1 ')
        .normalize('NFKC')
        .replace(/([〇零一二三四五六七八九十两]{1,3})(?=点|时(?!间))/g, (_, n) => chineseNumber(n))
        .replace(
            /(\d[点时])([〇零一二三四五六七八九十两]{1,3})分/g,
            (_, prefix, n) => prefix + chineseNumber(n.replace(/^[〇零]/, '')) + '分',
        );
    const status = {},
        ranks = {};
    for (const line of text.split(/\r?\n/)) {
        const s = line.trim();
        if (!s || s.length > 320 || (!/\d/.test(s) && !weekday.test(s))) continue;
        if (!field && /[“「『"]/.test(s) && !/(?:时间|日期|星期|time|date)\s*["']?\s*[:=]/i.test(s)) continue;
        // A bare time later in the narrative is often a message or an appointment.
        // A labelled clock wins even when it is the first line of the floor.
        const marked = statusLabel.test(s) || /^(?:星期|周)\s*[:：]?\s*[一二三四五六日天]$/.test(s);
        const current = readLine(s, field, marked);
        const rank = marked ? 3 : current.date || current.weekday ? 2 : 1;
        for (const key of Object.keys(current)) {
            if (rank < (ranks[key] || 0) || (rank === 1 && ranks[key] === 1)) continue;
            status[key] = current[key];
            ranks[key] = rank;
        }
    }
    return status;
}
// Keep a yearless story date as written. Only a full ISO date can provide
// a weekday by calculation. Never borrow the device's year or weekday.
export function storyDate(clock) {
    if (!clock.date) return '';
    return clock.date.includes('月') && clock.weekday ? clock.date + ' 星期' + clock.weekday : clock.date;
}

export function mergeClocks(...sources) {
    const result = {};
    for (const source of sources) {
        if (!source) continue;
        if (source.date && source.date !== result.date) delete result.weekday;
        Object.assign(result, source);
    }
    return result;
}

export function variableClock(m) {
    const vars = Array.isArray(m?.variables) ? m.variables[m.swipe_id ?? 0] : m?.variables;
    const data = vars?.stat_data ?? m?.extra?.stat_data ?? m?.extra?.variables?.stat_data ?? vars;
    if (!data || typeof data !== 'object') return {};
    const groups = [data, data.世界, data.环境, data.场景, data.当前场景, data.状态栏, data.world];
    let out = {};
    for (const group of groups) {
        for (const fields of [group, group?.时间, group?.时间信息]) {
            if (!fields || typeof fields !== 'object' || Array.isArray(fields)) continue;
            const values = [];
            for (const key of [
                'date',
                '日期',
                '当前日期',
                '星期',
                '周几',
                'weekday',
                'time',
                'current_time',
                '时间',
                '日期时间',
                '当前日期时间',
                '当前时间',
            ]) {
                const value = Array.isArray(fields[key]) ? fields[key][0] : fields[key];
                if (typeof value !== 'string') continue;
                const prefix = /^(星期|周几|weekday)$/.test(key) ? '星期 ' : /日期|date/.test(key) ? '日期 ' : '';
                values.push(prefix + value);
            }
            if (values.length) out = mergeClocks(out, statusClock(values.join('\n'), true));
        }
    }
    return out;
}

// Restrict live reads to the character's message body. The host's .timestamp
// alongside the avatar is the real send date, even when a theme styles it as a clock.
function clockBody(index) {
    if (index < 0 || !globalThis.document?.querySelector) return;
    return document.querySelector('#chat .mes[mesid="' + index + '"]')?.querySelector('.mes_text');
}
const ignored = 'pre,code,script,style,[hidden],[aria-hidden="true"],.timestamp,.mes_time,.mes_date';
const fields =
    'time,[data-time],[data-date],[data-weekday],.time,.date,.week,.weekday,[class*="clock" i],[class*="status" i],[class*="-time" i],[class*="_time" i]';
function markedClock(root) {
    let out = {};
    // Some cards use a four-column grid of plain divs without field classes.
    // Read its labelled cells even when the labels and values are separate lines.
    const text = root.innerText || '';
    if (/日期/.test(text) && /星期|周[一二三四五六日天]/.test(text)) {
        const grid = statusClock(text);
        if (grid.date) Object.assign(out, grid);
    }
    for (const el of root.querySelectorAll(fields)) {
        if (el.closest(ignored)) continue;
        const style = el.ownerDocument?.defaultView?.getComputedStyle(el);
        if (style && (style.display === 'none' || style.visibility === 'hidden' || !el.getClientRects().length))
            continue;
        // Read visible text last in case a re-render has left an old attribute.
        const week = el.dataset.weekday;
        const attributes = [
            el.getAttribute('datetime'),
            el.dataset.date,
            week && '星期 ' + week,
            el.dataset.time,
        ].filter(Boolean);
        const label = el.innerText || el.textContent;
        if (attributes.length) out = mergeClocks(out, statusClock(attributes.join('\n'), true));
        if (label && label.length <= 1000) out = mergeClocks(out, statusClock(label, true));
    }
    return out;
}
export function renderedClock(index) {
    const body = clockBody(index);
    if (!body) return {};
    let out = markedClock(body);
    for (const root of clockFrames(body)) {
        const clock = markedClock(root);
        const label = root.innerText || '';
        if (!clock.time && label.length <= 5000 && statusLabel.test(label))
            Object.assign(clock, statusClock(label));
        out = mergeClocks(out, clock);
    }
    return out;
}

function clockFrames(body) {
    const roots = [];
    for (const frame of body.querySelectorAll('iframe')) {
        if (frame.contentDocument?.body && !frame.closest(ignored) && frame.getClientRects().length)
            roots.push(frame.contentDocument.body);
    }
    return roots;
}

// Some status cards are mounted after CHARACTER_MESSAGE_RENDERED. Only watch
// the current floor while the phone is open. Do not redraw the page or the draft.
export function watchClock(refresh) {
    let body, pending;
    function schedule() {
        if (!pending)
            pending = requestAnimationFrame(() => {
                pending = null;
                refresh();
            });
    }
    const observer = new MutationObserver(schedule);
    return (index) => {
        const next = clockBody(index);
        observer.disconnect();
        if (body !== next) {
            body?.removeEventListener('load', schedule, true);
            body = next;
            body?.addEventListener('load', schedule, true);
        }
        if (!body) return;
        const options = {
            childList: true,
            subtree: true,
            characterData: true,
            attributeFilter: ['data-date', 'data-time', 'data-weekday', 'datetime', 'hidden'],
        };
        for (const node of [body, ...clockFrames(body)]) observer.observe(node, options);
    };
}
export function calendarLabel(iso) {
    if (/^\d{1,2}月\d{1,2}日(?: 星期[日一二三四五六])?$/.test(iso)) return iso;
    const d = iso ? new Date(iso + 'T12:00:00') : new Date();
    return d.getMonth() + 1 + '月' + d.getDate() + '日 星期' + '日一二三四五六'[d.getDay()];
}
