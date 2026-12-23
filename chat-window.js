// The complete conversation belongs to the phone. Only these rows belong to
// the current screen. Gaps allow a fling straight to either end of a long chat.
const size = 50;
const estimate = 72;
const clamp = (x, max) => Math.max(0, Math.min(x, max));

export class ChatWindow {
    constructor(rows, render, { position, search } = {}) {
        this.all = this.rows = rows;
        this.render = render;
        this.search = search;
        if (position && !search) {
            const found = rows.findIndex(e => e.id === position.id);
            this.restore = { ...position, index: found < 0 ? clamp(position.index, rows.length - 1) : found };
        }
        this.start = this.restore ? this.around(this.restore.index) : search ? 0 : this.last;
    }
    get last() {
        return Math.max(0, this.rows.length - size);
    }
    around(index) {
        return clamp(index - 20, this.last);
    }
    block(start, end) {
        let html = '';
        for (let i = start; i < end; i++)
            html += '<div data-log-row="' + i + '">' + this.render(this.rows[i], i) + '</div>';
        return html;
    }
    html() {
        if (!this.search && !this.last && !this.restore) return this.rows.map(this.render).join('');
        const end = Math.min(this.start + size, this.rows.length);
        return '<div data-log-before aria-hidden="true" style="height:' + this.start * estimate + 'px"></div>' +
            this.block(this.start, end) +
            '<div data-log-after aria-hidden="true" style="height:' + (this.last - this.start) * estimate + 'px"></div>';
    }
    mount(main, changed) {
        this.main = main;
        this.changed = changed;
        this.before = main.querySelector('[data-log-before]');
        this.after = main.querySelector('[data-log-after]');
        if (this.all.length > size) {
            main.style.overflowAnchor = 'none';
            main.addEventListener('scroll', this.scroll, { passive: true });
        }
        if (this.restore) this.align(this.restore);
        this.restore = null;
    }
    disconnect() {
        this.main?.removeEventListener('scroll', this.scroll);
    }
    // Offsets are in the scroller's own pixels. The phone can be scaled in
    // the story, or enlarged while the same conversation remains open.
    position() {
        const main = this.main;
        if (!this.before || !main?.clientHeight || main.scrollHeight - main.clientHeight - main.scrollTop <= 2) return;
        // A programmatic jump can be followed by a repaint before the first
        // scroll event. No row anchors the new position until the gap is filled.
        if (main.scrollTop < this.start * estimate ||
            main.scrollHeight - main.clientHeight - main.scrollTop < (this.last - this.start) * estimate) return;
        const box = main.getBoundingClientRect();
        const scale = box.height / main.offsetHeight;
        if (!scale) return;
        for (let el = this.before.nextElementSibling; el && el !== this.after; el = el.nextElementSibling) {
            const rect = el.getBoundingClientRect();
            if (rect.bottom <= box.top) continue;
            const index = Number(el.dataset.logRow);
            return { id: this.rows[index].id, index, offset: (rect.top - box.top) / scale };
        }
    }
    align({ index, offset }) {
        const main = this.main;
        const el = main.querySelector('[data-log-row="' + index + '"]');
        if (!el) return;
        const box = main.getBoundingClientRect();
        if (box.height)
            main.scrollTop += (el.getBoundingClientRect().top - box.top) * main.offsetHeight / box.height - offset;
    }
    // Keep overlapping DOM nodes (including media and the long-press target).
    // The editor, its selection, the story bar and queued bubbles stay put.
    move(start) {
        if (start === this.start) return;
        const old = this.start, end = start + size;
        this.start = start;
        const first = () => this.before.nextElementSibling;
        const last = () => this.after.previousElementSibling;
        while (first() !== this.after && Number(first().dataset.logRow) < start) first().remove();
        while (last() !== this.before && Number(last().dataset.logRow) >= end) last().remove();
        if (start < old) this.before.insertAdjacentHTML('afterend', this.block(start, Math.min(old, end)));
        else this.after.insertAdjacentHTML('beforebegin', this.block(Math.max(old + size, start), end));
        this.before.style.height = start * estimate + 'px';
        this.after.style.height = (this.last - start) * estimate + 'px';
        this.changed?.();
    }
    scroll = () => {
        const { main, start, last } = this;
        if (!last || !main.clientHeight) return;
        const top = main.scrollTop;
        const bottom = main.scrollHeight - main.clientHeight - top;
        if (top <= 1 || bottom <= 1) {
            const atTop = top <= 1;
            if (start === (atTop ? 0 : last)) return;
            this.move(atTop ? 0 : last);
            main.scrollTop = atTop ? 0 : main.scrollHeight;
            return;
        }
        // Most scroll events need no DOM measurement. Only load a batch
        // when within a screen of an edge, or after a large scrollbar jump.
        const above = top - start * estimate;
        let below = bottom - (last - start) * estimate;
        // Pending photos / drafts come after the lower gap. Their height
        // must not delay loading the next messages until a blank area appears.
        if (start !== last && this.after.nextElementSibling && !this.search) {
            const box = main.getBoundingClientRect();
            if (box.height)
                below = (this.after.getBoundingClientRect().top - box.bottom) * main.offsetHeight / box.height;
        }
        if ((!start || above > 440) && (start === last || below > 440)) return;
        if (above < 0 || below < 0) {
            const index = above < 0 ? Math.floor(top / estimate) : start + size + Math.floor(-below / estimate);
            this.move(this.around(index));
            main.scrollTop = above < 0 ? top : main.scrollHeight - main.clientHeight - bottom;
            return;
        }
        const anchor = this.position();
        if (!anchor) return;
        const next = this.around(anchor.index);
        if (next !== start) {
            this.move(next);
            this.align(anchor);
        }
    };
    reveal(id) {
        const index = this.rows.findIndex(e => e.id === id);
        if (index < 0 || (index >= this.start && index < this.start + size)) return false;
        this.move(this.around(index));
        return true;
    }
    filter(value) {
        const term = value.trim().toLowerCase();
        this.rows = term ? this.all.filter(e => this.search(e).toLowerCase().includes(term)) : this.all;
        this.start = 0;
        while (this.before.nextElementSibling !== this.after) this.before.nextElementSibling.remove();
        this.before.style.height = '0px';
        this.after.style.height = this.last * estimate + 'px';
        this.before.insertAdjacentHTML('afterend', this.block(0, Math.min(size, this.rows.length)));
        this.main.scrollTop = 0;
        this.main.querySelector('#notfound').hidden = !!this.rows.length;
    }
}
