// The same live phone moves with the page. The message text and the host's
// chat data never contain the phone, its controls or a copy of its history.
const sizes = ['小', '标准', '大'];
const sizeOf = (prefs) => ([0, 1, 2].includes(prefs.inlineSize) ? prefs.inlineSize : 1);
export const layoutLabel = (prefs) => (prefs.inlinePhone ? '正文嵌入 · ' + sizes[sizeOf(prefs)] : '悬浮窗口');

export function inlineWidth(available, viewport, size) {
    const limit = available - 12;
    const basis = Math.min(viewport, 400, limit / 0.85);
    return Math.floor(Math.min(limit, Math.max(206, basis * [0.65, 0.75, 0.85][size])));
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
                '<div class="layout-sizes"><h4>嵌入尺寸</h4>' +
                group(sizes, '嵌入尺寸') +
                '</div>' +
                '<p class="hint"></p><button class="done" type="button">保存</button>',
            'layout-sheet',
        );
        const sheet = v.sheet;
        const [modes, widths] = sheet.querySelectorAll('.layout-options');
        const render = () => {
            sheet.querySelector('.layout-sizes').hidden = !inline;
            sheet.querySelector('.hint').textContent = inline
                ? '点小鸡在最新一楼末尾展开，再点收起。点灵动岛左侧的方框可临时放大。'
                : '点小鸡打开悬浮窗口，点灵动岛收起。';
            for (const [group, active] of [
                [modes, Number(inline)],
                [widths, size],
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
        Array.from(widths.children).forEach(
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
        const root = portal.attachShadow({ mode: 'open' });
        root.append(v.$('style').cloneNode(true), v.launcher);
        root.addEventListener('click', () => {
            if (!v.dragged) v.hide();
        });
        this.container.appendChild(portal);
        v.launcher.setAttribute('aria-label', (v.launcher.title = '收起咕叽Phone'));
    }

    mount(preferred) {
        const { p, host } = this.v;
        if (this.active || !p.prefs.inlinePhone || !p.enabled || !p.current()) return false;
        const chat = document.getElementById('chat');
        const text = chat && floorBody(chat, p.ctx().chat, preferred);
        if (!text) {
            this.detach();
            return false;
        }
        this.chat = chat;
        this.reading = { top: chat.scrollTop, height: chat.scrollHeight };
        this.index = Number(text.closest('.mes').getAttribute('mesid'));
        this.active = true;
        this.parkLauncher();
        host.setAttribute('data-inline', '');
        host.removeAttribute('data-enlarged');
        this.zoomButton.hidden = false;
        this.zoomButton.setAttribute('aria-label', (this.zoomButton.title = '放大手机'));
        // Themes that rebuild a floor from its HTML copy the host element
        // without its shadow tree. Replace just that empty placeholder.
        const copy = text.nextElementSibling;
        if (
            copy?.id === host.id &&
            copy !== host &&
            copy.hasAttribute('data-inline') &&
            !copy.shadowRoot &&
            !copy.firstChild
        )
            copy.remove();
        text.after(host);
        if (!this.fit(true)) return false;
        // Watch only the containing nodes. Ordinary streaming text changes
        // and newly appended floors must not move a phone that is in use.
        this.observer = new MutationObserver(() => {
            if (!this.active || (host.isConnected && text.isConnected && text.parentNode === host.parentNode))
                return;
            const index = this.index;
            this.detach();
            this.mount(index);
            this.v.updateLauncher();
        });
        for (let node = host.parentElement; node; node = node.parentElement)
            this.observer.observe(node, { childList: true });
        if (typeof ResizeObserver !== 'undefined') {
            this.resize = new ResizeObserver(() => this.fit());
            this.resize.observe(host);
        }
        return true;
    }

    fit(reveal = false) {
        if (!this.active) return false;
        const { host, p } = this.v;
        const width = inlineWidth(host.clientWidth, window.innerWidth, sizeOf(p.prefs));
        if (width < 180) {
            this.detach();
            this.v.updateLauncher();
            return false;
        }
        const scale = width / 360;
        host.style.setProperty('--inline-scale', String(scale));
        const box = host.getBoundingClientRect();
        if (!p.prefs.position)
            this.portal.toggleAttribute(
                'data-left',
                innerWidth - (box.left + (box.width + width) / 2) < 58 &&
                    box.left + (box.width - width) / 2 > 58,
            );
        if (reveal) {
            const screen = this.chat.getBoundingClientRect();
            const top = Math.max(screen.top, 0),
                bottom = Math.min(screen.bottom, innerHeight);
            if (box.top < top || box.bottom > bottom) this.chat.scrollTop += box.bottom - bottom + 4;
            this.reading.shown = this.chat.scrollTop;
        }
        return true;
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
        });
    }

    detach(enlarge = false) {
        const { host, launcher, root } = this.v;
        const { chat, reading } = this;
        const restore =
            chat?.isConnected && Math.abs(chat.scrollTop - reading.shown) < 2 && this.v.p.current();
        this.reading = null;
        this.active = false;
        this.observer?.disconnect();
        this.resize?.disconnect();
        this.observer = this.resize = this.chat = null;
        if (this.frame) cancelAnimationFrame(this.frame);
        this.frame = 0;
        if (!enlarge) this.index = undefined;
        host.removeAttribute('data-inline');
        host.style.removeProperty('--inline-scale');
        host.style.removeProperty('--inline-keyboard');
        host.toggleAttribute('data-enlarged', enlarge);
        this.zoomButton.hidden = !enlarge;
        if (enlarge) this.zoomButton.setAttribute('aria-label', (this.zoomButton.title = '缩回楼层'));
        if (!this.portal) return;
        this.container.appendChild(host);
        root.insertBefore(launcher, root.querySelector('.phone-surface'));
        launcher.setAttribute('aria-label', (launcher.title = '打开咕叽Phone'));
        this.portal.remove();
        this.portal = null;
        // Restore the reading position only if the user hasn't scrolled away
        // and the original story layout is still there.
        if (restore && Math.abs(chat.scrollHeight - reading.height) < 2) chat.scrollTop = reading.top;
    }
}
