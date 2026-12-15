import { newStories, ReadingPosition } from './reading.js';
import { storyText } from './engine.js';
import { storyBoundary } from './story-placement.js';

// Only the live view moves. Phone content stays in its own shadow tree.
const heights = [380, 430, 480];
const maxWidth = 345;
const sizeOf = (prefs) => ([0, 1, 2].includes(prefs.inlineSize) ? prefs.inlineSize : 1);
export const layoutLabel = (prefs) =>
    prefs.inlinePhone ? '正文嵌入 · 高 ' + heights[sizeOf(prefs)] : '悬浮窗口';

// Use the space below the avatar as well as the text column, but respect
// themes that clip the message block. Never change the floor's own styles.
export function inlineLayout(left, right, prefs) {
    const room = Math.floor(right - left);
    const width = Math.min(maxWidth, room - 12);
    if (width < 180) return null;
    const scale = Math.min(5 / 6, width / 360);
    return { width, height: heights[sizeOf(prefs)], scale, x: left + (room - width) / 2 };
}

function floorLayout(host, prefs) {
    const floor = host.closest('.mes');
    if (!floor) return null;
    const rect = floor.getBoundingClientRect();
    let left = Math.max(0, rect.left);
    let right = Math.min(innerWidth, rect.right);
    for (let node = host.parentElement; node; node = node.parentElement) {
        if (node.id === 'chat' || getComputedStyle(node).overflowX !== 'visible') {
            const x = node.getBoundingClientRect().left + node.clientLeft;
            left = Math.max(left, x);
            right = Math.min(right, x + node.clientWidth);
        }
        if (node.id === 'chat') break;
    }
    return inlineLayout(left, right, prefs);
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

export class InlinePhone {
    constructor(view, container) {
        this.v = view;
        this.container = container;
        this.position = new ReadingPosition(view);
        this.placeLauncher = this.placeLauncher.bind(this);
        const { root } = view;
        // Keep the host's message actions (including swipe and double-click
        // edit) out of the phone. Native scroll inside the phone still works.
        for (const type of [
            'click',
            'dblclick',
            'contextmenu',
            'pointerdown',
            'pointerup',
            'mousedown',
            'mouseup',
            'touchstart',
            'touchmove',
            'touchend',
            'wheel',
            'paste',
            'input',
        ]) {
            root.addEventListener(
                type,
                (event) => {
                    if (this.active) event.stopPropagation();
                },
                { passive: true },
            );
        }
        root.addEventListener('focusin', () => this.revealInput());
        root.addEventListener('focusout', () => this.revealInput());
        this.zoomButton = root.querySelector('.phone-zoom');
        this.zoomButton.onclick = () => {
            if (this.active) this.detach(true);
            else this.mount(this.index);
            view.updateLauncher();
        };
        this.zoomButton.hidden = true;
    }

    settings() {
        const v = this.v;
        const prefs = v.p.prefs;
        let inline = !!prefs.inlinePhone,
            size = sizeOf(prefs);
        const group = (labels, name) =>
            '<div class="layout-options" role="group" aria-label="' +
            name +
            '">' +
            labels.map((label) => '<button type="button">' + label + '</button>').join('') +
            '</div>';
        v.tools.sheet(
            '显示方式',
            group(['悬浮窗口', '正文嵌入'], '打开方式') +
                '<div class="layout-sizes"><h4>嵌入高度（像素）</h4>' +
                group(heights, '嵌入高度') +
                '</div>' +
                '<p class="hint"></p><button class="done" type="button">保存</button>',
            'layout-sheet',
        );
        const sheet = v.sheet;
        const [modes, choices] = sheet.querySelectorAll('.layout-options');
        const render = () => {
            sheet.querySelector('.layout-sizes').hidden = !inline;
            sheet.querySelector('.hint').textContent = inline
                ? `宽度 ${maxWidth} 像素，窄楼层会自动适配。点灵动岛左侧的方框可临时放大。`
                : '点小鸡打开悬浮窗口，点灵动岛收起。';
            for (const [group, active] of [
                [modes, Number(inline)],
                [choices, size],
            ])
                Array.from(group.children).forEach((button, i) =>
                    button.setAttribute('aria-pressed', i === active),
                );
        };
        Array.from(modes.children).forEach(
            (button, i) =>
                (button.onclick = () => {
                    inline = !!i;
                    render();
                }),
        );
        Array.from(choices.children).forEach(
            (button, i) =>
                (button.onclick = () => {
                    size = i;
                    render();
                }),
        );
        sheet.querySelector('.done').onclick = () => {
            v.dismiss();
            v.p.setup({ inlinePhone: inline, inlineSize: size });
            if (!inline) this.detach();
            else if (this.active) this.fit(true);
            else if (!this.mount()) v.tip('当前没有可用的正文楼层，暂用悬浮窗口');
            v.paint(true);
        };
        render();
    }

    // The launcher must stay outside #chat, including in themes that clip,
    // transform or recycle individual message nodes.
    parkLauncher() {
        const v = this.v;
        const portal = (this.portal = document.createElement('div'));
        portal.setAttribute('data-inline-launcher', '');
        const root = portal.attachShadow({ mode: 'open' });
        root.append(v.$('style').cloneNode(true), v.launcher);
        root.addEventListener('click', () => {
            if (!v.dragged) v.hide();
        });
        this.container.appendChild(portal);
        v.launcher.setAttribute('aria-label', (v.launcher.title = '收起咕叽Phone'));
    }

    // Streaming replaces .mes_text contents repeatedly. Defer the boundary scan
    // until the final render, without taking scroll control back from the reader.
    startStory() {
        this.streaming = true;
        this.position.begin();
        this.cancelPlacement();
    }
    endStory() {
        if (!this.streaming) return;
        this.streaming = false;
        this.schedulePlacement();
        this.position.finish();
    }
    updateStories(received) {
        if (!this.active) return;
        const rows = this.v.p.ctx().chat;
        this.through = Math.min(rows.length - 1, Math.max(this.through ?? this.index, received ?? -1));
        const stories = newStories(rows, this.index, this.through);
        this.v.scene = stories.length > 1 ? stories.length + ' 条新剧情' : stories[0]?.preview || '';
        return stories;
    }

    readStories() {
        const { v, chat } = this;
        const stories = this.updateStories();
        if (!stories?.length) return v.paint(true);
        const rows = v.p.ctx().chat;
        const first = floorBody(chat, rows, stories[0].index);
        const last = stories.at(-1).index;
        if (!first || !floorBody(chat, rows, last)) return v.tip('正文还在排版，请稍后再点');
        this.position.release();
        v.root.activeElement?.blur();
        this.detach(false, false);
        if (!this.mount(last, false)) return v.updateLauncher();
        v.scene = '';
        v.paint(true);
        const top = chat.scrollTop + first.getBoundingClientRect().top - chat.getBoundingClientRect().top - 8;
        chat.scrollTo({ top, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' });
    }

    cancelPlacement() {
        if (this.placementFrame) cancelAnimationFrame(this.placementFrame);
        this.placementFrame = 0;
    }
    schedulePlacement() {
        if (!this.active || this.streaming || this.placementFrame) return;
        this.placementFrame = requestAnimationFrame(() => {
            this.placementFrame = 0;
            if (!this.active || this.streaming || !this.text?.isConnected) return;
            if (this.placeAfterStory(this.text)) this.fit();
        });
    }

    mount(preferred, reveal = true) {
        const { p, host } = this.v;
        if (this.active || !p.prefs.inlinePhone || !p.enabled || !p.current()) return false;
        const chat = document.getElementById('chat');
        const text = chat && floorBody(chat, p.ctx().chat, preferred);
        if (!text) {
            this.detach();
            return false;
        }
        this.chat = chat;
        this.text = text;
        this.reading = { top: chat.scrollTop, height: chat.scrollHeight };
        this.index = Number(text.closest('.mes').getAttribute('mesid'));
        if (preferred == null) {
            this.through = this.index;
            this.v.scene = '';
        }
        this.active = true;
        this.parkLauncher();
        host.setAttribute('data-inline', '');
        host.removeAttribute('data-enlarged');
        this.zoomButton.hidden = false;
        this.zoomButton.setAttribute('aria-label', (this.zoomButton.title = '放大手机'));
        // A theme rebuilding the HTML can copy the host without its shadow tree.
        for (const copy of text.closest('.mes').querySelectorAll('#jiji-iphone-host[data-inline]')) {
            if (copy !== host && !copy.shadowRoot && !copy.firstChild) copy.remove();
        }
        if (this.streaming) text.after(host);
        else this.placeAfterStory(text);
        if (!this.fit(reveal)) return false;
        if (this.zoomTop != null) {
            chat.scrollTop += host.getBoundingClientRect().top - this.zoomTop;
            this.zoomTop = null;
            this.fit(true);
        }
        chat.addEventListener('scroll', this.placeLauncher, { passive: true });
        // Status widgets may be added after streaming finishes. Recheck
        // only this story, never switch to a newly appended message.
        this.observer = new MutationObserver((changes) => {
            if (!this.active) return;
            if (text.isConnected) {
                if (!host.isConnected) {
                    // Park outside the rewritten subtree. Keep the same shadow
                    // tree, app state and launcher across all streaming chunks.
                    this.split = null;
                    text.after(host);
                    this.fit();
                    this.schedulePlacement();
                } else if (changes.some((change) => text.contains(change.target))) {
                    this.schedulePlacement();
                }
                return;
            }
            const index = this.index;
            this.detach(false, false);
            this.mount(index, false);
            this.position.restore();
            this.v.updateLauncher();
        });
        this.observer.observe(text, {
            childList: true,
            characterData: true,
            subtree: true,
            attributeFilter: ['class', 'id', 'hidden', 'aria-hidden', 'data-status', 'data-status-bar', 'data-story-body'],
        });
        for (let node = text.parentElement; node; node = node.parentElement)
            this.observer.observe(node, { childList: true });
        if (typeof ResizeObserver !== 'undefined') {
            this.resize = new ResizeObserver(() => this.fit());
            this.resize.observe(host);
            this.resize.observe(text.closest('.mes'));
        }
        return true;
    }

    placeAfterStory(text) {
        const { host } = this.v;
        const message = this.v.p.ctx().chat[this.index];
        const end = storyBoundary(text, host, message && storyText(message));
        let before = end?.node ?? text.nextSibling;
        if (end?.offset) {
            const left = end.node;
            before = left.splitText(end.offset);
            this.split = [left, before];
        }
        const parent = end ? before.parentNode : text.parentNode;
        if (before === host || (host.parentNode === parent && host.nextSibling === before)) return false;
        if (parent.moveBefore && host.isConnected) parent.moveBefore(host, before);
        else parent.insertBefore(host, before);
        return true;
    }

    fit(reveal = false) {
        if (!this.active) return false;
        const { host, p } = this.v;
        const layout = floorLayout(host, p.prefs);
        if (!layout) {
            this.detach();
            this.v.updateLauncher();
            return false;
        }
        const { width, height, scale, x } = layout;
        host.style.setProperty('--inline-x', x - host.getBoundingClientRect().left + 'px');
        host.style.setProperty('--inline-width', width + 'px');
        host.style.setProperty('--inline-height', height + 'px');
        host.style.setProperty('--inline-scale', String(scale));
        const box = host.getBoundingClientRect();
        if (reveal) {
            const screen = this.chat.getBoundingClientRect();
            const top = Math.max(screen.top, 0),
                bottom = Math.min(screen.bottom, innerHeight);
            if (box.top < top || box.bottom > bottom) this.chat.scrollTop += box.bottom - bottom + 4;
            this.reading.shown = this.chat.scrollTop;
        }
        if (!reveal) this.position.restore();
        this.placeLauncher();
        return true;
    }

    // A wider phone may leave no free side margin for the default launcher.
    // Keep a manually dragged position untouched.
    placeLauncher() {
        if (!this.active || this.v.p.prefs.position) return;
        const box = this.v.device.getBoundingClientRect();
        const room = innerWidth - box.right;
        this.portal.toggleAttribute('data-left', room < 62 && box.left >= 56);
        const bottom = Math.min(box.bottom, this.chat.getBoundingClientRect().bottom);
        const y = innerHeight * 0.76 - 44;
        const overlap = room < 62 && box.left < 56 && y + 50 > box.top && y < bottom + 6;
        if (overlap) {
            const top = bottom + 58 <= innerHeight ? bottom + 6 : box.top - 50;
            this.portal.style.setProperty('--launcher-top', Math.max(6, top) + 'px');
        } else this.portal.style.removeProperty('--launcher-top');
    }

    revealInput() {
        if (!this.active || this.frame) return;
        this.frame = requestAnimationFrame(() => {
            this.frame = 0;
            const input = this.v.root.activeElement;
            if (!this.active) return;
            if (!input?.matches('textarea, input, select')) {
                this.v.host.style.removeProperty('--inline-keyboard');
                return;
            }
            const viewport = window.visualViewport;
            const chat = this.chat.getBoundingClientRect();
            const top = Math.max(chat.top, viewport?.offsetTop || 0) + 10;
            const bottom =
                Math.min(chat.bottom, viewport ? viewport.height + viewport.offsetTop : innerHeight) - 12;
            // On mobile the keyboard can cover the bottom of #chat without
            // resizing it. Give only this floor enough extra scroll range.
            const overlap = Math.max(0, chat.bottom - bottom - 12);
            this.v.host.style.setProperty('--inline-keyboard', overlap + 'px');
            const field = input.getBoundingClientRect();
            if (field.bottom > bottom) this.chat.scrollTop += field.bottom - bottom;
            else if (field.top < top && field.height < bottom - top) this.chat.scrollTop += field.top - top;
            this.position.moved();
        });
    }

    detach(enlarge = false, restoreReading = true) {
        if (restoreReading) this.position.release();
        const { host, launcher, root } = this.v;
        const { chat, reading } = this;
        this.zoomTop = enlarge ? host.getBoundingClientRect().top : null;
        const restore =
            restoreReading && chat?.isConnected && Math.abs(chat.scrollTop - reading.shown) < 2 && this.v.p.current();
        this.reading = null;
        this.active = false;
        this.observer?.disconnect();
        this.resize?.disconnect();
        chat?.removeEventListener('scroll', this.placeLauncher);
        this.observer = this.resize = this.chat = this.text = null;
        if (this.frame) cancelAnimationFrame(this.frame);
        this.frame = 0;
        this.cancelPlacement();
        if (!enlarge) this.index = undefined;
        host.removeAttribute('data-inline');
        for (const name of ['scale', 'x', 'width', 'height', 'keyboard'])
            host.style.removeProperty('--inline-' + name);
        host.toggleAttribute('data-enlarged', enlarge);
        this.zoomButton.hidden = !enlarge;
        if (enlarge) this.zoomButton.setAttribute('aria-label', (this.zoomButton.title = '缩回楼层'));
        if (!this.portal) return;
        this.container.appendChild(host);
        if (this.split) {
            const [left, right] = this.split;
            if (left.nextSibling === right) {
                left.appendData(right.data);
                right.remove();
            }
            this.split = null;
        }
        root.insertBefore(launcher, root.querySelector('.phone-frame'));
        launcher.setAttribute('aria-label', (launcher.title = '打开咕叽Phone'));
        this.portal.remove();
        this.portal = null;
        // Restore the reading position only if the user hasn't scrolled away
        // and the original story layout is still there.
        if (restore && Math.abs(chat.scrollHeight - reading.height) < 2) chat.scrollTop = reading.top;
    }
}
