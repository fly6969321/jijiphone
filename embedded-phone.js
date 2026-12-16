import { storyText } from './engine.js';
import { storyBoundary } from './story-placement.js';

// The phone stays in the same shadow tree for its whole lifetime. The only
// part a theme or a streamed rewrite can destroy is an empty space in the text.
export const compactWidth = 335;
export const heights = [380, 430, 480];
export const sizeOf = (prefs) => ([0, 1, 2].includes(prefs.inlineSize) ? prefs.inlineSize : 1);
export function inlineLayout(left, right, prefs) {
    const room = Math.floor(right - left);
    const width = Math.min(compactWidth, room - 12);
    if (width < 180) return null;
    return {
        width,
        height: heights[sizeOf(prefs)],
        scale: Math.min(5 / 6, width / 360),
        x: left + (room - width) / 2,
    };
}

export function floorBody(chat, rows, preferred) {
    let latest = -1,
        body;
    for (const floor of chat.querySelectorAll('.mes[mesid]')) {
        if (floor.closest('.mes_text')) continue;
        const id = floor.getAttribute('mesid');
        if (!/^\d+$/.test(id) || !rows[id] || rows[id].is_system) continue;
        if (preferred != null && +id !== preferred) continue;
        const text = floor.querySelector('.mes_text');
        if (!text || !text.getClientRects().length || +id <= latest) continue;
        body = text;
        latest = +id;
    }
    return body;
}

// Themes can put a large spacer above the avatar or lift it above the
// bubble. Preserve the normal border/padding when the header is already at
// the top. Never anchor to an avatar or a nickname in the story itself.
export function storyHeader(floor) {
    const header = floor?.querySelectorAll?.(
        '.mesAvatarWrapper .avatar, .avatar, .ch_name, .name_text, .name',
    );
    if (!header?.length) return floor;
    const box = floor.getBoundingClientRect();
    const prose = floor.querySelector('.mes_text')?.getBoundingClientRect();
    let first,
        top = Infinity;
    for (const node of header) {
        if (node.closest('.mes_text, .mes_reasoning') || node.closest('.mes') !== floor) continue;
        const rect = node.getBoundingClientRect();
        if (!rect.height || rect.top >= top || (prose && rect.top > prose.top)) continue;
        // A sticky avatar can move with the scroll position. Prefer its
        // stationary sibling or the floor in that case.
        let parent = node;
        while (parent !== floor && !['sticky', 'fixed'].includes(getComputedStyle(parent).position))
            parent = parent.parentElement;
        if (parent !== floor || getComputedStyle(node).visibility === 'hidden') continue;
        first = node;
        top = rect.top;
    }
    return first && (top < box.top || top > box.top + 24) ? first : floor;
}

// A scroll event alone fires too late to prevent a frame at the bottom.
// Give the browser a single snap point inside the floor, even for very long
// replies. Its margins shrink the snap area to one pixel. User input outside
// the phone immediately restores the host's normal scroll behavior.
class ReadingPosition {
    hold(chat, host, target, top) {
        this.release();
        this.chat = chat;
        this.target = target;
        this.top = top;
        this.events = new AbortController();
        const options = { capture: true, passive: true, signal: this.events.signal };
        const release = (e) => {
            if (!e.composedPath().includes(host)) this.release();
        };
        for (const type of ['pointerdown', 'touchstart', 'keydown'])
            document.addEventListener(type, release, options);
        // Chromium can send the first wheel step to the old snap point.
        // Apply just that step on the chat, leaving nested scrollers alone.
        chat.addEventListener(
            'wheel',
            (e) => {
                this.release();
                if (!e.cancelable || e.defaultPrevented || !e.deltaY || e.ctrlKey || e.shiftKey) return;
                for (let node = e.target; node && node !== chat; node = node.parentElement) {
                    if (
                        node.scrollHeight > node.clientHeight &&
                        /auto|scroll/.test(getComputedStyle(node).overflowY)
                    )
                        return;
                }
                e.preventDefault();
                const unit = e.deltaMode === 2 ? chat.clientHeight : e.deltaMode === 1 ? 16 : 1;
                chat.scrollBy({ top: e.deltaY * unit, behavior: 'instant' });
            },
            { ...options, passive: false },
        );
    }

