import { compactWidth, heights, sizeOf, storyHeader } from './embedded-phone.js';
import { newStories } from './reading.js';
import { hash, storyText, stripTags } from './engine.js';

const proseKey = (row) => row && hash(stripTags(storyText(row)));

const compact = (prefs) => prefs.compactPhone !== false;
export const layoutLabel = (prefs) =>
    compact(prefs)
        ? (prefs.embeddedPhone ? '正文嵌入 · 高 ' : '悬浮小窗 · 高 ') + heights[sizeOf(prefs)]
        : '原尺寸悬浮窗';

// Keep the three existing sizes and the original compact UI scale. Coordinates
// belong to the viewport, independent of both the chat and the launcher.
export function windowLayout(prefs, viewport, point) {
    const { width: w, height: h, offsetLeft = 0, offsetTop = 0 } = viewport;
    const width = Math.min(compactWidth, Math.max(1, w - 16));
    const height = Math.min(heights[sizeOf(prefs)], Math.max(1, h - 16));
    const clamp = (n, space) => Math.max(8, Math.min(space - 8, n ?? space / 2));
    return {
        width,
        height,
        scale: Math.min(5 / 6, width / 360),
        left: offsetLeft + clamp(point?.x, w - width),
        top: offsetTop + clamp(point?.y, h - height),
    };
}

export class FloatingPhone {
    constructor(v) {
        this.v = v;
        this.resetStories();
        this.zoom = v.$('.phone-zoom');
        this.zoom.onclick = () => {
            this.enlarged = !this.enlarged;
            this.fit();
            v.updateLauncher();
        };
        this.bindDrag(v.$('.status'));
    }

    open(resume) {
        if (!resume) this.point = null;
        this.updateStories();
        this.applyMode();
    }

    applyMode() {
        const { v } = this;
        if (v.inline) {
            v.inline.detach();
            if (compact(v.p.prefs) && v.p.prefs.embeddedPhone && !v.inline.mount())
                v.tip('当前没有可用的正文楼层，暂用悬浮小窗');
        }
        this.fit();
    }

    close() {
        this.cancelDrag();
        this.v.inline.detach();
        this.enlarged = false;
        this.v.host.removeAttribute('data-story-mode');
        this.v.host.removeAttribute('data-compact');
        this.v.host.removeAttribute('data-enlarged');
    }

    fit() {
        const { host, device, p } = this.v;
        if (device.hidden) return;
        const small = compact(p.prefs);
        this.zoom.hidden = !small;
        this.zoom.title = this.enlarged ? (this.v.inline.active ? '缩回楼层' : '缩回小窗') : '放大手机';
        this.zoom.setAttribute('aria-label', this.zoom.title);
        host.toggleAttribute('data-enlarged', small && this.enlarged);
        host.toggleAttribute('data-compact', small && !this.enlarged);
        host.toggleAttribute('data-story-mode', small && !!p.prefs.embeddedPhone);
        host.toggleAttribute('data-embedded', !!this.v.inline.active && !this.enlarged);
        if (!small || this.enlarged) return this.v.inline.stopScroll();
        if (this.v.inline.active) return this.v.inline.fit();
        const viewport = window.visualViewport || { width: innerWidth, height: innerHeight };
        const layout = windowLayout(p.prefs, viewport, this.point);
        for (const [name, value] of Object.entries(layout))
            host.style.setProperty('--window-' + name, value + (name === 'scale' ? '' : 'px'));
    }

