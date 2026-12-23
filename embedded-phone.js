import { keyOf, storyText } from './engine.js';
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

// Decide the reply first, then inspect only that reply for phone events.
// If its DOM is still loading, wait instead of borrowing an older paragraph.
export function latestReplyBody(chat, rows) {
    const index = rows.findLastIndex(row => row && !row.is_user && !row.is_system);
    return floorBody(chat, rows, index < 0 ? undefined : index);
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

// SillyTavern's addOneMessage queues chat.scrollTop = chat.scrollHeight
// on the next frame. A touch gesture must release snap, but the queued
// bottom write can then override that gesture. Ignore only this out-of-range
// write during a reply or while a story is waiting. Native touch/keyboard
// scrolling, normal offsets and our explicit scrollTo stay untouched.
function guardReplyScroll(chat, view, signal) {
    const native = Object.getOwnPropertyDescriptor(Element.prototype, 'scrollTop');
    if (!native?.get || !native.set || Object.hasOwn(chat, 'scrollTop') || !Object.isExtensible(chat)) return;
    const set = function (value) {
        const { p, scene } = view;
        if (
            typeof value === 'number' &&
            value > 0 &&
            value >= this.scrollHeight &&
            p.current() &&
            (p.pending || p.generating || p.writing || scene ||
                p.ctx().chat?.length > (view.story?.scene.ix ?? view.inline.index) + 1)
        )
            return;
        native.set.call(this, value);
    };
    // Only shadow this chat element while embedded. Never change the
    // prototype, the user's auto-scroll setting, or another extension's hook.
    Object.defineProperty(chat, 'scrollTop', { configurable: true, get: native.get, set });
    signal.addEventListener(
        'abort',
        () => {
            if (Object.getOwnPropertyDescriptor(chat, 'scrollTop')?.set === set) delete chat.scrollTop;
        },
        { once: true },
    );
}

// A scroll event alone fires too late to prevent a frame at the bottom.
// Give the browser a single snap point inside the floor, even for very long
// replies. Its margins shrink the snap area to one pixel. Release it on
// manual chat scrolling, not on unrelated taps or keyboard input.
class ReadingPosition {
    hold(chat, host, target, top) {
        this.release();
        this.chat = chat;
        this.target = target;
        this.top = top;
        this.events = new AbortController();
        const options = { capture: true, passive: true, signal: this.events.signal };
        // In a paragraph phone the controls are inside #chat. Only gestures
        // outside that phone mean the reader wants to move the transcript.
        const release = (e) => {
            if (!e.composedPath().includes(host)) this.release();
        };
        for (const type of ['pointerdown', 'touchstart']) chat.addEventListener(type, release, options);
        document.addEventListener(
            'keydown',
            (e) => {
                if (
                    e.composedPath().includes(host) ||
                    e.target.closest?.('input,textarea,select,[contenteditable]')
                )
                    return;
                if (['PageUp', 'PageDown', 'Home', 'End', 'ArrowUp', 'ArrowDown', ' '].includes(e.key))
                    this.release();
            },
            options,
        );
        // Chromium can send the first wheel step to the old snap point.
        // Apply just that step on the chat, leaving nested scrollers alone.
        chat.addEventListener(
            'wheel',
            (e) => {
                if (e.composedPath().includes(host)) return;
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

// A conversation rendered at a comment already has its own DOM slot. Share
// the embedded phone's scroll protection without opening a second phone or
// moving the comment. Only the conversation in use has a live observer.
export class StoryPosition extends ReadingPosition {
    pin(view, { first, last, top } = {}) {
        const host = view.host, chat = host.closest('#chat');
        if (!chat || host.inert) return false;
        const reading = first != null;
        const slot = reading ? chat.querySelector('.mes[mesid="' + last + '"]') : host;
        if (!slot) return false;
        if (!reading && this.target === host) return true;
        const screen = chat.getBoundingClientRect(), box = host.getBoundingClientRect();
        if (!reading && top == null &&
            (box.bottom <= Math.max(0, screen.top) || box.top >= Math.min(innerHeight, screen.bottom)))
            return false;
        if (view.ui.inline.active) view.ui.inline.position.release();
        this.hold(chat, host, reading ? first : host, reading ? 8 : top ?? box.top - screen.top);
        const { signal } = this.events;
        guardReplyScroll(chat, view, signal);
        const tail = reading ? document.createElement('style') : null;
        const fit = () => {
            if (signal.aborted || !slot.isConnected) return;
            const rect = chat.getBoundingClientRect();
            const scale = Math.abs(rect.height - chat.offsetHeight) <= 0.5 ? 1 : rect.height / chat.offsetHeight || 1;
            this.restore(slot, rect, scale, this.top, tail);
        };
        const resize = new ResizeObserver(fit);
        resize.observe(chat);
        for (const node of chat.children) {
            resize.observe(node);
            if (node.contains(slot)) break;
        }
        signal.addEventListener('abort', () => {
            resize.disconnect();
            tail?.remove();
        }, { once: true });
        fit();
        return true;
    }
}

export class EmbeddedPhone {
    constructor(v) {
        this.v = v;
        this.position = new ReadingPosition();
        this.tail = document.createElement('style');
        this.slot = this.spacer = document.createElement('div');
        this.slot.setAttribute('data-jjphone-slot', '');
        this.slot.setAttribute('aria-hidden', 'true');
        this.slot.style.cssText =
            'display:block!important;margin:0!important;padding:0!important;border:0!important;visibility:hidden!important;flex:none!important;pointer-events:none!important';
        this.fit = this.fit.bind(this);
    }

    mount() {
        const { v } = this;
        const chat = document.getElementById('chat');
        const body = chat && latestReplyBody(chat, v.p.ctx().chat || []);
        if (!body || !this.layout(body, chat)) {
            // Keep the saved mode even when the chat is temporarily empty.
            this.waiting ??= new MutationObserver(() => this.schedule());
            this.waiting.disconnect();
            this.waiting.observe(chat || document.body, { childList: true, subtree: true });
            if (chat?.parentElement) this.waiting.observe(chat.parentElement, { childList: true });
            return false;
        }
        this.waiting?.disconnect();
        this.waiting = null;
        this.chat = chat;
        this.launcherSize = parseFloat(getComputedStyle(v.launcher).width);
        const layer = parseInt(getComputedStyle(chat.closest('#sheld') || chat).zIndex, 10);
        v.host.style.setProperty('--story-layer', String(Number.isFinite(layer) ? layer + 1 : 31));
        this.active = true;
        this.reading = { top: chat.scrollTop, height: chat.scrollHeight };
        this.events = new AbortController();
        const options = { passive: true, signal: this.events.signal };
        guardReplyScroll(chat, v, options.signal);
        chat.addEventListener('scroll', () => this.scrolled(), options);
        chat.addEventListener('load', this.fit, { ...options, capture: true });
        v.device.addEventListener('pointerdown', () => this.hold(), options);
        this.observer = new MutationObserver((changes) => {
            if (
                !this.slot.isConnected ||
                !this.body.isConnected ||
                !this.body.getClientRects().length ||
                // With no in-text boundary the slot sits immediately after
                // .mes_text. A late sibling can displace it without ever
                // changing the contents or size of .mes_text.
                (!this.body.contains(this.slot) && this.body.nextSibling !== this.slot) ||
                changes.some((c) => c.target !== this.slot && this.body.contains(c.target))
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

    sync() {
        // The final source can arrive after the DOM, even without another
        // visible change. Only revisit the floor holding the phone.
        if (this.waiting) return this.schedule();
        if (!this.active) return;
        const row = this.v.p.ctx().chat?.[this.index];
        if (!this.slot.isConnected || !row || row.is_system || storyText(row) !== this.source) this.schedule();
    }

    remount() {
        const previous = this.active;
        if (previous) this.detach();
        if (this.mount() || previous) {
            this.v.floating.fit();
            this.v.updateLauncher();
        }
    }

    schedule() {
        if ((!this.active && !this.waiting) || this.frame) return;
        this.frame = requestAnimationFrame(() => {
            this.frame = 0;
            const rows = this.v.p.ctx().chat || [];
            if (this.waiting || !this.chat.isConnected) return this.remount();
            const deleted = !rows[this.index] || rows[this.index].is_system;
            const body = deleted ? latestReplyBody(this.chat, rows) : floorBody(this.chat, rows, this.index);
            if (deleted) {
                // Never follow a newly appended reply. Only choose a different
                // floor after the current one is gone from the conversation.
                this.reading.shown = null;
                if (!body || !this.layout(body, this.chat)) return this.remount();
                this.position.release();
                this.tail.remove();
                this.clearSlot();
                this.place(body);
                if (this.visible) this.reveal();
                else this.fit();
            } else if (body) {
                this.place(body);
                this.fit();
            } else {
                // A redraw may remove the floor, then recreate its text in
                // a different frame. Keep the device until the row returns.
                this.observer.observe(this.chat, { childList: true, subtree: true });
            }
        });
    }

    // Reuse a live paragraph card as the spacer. Keep its own navigation,
    // scroll and fold state intact, including across a theme re-render.
    useSlot(node) {
        const previous = this.slot;
        if (node === previous) return;
        if (previous === this.spacer) this.removeSpacer();
        else {
            previous.removeAttribute('data-phone-active');
            previous.style.removeProperty('--active-height');
            previous.inert = false;
        }
        this.slot = node;
        if (this.position.target === previous) this.position.target = node;
        if (node !== this.spacer) {
            node.setAttribute('data-phone-active', '');
            node.inert = true;
        }
    }

    // Rebind only the spacer, never the actual device or the composer.
    place(body) {
        const { chat, v } = this;
        this.observer.disconnect();
        this.resize.disconnect();
        const floor = body.closest('.mes');
        this.body = body;
        this.index = Number(floor.getAttribute('mesid'));
        const row = v.p.ctx().chat[this.index];
        this.source = row && storyText(row);
        // A swipe can change the source before the old DOM is replaced.
        const branch = keyOf(row);
        const point = v.storyAnchor?.(body, branch);
        this.useSlot(point?.card || this.spacer);
        const slot = this.slot;
        for (const copy of floor.querySelectorAll('[data-jjphone-slot]')) if (copy !== slot) copy.remove();
        if (slot === this.spacer && point) {
            // A dismissed screen has no DOM footprint. Use the source
            // position only while the full phone is open.
            if (point.after.nextSibling !== slot) point.after.after(slot);
        } else if (slot === this.spacer) {
            const end = storyBoundary(body, slot, this.source);
            let before = end?.node ?? body.nextSibling;
            if (end?.offset) {
                const left = end.node;
                before = left.splitText(end.offset);
                this.split = [left, before];
            }
            const parent = end ? before.parentNode : body.parentNode;
            if (before !== slot && (slot.parentNode !== parent || slot.nextSibling !== before))
                parent.insertBefore(slot, before);
        }
        this.observer.observe(floor, {
            childList: true,
            subtree: true,
            characterData: true,
            attributes: true,
            attributeFilter: [
                'id', 'class', 'role', 'hidden', 'aria-hidden', 'style',
                'data-status', 'data-status-bar', 'data-statusbar', 'data-story-body', 'data-jiji-screen',
            ],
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
        this.useSlot(this.spacer);
        this.removeSpacer();
    }

    removeSpacer() {
        this.spacer.remove();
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
        const anchored = slot !== this.spacer;
        const box = anchored && slot.getBoundingClientRect();
        // Paragraph cards already have their own margins. Reserving the
        // tail spacer's extra 6px per side makes the phone jump on open.
        const width = anchored ? box.width : layout.width;
        const x = anchored ? box.left : layout.x;
        const scale = anchored ? Math.min(5 / 6, width / 360) : layout.scale;
        // offsetHeight is rounded. Do not turn a fractional pixel of rounding
        // into a scale error over thousands of pixels of scroll range.
        this.scale =
            Math.abs(rect.height - chat.offsetHeight) <= 0.5 ? 1 : rect.height / chat.offsetHeight || 1;
        const viewport = window.visualViewport;
        const viewTop = Math.max(rect.top, viewport?.offsetTop || 0);
        const viewBottom = Math.min(
            rect.bottom,
            viewport ? viewport.offsetTop + viewport.height : innerHeight,
        );
        const height = Math.min(layout.height, Math.max(260, Math.floor(viewBottom - viewTop) - 20));
        // A keyboard can reduce only the visual viewport on Android. Adjust
        // the available space without changing focus or opening the keyboard.
        // In page-scrolling themes the transcript grows with the spacer.
        // Including that growth in the next measurement would resize forever.
        const clipped = getComputedStyle(chat).overflowY === 'visible' ? 0 : rect.bottom - viewBottom;
        const space = (height + (anchored ? 0 : 20) + clipped) / this.scale;
        const property = anchored ? '--active-height' : 'height';
        if (Math.abs((parseFloat(slot.style.getPropertyValue(property)) || 0) - space) > 0.01)
            slot.style.setProperty(property, space + 'px', 'important');
        const desired =
            position.target === slot && position.wasVisible
                ? Math.max(viewTop - rect.top, Math.min(position.top, viewBottom - rect.top - height - 20))
                : position.top;
        position.restore(slot, rect, this.scale, desired, this.tail);
        if (v.host.hasAttribute('data-enlarged')) return;
        const top = slot.getBoundingClientRect().top + (anchored ? 0 : 10);
        const style = v.host.style;
        const list = style.getPropertyValue('--window-height') !== height + 'px' && v.$('.dialogue');
        const atBottom = list && list.scrollHeight - list.clientHeight - list.scrollTop <= 2;
        const values = {
            left: x,
            top: this.trackScroll(top, height, rect.top),
            width,
            height,
            scale,
            clipTop: Math.max(0, rect.top),
            clipBottom: Math.max(0, innerHeight - rect.bottom),
        };
        for (const [key, value] of Object.entries(values))
            style.setProperty('--window-' + key, value + (key === 'scale' ? '' : 'px'));
        if (atBottom) list.scrollTop = list.scrollHeight;
        this.bounds = { top: rect.top, bottom: rect.bottom, height, right: x + width };
        this.placeLauncher(top);
    }

    // Scroll events can arrive a frame later than a touch scroll on Android.
    // Let the same compositor timeline drive the chat and the phone. Use a
    // pixel range so a new reply below the phone cannot change its position.
    trackScroll(top, height, chatTop) {
        const { chat, v, scale } = this;
        if (this.nativeScroll === undefined)
            this.nativeScroll =
                typeof ScrollTimeline === 'function' &&
                'rangeEnd' in Animation.prototype &&
                CSS.supports('animation-range-end', '1px') &&
                CSS.supports('translate', '0 1px') &&
                getComputedStyle(chat).flexDirection !== 'column-reverse';
        if (!this.nativeScroll) return top;
        const offset = chat.scrollTop * scale;
        const origin = top + offset;
        const required = Math.ceil((origin - chatTop + height + 20) / scale);
        if (
            !this.motion ||
            required > this.end ||
            scale !== this.motionScale ||
            (this.motion.currentTime == null && this.base !== offset)
        ) {
            this.stopScroll();
            // Start at the actual position even before the first animation sample.
            this.base = offset;
            const end = Math.max(required, chat.scrollHeight) + chat.clientHeight;
            try {
                this.motion = v.surface.animate(
                    { translate: ['0px ' + offset + 'px', '0px ' + (offset - end * scale) + 'px'] },
                    {
                        timeline: new ScrollTimeline({ source: chat, axis: 'y' }),
                        rangeStart: '0px',
                        rangeEnd: end + 'px',
                        fill: 'both',
                    },
                );
            } catch {
                // Some WebViews expose the CSS syntax without supporting
                // scroll-driven Web Animations. Use the scroll handler there.
                this.nativeScroll = false;
                return top;
            }
            this.motionScale = scale;
            this.end = end;
        }
        return origin - this.base;
    }

    stopScroll() {
        this.motion?.cancel();
        this.motion = this.end = null;
    }

    scrolled() {
        if (!this.active || !this.slot.isConnected || this.v.floating.enlarged) return;
        if (this.position.chat || !this.bounds) return this.fit();
        const top = this.slot.getBoundingClientRect().top + (this.slot === this.spacer ? 10 : 0);
        if (!this.motion) this.v.host.style.setProperty('--window-top', top + 'px');
        this.placeLauncher(top);
    }

    placeLauncher(top) {
        const { v, bounds } = this;
        this.visible = top < bounds.bottom && top + bounds.height > bounds.top;
        if (v.p.prefs.position) return;
        const style = v.launcher.style;
        const size = this.launcherSize;
        const y = innerHeight * 0.76 - size;
        const bottom = Math.min(bounds.bottom, top + bounds.height);
        if (innerWidth - bounds.right < size + 18 && y + size + 6 > top && y < bottom + 6)
            style.setProperty(
                '--launcher-top',
                Math.max(6, bottom + size + 14 <= innerHeight ? bottom + 6 : top - size - 6) + 'px',
            );
        else style.removeProperty('--launcher-top');
    }

    detach() {
        this.waiting?.disconnect();
        this.waiting = null;
        cancelAnimationFrame(this.frame);
        this.frame = 0;
        if (!this.active) return;
        this.active = false;
        this.stopScroll();
        this.nativeScroll = undefined;
        this.bounds = null;
        this.source = null;
        this.position.release();
        this.tail.remove();
        this.events.abort();
        this.observer.disconnect();
        this.resize.disconnect();
        const { chat, reading, v } = this;
        const restore = reading.shown != null && Math.abs(chat.scrollTop - reading.shown) < 2;
        this.clearSlot();
        if (restore && Math.abs(chat.scrollHeight - reading.height) < 2 && v.p.current())
            chat.scrollTop = reading.top;
        v.host.removeAttribute('data-embedded');
        v.host.style.removeProperty('--story-layer');
        v.launcher.style.removeProperty('--launcher-top');
        this.observer = this.resize = this.body = this.chat = this.reading = this.events = null;
    }
}