    restore(slot, rect, scale, top, tail) {
        const { chat, target } = this;
        if (!chat) return;
        const anchor =
            target === slot ? slot : storyHeader(chat.querySelector('.mes[mesid="' + target + '"]'));
        const floor = anchor?.closest('.mes');
        if (!floor) return;
        // Recalculate the spare room for short replies as the viewport
        // changes. Removing it at the first touch would move the reader.
        if (target !== slot) {
            const last = slot.closest('.mes');
            const room =
                chat.clientHeight -
                (last.getBoundingClientRect().bottom - anchor.getBoundingClientRect().top + top) / scale;
            if (room > 0) {
                const index = Number(last.getAttribute('mesid'));
                const css = `#chat .mes[mesid="${index}"]:last-child { margin-bottom:${Math.ceil(room)}px!important }`;
                if (tail.textContent !== css) tail.textContent = css;
                if (!tail.isConnected) document.head.appendChild(tail);
            } else tail.remove();
        }
        const box = floor.getBoundingClientRect();
        const margin = (box.top - anchor.getBoundingClientRect().top + top) / scale - chat.clientTop;
        const bottom = 1 - box.height / scale - margin;
        // A theme can clone the entire floor via innerHTML. Keep temporary
        // rules out of the markup so even the clone loses them on release.
        const id = Number(floor.getAttribute('mesid'));
        if (!this.style) this.style = document.head.appendChild(document.createElement('style'));
        const css = `#chat {
            scroll-padding-top:0!important;scroll-snap-type:y mandatory!important;
            scroll-behavior:auto!important;overflow-anchor:none!important
        }
        #chat .mes[mesid="${id}"] {
            scroll-snap-align:start!important;
            scroll-margin-top:${margin}px!important;scroll-margin-bottom:${bottom}px!important
        }`;
        if (this.style.textContent !== css) this.style.textContent = css;
        const delta = anchor.getBoundingClientRect().top - rect.top - top;
        if (Math.abs(delta) > 1) chat.scrollTo({ top: chat.scrollTop + delta / scale, behavior: 'instant' });
    }

    release() {
        this.events?.abort();
        this.style?.remove();
        this.events = this.style = this.target = this.chat = null;
    }
}

export class EmbeddedPhone {
    constructor(v) {
        this.v = v;
        this.position = new ReadingPosition();
        this.tail = document.createElement('style');
        this.slot = document.createElement('div');
        this.slot.setAttribute('data-jjphone-slot', '');
        this.slot.setAttribute('aria-hidden', 'true');
        this.slot.style.cssText =
            'display:block!important;margin:0!important;padding:0!important;border:0!important;visibility:hidden!important;flex:none!important;pointer-events:none!important';
        this.fit = this.fit.bind(this);
    }

    mount() {
        const { v } = this;
        const chat = document.getElementById('chat');
        const body = chat && floorBody(chat, v.p.ctx().chat || []);
        if (!body || !this.layout(body, chat)) return false;
        this.chat = chat;
        this.active = true;
        this.reading = { top: chat.scrollTop, height: chat.scrollHeight };
        this.events = new AbortController();
        const options = { passive: true, signal: this.events.signal };
        chat.addEventListener('scroll', this.fit, options);
        chat.addEventListener('load', this.fit, { ...options, capture: true });
        v.device.addEventListener('pointerdown', () => this.hold(), options);
        this.observer = new MutationObserver((changes) => {
            if (
                !this.slot.isConnected ||
                !this.body.isConnected ||
                !this.body.getClientRects().length ||
                changes.some((c) => this.body.contains(c.target))
            )
                this.schedule();
            else this.fit();
        });
        this.resize = new ResizeObserver(this.fit);
        this.place(body);
        this.reveal();
        return true;
    }