    bindDrag(bar) {
        const { host, device } = this.v;
        let press,
            suppressClick = false;
        this.cancelDrag = () => {
            clearTimeout(press?.timer);
            if (press && bar.hasPointerCapture(press.id)) bar.releasePointerCapture(press.id);
            press = null;
            bar.classList.remove('moving');
        };
        bar.addEventListener('pointerdown', (e) => {
            if (this.v.inline?.active || !e.isPrimary || e.button !== 0) return;
            this.cancelDrag();
            suppressClick = false;
            if (!host.hasAttribute('data-compact') || e.target.closest('.phone-zoom')) return;
            const box = device.getBoundingClientRect();
            press = {
                id: e.pointerId,
                x: e.clientX,
                y: e.clientY,
                dx: e.clientX - box.left,
                dy: e.clientY - box.top,
            };
            press.timer = setTimeout(() => {
                if (!bar.isConnected || !host.hasAttribute('data-compact')) return this.cancelDrag();
                bar.setPointerCapture(press.id);
                press.active = suppressClick = true;
                bar.classList.add('moving');
            }, 340);
        });
        bar.addEventListener('pointermove', (e) => {
            if (press?.id !== e.pointerId) return;
            if (!press.active) {
                if (Math.hypot(e.clientX - press.x, e.clientY - press.y) > 8) this.cancelDrag();
                return;
            }
            const viewport = window.visualViewport;
            this.point = {
                x: e.clientX - press.dx - (viewport?.offsetLeft || 0),
                y: e.clientY - press.dy - (viewport?.offsetTop || 0),
            };
            this.fit();
        });
        for (const name of ['pointerup', 'pointercancel', 'lostpointercapture', 'pointerleave'])
            bar.addEventListener(name, (e) => {
                if (press?.id !== e.pointerId) return;
                if (name === 'pointerleave' && press.active) return;
                this.cancelDrag();
            });
        bar.addEventListener('contextmenu', (e) => {
            if (host.hasAttribute('data-compact')) e.preventDefault();
        });
        bar.addEventListener(
            'click',
            (e) => {
                if (suppressClick && e.detail) {
                    e.stopPropagation();
                    suppressClick = false;
                }
            },
            true,
        );
    }

    // Opening or closing the window does not acknowledge a story.
    resetStories() {
        const rows = this.v.p.ctx().chat || [];
        this.after = this.through = rows.length - 1;
        this.seen = proseKey(rows[this.after]);
        this.v.scene = '';
    }

    updateStories(received) {
        const v = this.v;
        const rows = v.p.ctx().chat || [];
        if (this.after >= rows.length) this.resetStories();
        // MESSAGE_UPDATED and some generation callbacks carry no floor id.
        const index = Number.isInteger(received) && rows[received] ? received : rows.length - 1;
        if (index >= 0) {
            // A continuation or swipe can replace the last floor in place.
            if (index === this.after && this.seen !== proseKey(rows[index])) this.after--;
            this.through = Math.max(this.through, index);
        }
        this.through = Math.min(rows.length - 1, this.through);
        const stories = newStories(rows, this.after, this.through);
        v.scene = stories.length > 1 ? stories.length + ' 条新剧情' : stories[0]?.preview || '';
        return stories;
    }

    refreshStoryBar(index) {
        const v = this.v;
        if (!v.p.current() || !v.p.enabled) return;
        const previous = v.scene;
        this.updateStories(index);
        if (previous !== v.scene && !v.device.hidden && v.route === 'chat') v.paint(true);
    }

    readStories() {
        const v = this.v;
        const stories = this.updateStories();
        const first = stories[0];
        if (!first) return v.paint(true);
        // The avatar and name sit above or beside .mes_text, depending on the theme.
        const floor = document.querySelector('#chat .mes[mesid="' + first.index + '"]');
        if (!floor) return v.tip('正文还在排版，请稍后再点');
        if (v.inline?.active) {
            if (!v.inline.read(first.index, stories.at(-1).index)) return v.tip('正文还在排版，请稍后再点');
            this.enlarged = false;
            this.fit();
        }
        this.after = this.through;
        this.seen = proseKey(v.p.ctx().chat[this.after]);
        v.scene = '';
        if (v.inline?.active) {
            // Keep the list itself, including pending images, drafts and the reading position.
            const list = v.$('.dialogue');
            const atBottom = list && list.scrollHeight - list.scrollTop - list.clientHeight <= 2;
            v.$('button.story')?.remove();
            if (atBottom) list.scrollTop = list.scrollHeight;
            v.updateLauncher();
            return;
        }
        v.hide();
        v.resumeChat = v.who;
        storyHeader(floor).scrollIntoView({ block: 'start', behavior: 'instant' });
    }

