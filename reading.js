import { storyText, stripTags } from './engine.js';

// One entry per floor, even when the host announces the same reply twice.
// Derive from the active chat so deleted alternatives cannot remain in a badge.
export function newStories(rows, after, through) {
    const entries = [];
    for (let i = after + 1; i <= through && i < rows.length; i++) {
        const row = rows[i];
        if (!row || row.is_user || row.is_system) continue;
        const preview = stripTags(storyText(row))
            .replace(/<!--[\s\S]*?-->|<(think|thinking|reasoning|script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, '')
            .replace(/<[^>]*>/g, ' ')
            .replace(/\s+/g, ' ')
            .trim();
        if (preview && !/^[. …]+$/.test(preview)) entries.push({ index: i, preview: preview.slice(0, 100) });
    }
    return entries;
}

// A quiet reply may also call saveReply, which scrolls the host chat and
// refocuses its composer. Guard only the current request and its last render.
export class ReadingPosition {
    constructor(v) {
        this.v = v;
        this.release = this.release.bind(this);
        this.restore = this.restore.bind(this);
    }
    begin() {
        const v = this.v;
        if (v.device.hidden || v.route !== 'chat') return;
        clearTimeout(this.timer);
        if (this.events) return;
        this.events = new AbortController();
        const outerTop = window.scrollY;
        const options = { signal: this.events.signal, capture: true, passive: true };
        const manual = (event) => {
            if (!event.composedPath().includes(v.host)) this.release();
        };
        for (const name of ['wheel', 'pointerdown', 'touchstart', 'keydown'])
            document.addEventListener(name, manual, options);
        document.addEventListener(
            'focus',
            (event) => {
                if (event.target.id !== 'send_textarea') return;
                event.target.blur();
                // Browsers can scroll the whole document before delivering focus.
                if (window.scrollY !== outerTop) window.scrollTo({ top: outerTop, behavior: 'instant' });
            },
            options,
        );
        const chat = v.inline.chat;
        if (!chat || !v.inline.active) return;
        const box = v.host.getBoundingClientRect();
        const rect = chat.getBoundingClientRect();
        if (box.bottom <= rect.top || box.top >= rect.bottom) return;
        this.chat = chat;
        this.top = box.top - rect.top;
        chat.addEventListener('scroll', this.restore, { passive: true, signal: this.events.signal });
    }
    restore() {
        const { chat, v } = this;
        if (!chat || !v.host.isConnected || !v.inline.active || !v.p.current()) return;
        const delta = v.host.getBoundingClientRect().top - chat.getBoundingClientRect().top - this.top;
        if (Math.abs(delta) > 1) chat.scrollTo({ top: chat.scrollTop + delta, behavior: 'instant' });
    }
    // Opening the software keyboard deliberately can require an adjustment.
    moved() {
        if (this.chat)
            this.top = this.v.host.getBoundingClientRect().top - this.chat.getBoundingClientRect().top;
    }
    finish() {
        if (!this.events || this.v.p.pending || this.v.inline.streaming) return;
        this.restore();
        clearTimeout(this.timer);
        this.timer = setTimeout(this.release, 600);
    }
    release() {
        clearTimeout(this.timer);
        this.events?.abort();
        this.events = this.chat = null;
    }
}