    layout(body, chat) {
        const floor = body.closest('.mes').getBoundingClientRect();
        const box = chat.getBoundingClientRect();
        return inlineLayout(
            Math.max(0, box.left, floor.left),
            Math.min(innerWidth, box.right, floor.right),
            this.v.p.prefs,
        );
    }

    schedule() {
        if (!this.active || this.frame) return;
        this.frame = requestAnimationFrame(() => {
            this.frame = 0;
            const rows = this.v.p.ctx().chat || [];
            const body = floorBody(this.chat, rows, this.index);
            if (body && this.chat.isConnected) {
                this.place(body);
                this.fit();
            } else if (!rows[this.index] || !this.chat.isConnected) {
                this.detach();
                this.v.floating.fit();
                this.v.updateLauncher();
            } else {
                // A redraw may remove the floor, then recreate its text in
                // a different frame. Keep the device until the row returns.
                this.observer.observe(this.chat, { childList: true, subtree: true });
            }
        });
    }

    // Rebind only the spacer, never the actual device or the composer.
    place(body) {
        const { slot, chat, v } = this;
        this.observer.disconnect();
        this.resize.disconnect();
        const floor = body.closest('.mes');
        this.body = body;
        this.index = Number(floor.getAttribute('mesid'));
        for (const copy of floor.querySelectorAll('[data-jjphone-slot]')) if (copy !== slot) copy.remove();
        const row = v.p.ctx().chat[this.index];
        const end = storyBoundary(body, slot, row && storyText(row));
        let before = end?.node ?? body.nextSibling;
        if (end?.offset) {
            const left = end.node;
            before = left.splitText(end.offset);
            this.split = [left, before];
        }
        const parent = end ? before.parentNode : body.parentNode;
        if (before !== slot && (slot.parentNode !== parent || slot.nextSibling !== before))
            parent.insertBefore(slot, before);
        this.observer.observe(floor, {
            childList: true,
            subtree: true,
            characterData: true,
            attributes: true,
            attributeFilter: ['class', 'hidden', 'data-status', 'data-status-bar', 'data-story-body'],
        });
        for (let node = floor.parentElement; node; node = node.parentElement) {
            this.observer.observe(node, { childList: true });
            if (node === chat) break;
        }
        if (chat.parentElement) this.observer.observe(chat.parentElement, { childList: true });
        this.resize.observe(chat);
        for (const node of chat.children) {
            this.resize.observe(node);
            if (node.contains(floor)) break;
        }
    }

    clearSlot() {
        this.slot.remove();
        // A theme can clone the spacer and close the device before the next frame.
        for (const copy of this.chat.querySelectorAll('[data-jjphone-slot]')) copy.remove();
        if (this.split) {
            const [left, right] = this.split;
            if (left.nextSibling === right) {
                left.appendData(right.data);
                right.remove();
            }
            this.split = null;
        }
    }

    reveal() {
        this.fit();
        const rect = this.chat.getBoundingClientRect();
        const slot = this.slot.getBoundingClientRect();
        const bottom = Math.min(rect.bottom, innerHeight);
        if (slot.top < Math.max(rect.top, 0) || slot.bottom > bottom)
            this.chat.scrollTo({
                top: this.chat.scrollTop + (slot.bottom - bottom) / this.scale,
                behavior: 'instant',
            });
        this.reading.shown = this.chat.scrollTop;
        this.hold();
        this.fit();
    }

    hold() {
        if (!this.active || this.position.target === this.slot || !this.slot.isConnected) return;
        const rect = this.chat.getBoundingClientRect();
        const slot = this.slot.getBoundingClientRect();
        if (slot.bottom <= rect.top || slot.top >= rect.bottom) return;
        this.position.hold(this.chat, this.v.host, this.slot, slot.top - rect.top);
        this.position.wasVisible = slot.top >= rect.top - 4 && slot.bottom <= rect.bottom + 4;
        this.fit();
    }