    settings() {
        const v = this.v;
        const prefs = v.p.prefs;
        const originalMode = !compact(prefs) ? 0 : prefs.embeddedPhone ? 2 : 1;
        let mode = originalMode;
        let size = sizeOf(prefs);
        let autoDockLauncher = prefs.autoDockLauncher !== false;
        let singleStoryScreen = prefs.singleStoryScreen !== false;
        const group = (labels, name) =>
            '<div class="layout-options" role="group" aria-label="' +
            name +
            '">' +
            labels.map((label) => '<button type="button">' + label + '</button>').join('') +
            '</div>';
        v.tools.sheet(
            '显示方式',
            group(['原尺寸', '悬浮小窗', '正文嵌入'], '打开方式') +
                '<div class="layout-sizes"><h4>手机高度（像素）</h4>' +
                group(heights, '手机高度') +
                '</div>' +
                '<p class="hint"></p>' +
                '<section><button class="row" type="button" role="switch">' +
                '<span>悬浮标闲置半隐藏</span><small>3 秒</small><i class="switch"></i>' +
                '</button><button class="row" type="button" role="switch">' +
                '<span>正文每楼只显示一屏</span><i class="switch"></i>' +
                '</button></section><button class="done" type="button">保存</button>',
            'layout-sheet',
        );
        const sheet = v.sheet;
        const [modes, choices] = sheet.querySelectorAll('.layout-options');
        const [dock, limit] = sheet.querySelectorAll('[role="switch"]');
        const render = () => {
            limit.setAttribute('aria-checked', String(singleStoryScreen));
            limit.querySelector('.switch').classList.toggle('yes', singleStoryScreen);
            dock.setAttribute('aria-checked', String(autoDockLauncher));
            dock.querySelector('.switch').classList.toggle('yes', autoDockLauncher);
            sheet.querySelector('.layout-sizes').hidden = !mode;
            sheet.querySelector('.hint').textContent =
                mode === 2
                    ? `手机宽 ${compactWidth} 像素，随正文滚动。点蓝色剧情条，从第一条未读开始看，手机会移到最新正文下方。`
                    : mode === 1
                      ? `小窗宽 ${compactWidth} 像素，默认居中。长按顶部可拖动，点灵动岛左侧的小方框可放大。`
                      : '点小鸡打开悬浮窗口，点灵动岛收起。';
            for (const [group, active] of [
                [modes, mode],
                [choices, size],
            ])
                Array.from(group.children).forEach((button, i) =>
                    button.setAttribute('aria-pressed', i === active),
                );
        };
        Array.from(modes.children).forEach(
            (button, i) =>
                (button.onclick = () => {
                    mode = i;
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
        limit.onclick = () => {
            singleStoryScreen = !singleStoryScreen;
            render();
        };
        dock.onclick = () => {
            autoDockLauncher = !autoDockLauncher;
            render();
        };
        sheet.querySelector('.done').onclick = () => {
            v.dismiss();
            const layoutChanged = mode !== originalMode || size !== sizeOf(prefs);
            const limitChanged = singleStoryScreen !== (prefs.singleStoryScreen !== false);
            v.p.setup({ compactPhone: mode !== 0, embeddedPhone: mode === 2, inlineSize: size, autoDockLauncher, singleStoryScreen });
            if (limitChanged || layoutChanged) v.p.notify('redraw');
            // Changing only the launcher must keep the current floor and window position.
            if (layoutChanged) {
                this.enlarged = false;
                this.point = null;
                this.applyMode();
            }
            v.restLauncher();
            v.paint(true);
        };
        render();
    }
}
