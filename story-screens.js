// Compatibility with the three read-only screen blocks from 小手机十三件套.
// Read fields as data only. Never run the original template or its scripts.
const block = /<(forum|douban|mail)>((?:(?!<\/?(?:forum|douban|mail)>)[\s\S])*)<\/\1>/gi;
const field = /\[(Board|Group|Title|OP|Text|Pic|Data|Floor|Reply|Subject|From|To|Time|File)\s*[|｜]/gi;

function parseBlock(type, raw) {
    const fields = [...raw.matchAll(field)];
    const data = { type, comments: [], files: [] };
    for (const [i, m] of fields.entries()) {
        // Only a recognized field starts a new value. Preserve line breaks
        // and bracketed text inside the body of a post or an email.
        const part = raw.slice(m.index + m[0].length, fields[i + 1]?.index).trim();
        if (!part.endsWith(']')) return;
        const value = part.slice(0, -1).trim();
        const key = m[1].toLowerCase();
        if (key === 'text') data.text = data.text ? data.text + '\n' + value : value;
        if (type === 'mail') {
            if (key === 'subject') data.title = value;
            if (key === 'from') data.from = value;
            if (key === 'to') data.to = value;
            if (key === 'time') data.displayTime = value;
            if (key === 'file') data.files.push(value);
            continue;
        }
        if (key === 'title') data.title = value;
        if (key === 'board' || key === 'group') data.board = value;
        if (key === 'pic') data.caption = value;
        const parts = value.split(/[|｜]/).map((s) => s.trim());
        if (key === 'op') [data.from, data.displayTime] = parts;
        if (key === 'data') [data.views, data.replies] = parts;
        if (key === 'floor' && type === 'forum') {
            const from = parts.shift() || '匿名用户';
            const body = parts.join('|');
            const reply = body.match(/^回复\s*(\d+)\s*楼\s*[:：]?\s*(.+)$/s);
            data.comments.push({ from, text: reply?.[2] || body, replyTo: reply?.[1] });
        }
        if (key === 'reply' && type === 'douban') {
            const [from, text, quote] = parts;
            data.comments.push({ from, text, quote });
        }
    }
    if (data.from && (data.title || data.text)) return data;
}

export function stripScreenBlocks(text, collect) {
    if (!/<(?:forum|douban|mail)>/i.test(text)) return text;
    return text.replace(block, (match, name, raw) => {
        if (raw.length > 24000 || /<!--|<\/?(?:script|iframe|style)\b/i.test(raw)) return match;
        const data = parseBlock(name.toLowerCase(), raw);
        if (!data) return match;
        collect?.(data, match, raw);
        return '';
    });
}

// Older cards can still emit raw blocks. Only conceal a complete match in
// the rendered floor. Leave the saved transcript, regular prose and other
// extensions' rendered widgets untouched. Disabling the phone reveals it.
export function markRenderedScreens(p, index) {
    const root = document.getElementById('chat');
    if (!root) return;
    root.toggleAttribute('data-jiji-screens', p.enabled);
    if (!p.enabled) return;
    const chat = p.ctx().chat;
    const one = Number.isInteger(index);
    if (one && !/<(?:forum|douban|mail)>/i.test(chat[index]?.mes)) return;
    const selector = one ? '.mes[mesid="' + index + '"]' : '.mes[mesid]';
    const compact = (s) => s.replace(/\s+/g, '');
    for (const floor of root.querySelectorAll(selector)) {
        const row = chat[Number(floor.getAttribute('mesid'))];
        if (!row || row.is_user || row.is_system) continue;
        stripScreenBlocks(String(row.mes || ''), (_, match, body) => {
            const el = floor.querySelector('.mes_text');
            if (!el) return;
            const values = [compact(body), compact(match)];
            for (const part of el.querySelectorAll('forum, douban, mail, p')) {
                if (!part.querySelector('iframe, button, img') && values.includes(compact(part.textContent)))
                    part.setAttribute('data-jiji-screen', '');
            }
            // Hosts escaping the tags can put a screen and normal prose into a single text node.
            const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
            while (walker.nextNode()) {
                const node = walker.currentNode;
                if (node.parentElement.closest('[data-jiji-screen], code, pre, textarea')) continue;
                const start = node.data.indexOf(match);
                if (start < 0) continue;
                const range = document.createRange();
                range.setStart(node, start);
                range.setEnd(node, start + match.length);
                const span = document.createElement('span');
                span.setAttribute('data-jiji-screen', '');
                range.surroundContents(span);
                break;
            }
        });
    }
}