    read(first, last) {
        const { chat, v } = this;
        const rows = v.p.ctx().chat;
        const body = floorBody(chat, rows, last);
        if (!body || (first !== last && !floorBody(chat, rows, first))) return false;
        this.position.release();
        this.reading.shown = null;
        this.clearSlot();
        this.place(body);
        this.tail.remove();
        this.position.hold(chat, v.host, first, 8);
        this.fit();
        return true;
    }

    fit() {
        if (!this.active || !this.slot.isConnected || !this.body.isConnected) return;
        const { v, chat, slot, position } = this;
        const rect = chat.getBoundingClientRect();
        const layout = this.layout(this.body, chat);
        if (!layout || !rect.height) return;
        const { width, scale, x } = layout;
        this.scale = rect.height / chat.offsetHeight || 1;
        const viewport = window.visualViewport;
        const viewTop = Math.max(rect.top, viewport?.offsetTop || 0);
        const viewBottom = Math.min(
            rect.bottom,
            viewport ? viewport.offsetTop + viewport.height : innerHeight,
        );
        const height = Math.min(layout.height, Math.max(260, Math.floor(viewBottom - viewTop) - 20));
        // A keyboard can reduce only the visual viewport on Android. Adjust
        // the available space without changing focus or opening the keyboard.
        const space = (height + 20 + rect.bottom - viewBottom) / this.scale;
        if (Math.abs((parseFloat(slot.style.height) || 0) - space) > 0.01)
            slot.style.setProperty('height', space + 'px', 'important');
        const desired =
            position.target === slot && position.wasVisible
                ? Math.max(viewTop - rect.top, Math.min(position.top, viewBottom - rect.top - height - 20))
                : position.top;
        position.restore(slot, rect, this.scale, desired, this.tail);
        if (v.host.hasAttribute('data-enlarged')) return;
        const top = slot.getBoundingClientRect().top + 10;
        const style = v.host.style;
        const list = style.getPropertyValue('--window-height') !== height + 'px' && v.$('.dialogue');
        const atBottom = list && list.scrollHeight - list.clientHeight - list.scrollTop <= 2;
        const values = {
            left: x,
            top,
            width,
            height,
            scale,
            clipTop: Math.max(0, rect.top),
            clipBottom: Math.max(0, innerHeight - rect.bottom),
        };
        for (const [key, value] of Object.entries(values))
            style.setProperty('--window-' + key, value + (key === 'scale' ? '' : 'px'));
        if (atBottom) list.scrollTop = list.scrollHeight;
        if (!v.p.prefs.position) {
            const y = innerHeight * 0.76 - 44;
            const bottom = Math.min(rect.bottom, top + height);
            if (innerWidth - x - width < 62 && y + 50 > top && y < bottom + 6)
                style.setProperty(
                    '--launcher-top',
                    Math.max(6, bottom + 58 <= innerHeight ? bottom + 6 : top - 50) + 'px',
                );
            else style.removeProperty('--launcher-top');
        }
    }

    detach() {
        if (!this.active) return;
        this.active = false;
        this.position.release();
        this.tail.remove();
        this.events.abort();
        this.observer.disconnect();
        this.resize.disconnect();
        cancelAnimationFrame(this.frame);
        this.frame = 0;
        const { chat, reading, v } = this;
        const restore = reading.shown != null && Math.abs(chat.scrollTop - reading.shown) < 2;
        this.clearSlot();
        if (restore && Math.abs(chat.scrollHeight - reading.height) < 2 && v.p.current())
            chat.scrollTop = reading.top;
        v.host.removeAttribute('data-embedded');
        v.host.style.removeProperty('--launcher-top');
        this.observer = this.resize = this.body = this.chat = this.reading = this.events = null;
    }
}
