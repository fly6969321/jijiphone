import { newStories } from './reading.js';

const heights = [380, 430, 480];
const sizeOf = (prefs) => ([0, 1, 2].includes(prefs.inlineSize) ? prefs.inlineSize : 1);
const compact = (prefs) => prefs.compactPhone !== false;
export const layoutLabel = (prefs) =>
    compact(prefs) ? '悬浮小窗 · 高 ' + heights[sizeOf(prefs)] : '原尺寸悬浮窗';

// Keep the three existing sizes and the original compact UI scale. Coordinates
// belong to the viewport, independent of both the chat and the launcher.
export function windowLayout(prefs, viewport, point) {
    const { width: w, height: h, offsetLeft = 0, offsetTop = 0 } = viewport;
    const width = Math.min(345, Math.max(1, w - 16));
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
        this.zoom = v.$('.phone-zoom');
        this.zoom.onclick = () => {
            this.enlarged = !this.enlarged;
            this.fit();
        };
        this.bindDrag(v.$('.status'));
    }

    open(resume) {
        if (!resume) this.point = null;
        this.after = (this.v.p.ctx().chat?.length || 0) - 1;
        this.through = this.after;
        this.v.scene = '';
        this.fit();
    }

    close() {
        this.cancelDrag();
        this.enlarged = false;
        this.v.host.removeAttribute('data-compact');
        this.v.host.removeAttribute('data-enlarged');
    }

    fit() {
        const { host, device, p } = this.v;
        if (device.hidden) return;
        const small = compact(p.prefs);
        this.zoom.hidden = !small;
        this.zoom.title = this.enlarged ? '缩回小窗' : '放大手机';
        this.zoom.setAttribute('aria-label', this.zoom.title);
        host.toggleAttribute('data-enlarged', small && this.enlarged);
        host.toggleAttribute('data-compact', small && !this.enlarged);
        if (!small || this.enlarged) return;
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
            if (!e.isPrimary || e.button !== 0) return;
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

    updateStories(received) {
        const v = this.v;
        if (v.device.hidden) return [];
        const rows = v.p.ctx().chat || [];
        this.through = Math.min(rows.length - 1, Math.max(this.through, received ?? -1));
        const stories = newStories(rows, this.after, this.through);
        v.scene = stories.length > 1 ? stories.length + ' 条新剧情' : stories[0]?.preview || '';
        return stories;
    }

    readStories() {
        const v = this.v;
        const first = this.updateStories()[0];
        if (!first) return v.paint(true);
        const body = document.querySelector('#chat .mes[mesid="' + first.index + '"] .mes_text');
        if (!body) return v.tip('正文还在排版，请稍后再点');
        v.scene = '';
        v.hide();
        v.resumeChat = v.who;
        body.scrollIntoView({ block: 'start', behavior: 'instant' });
    }

    settings() {
        const v = this.v;
        const prefs = v.p.prefs;
        let small = compact(prefs),
            size = sizeOf(prefs);
        const group = (labels, name) =>
            '<div class="layout-options" role="group" aria-label="' +
            name +
            '">' +
            labels.map((label) => '<button type="button">' + label + '</button>').join('') +
            '</div>';
        v.tools.sheet(
            '显示方式',
            group(['原尺寸', '悬浮小窗'], '打开方式') +
                '<div class="layout-sizes"><h4>小窗高度（像素）</h4>' +
                group(heights, '小窗高度') +
                '</div>' +
                '<p class="hint"></p><button class="done" type="button">保存</button>',
            'layout-sheet',
        );
        const sheet = v.sheet;
        const [modes, choices] = sheet.querySelectorAll('.layout-options');
        const render = () => {
            sheet.querySelector('.layout-sizes').hidden = !small;
            sheet.querySelector('.hint').textContent = small
                ? '小窗宽 345 像素，默认居中。长按顶部可拖动，点灵动岛左侧的小方框可放大。'
                : '点小鸡打开悬浮窗口，点灵动岛收起。';
            for (const [group, active] of [
                [modes, Number(small)],
                [choices, size],
            ])
                Array.from(group.children).forEach((button, i) =>
                    button.setAttribute('aria-pressed', i === active),
                );
        };
        Array.from(modes.children).forEach(
            (button, i) =>
                (button.onclick = () => {
                    small = !!i;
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
            v.p.setup({ compactPhone: small, inlineSize: size });
            this.enlarged = false;
            this.point = null;
            this.fit();
            v.paint(true);
        };
        render();
    }
}
