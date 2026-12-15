import test from 'node:test';
import assert from 'node:assert/strict';
import { Phone } from '../phone.js';
import { FloatingPhone, windowLayout, layoutLabel } from '../floating-phone.js';
import { view } from '../views.js';

test('旧设置沿用小窗高度，显示方式跨聊天共享，待发草稿和正文保持独立', () => {
    const c = {
        name1: '小迟',
        name2: '沈砚',
        chatId: 'A',
        chatMetadata: {},
        extensionSettings: { jijiIPhone: { wall: 2 } },
        chat: [{ name: '沈砚', mes: '他推开玻璃门。', send_date: 't1' }],
    };
    const a = structuredClone(c.chat);
    const p = new Phone(() => c);
    const html = () => view({ route: 'settings', p });
    assert.equal(layoutLabel(p.prefs), '悬浮小窗 · 高 430');
    assert.match(html(), /显示方式.*悬浮小窗/);
    p.stage(p.main, '我在门口');
    const meta = c.chatMetadata;
    p.setup({ inlinePhone: true, inlineSize: 2 });
    c.extensionSettings = structuredClone(c.extensionSettings);
    c.chatId = 'B';
    c.chatMetadata = {};
    p.attach();
    assert.equal(layoutLabel(p.prefs), '悬浮小窗 · 高 480');
    assert.equal(p.prefs.wall, 2);
    assert.deepEqual(p.draft(p.main).queue, []);
    c.chatId = 'A';
    c.chatMetadata = meta;
    p.attach();
    assert.deepEqual(p.draft(p.main).queue, ['我在门口']);
    assert.deepEqual(c.chat, a);
    assert.equal(layoutLabel({ inlinePhone: true, inlineSize: 'x' }), '悬浮小窗 · 高 430');
});

const viewport = { width: 390, height: 844 };
test('三种尺寸默认居中，旧嵌入设置继续沿用原高度，原尺寸仍可选', () => {
    for (const [inlineSize, height] of [380, 430, 480].entries()) {
        const r = windowLayout({ inlineSize }, viewport);
        assert.deepEqual([r.width, r.height, r.top, r.left], [345, height, (844 - height) / 2, 22.5]);
    }
    assert.equal(layoutLabel({ compactPhone: false }), '原尺寸悬浮窗');
});
test('悬浮小窗拖动限制在可见范围，缩小浏览器后仍能操作', () => {
    const top = windowLayout({}, viewport, { x: -30, y: -100 });
    const bottom = windowLayout({}, viewport, { x: 900, y: 1200 });
    assert.deepEqual([top.left, top.top, bottom.left, bottom.top], [8, 8, 37, 406]);
    const narrow = windowLayout(
        { inlineSize: 2 },
        { width: 320, height: 400, offsetTop: 50 },
        { x: 200, y: 300 },
    );
    assert.deepEqual([narrow.width, narrow.height, narrow.left, narrow.top], [304, 384, 8, 58]);
});
test('长按前移动会取消拖动，长按后可拖动，拖动过程不写入酒馆或小鸡坐标', (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    globalThis.window = { visualViewport: viewport };
    t.after(() => delete globalThis.window);
    const handlers = {},
        bar = {
            addEventListener: (name, fn) => {
                handlers[name] = fn;
            },
            classList: { add() {}, remove() {} },
            isConnected: true,
            hasPointerCapture: () => false,
            setPointerCapture() {},
        };
    const floating = Object.assign(Object.create(FloatingPhone.prototype), {
        v: {
            host: { hasAttribute: () => true },
            device: { getBoundingClientRect: () => ({ left: 22.5, top: 207 }) },
        },
        fit: t.mock.fn(),
    });
    floating.bindDrag(bar);
    const start = {
        isPrimary: true,
        button: 0,
        pointerId: 4,
        target: { closest: () => null },
        clientX: 100,
        clientY: 220,
    };
    const move = { ...start, clientX: 108, clientY: 282 };
    handlers.pointerdown(start);
    handlers.pointermove(move);
    t.mock.timers.tick(500);
    assert.equal(floating.point, undefined);
    handlers.pointerdown(start);
    t.mock.timers.tick(400);
    handlers.pointermove(move);
    handlers.pointerup(move);
    assert.deepEqual(floating.point, { x: 30.5, y: 269 });
    assert.equal(floating.fit.mock.callCount(), 1);
});
