import test from 'node:test';
import assert from 'node:assert/strict';
import { Interface } from '../ui.js';

function setup(t) {
    const frames = [], props = new Map();
    const viewport = Object.assign(new EventTarget(), { height: 840, offsetTop: 0 });
    globalThis.window = Object.assign(new EventTarget(), { visualViewport: viewport });
    globalThis.requestAnimationFrame = fn => frames.push(fn) - 1;
    t.after(() => {
        delete globalThis.window;
        delete globalThis.requestAnimationFrame;
    });
    const toast = { hidden: true }, notices = { childElementCount: 0 };
    const ui = Object.assign(Object.create(Interface.prototype), {
        host: {
            style: { getPropertyValue: key => props.get(key), setProperty: t.mock.fn((k, v) => props.set(k, v)) },
            setAttribute() {},
        },
        device: { hidden: true }, inline: { schedule: t.mock.fn() }, root: {},
        floating: { fit: t.mock.fn(), open() {} }, selectStory() {},
        clock: t.mock.fn(), watchClock: t.mock.fn(),
        $: sel => ({ '.toast': toast, '.notices': notices })[sel],
    });
    ui.bindViewport();
    const resize = () => {
        viewport.dispatchEvent(new Event('resize'));
        window.dispatchEvent(new Event('resize'));
        viewport.dispatchEvent(new Event('scroll'));
    };
    return { ui, viewport, props, frames, notices, resize };
}

test('收起时不跟随主输入框，打开时校准，多次改变可见范围只更新一次', t => {
    t.mock.timers.enable({ apis: ['setInterval'] });
    const { ui, viewport, props, frames, resize } = setup(t);
    resize();
    assert.equal(frames.length, 0);
    assert.equal(props.size, 0);
    viewport.height = 480;
    ui.openDevice();
    ui.openDevice();
    assert.equal(props.get('--vv'), '480px');
    resize();
    viewport.offsetTop = 27;
    assert.equal(frames.length, 1);
    frames.shift()();
    assert.equal(props.get('--off'), '27px');
    assert.equal(ui.host.style.setProperty.mock.callCount(), 3);
    assert.equal(ui.floating.fit.mock.callCount(), 1);
    t.mock.timers.tick(15000);
    assert.equal(ui.clock.mock.callCount(), 1);
    resize();
    ui.device.hidden = true;
    ui.stopClock();
    frames.shift()();
    t.mock.timers.tick(30000);
    assert.equal(ui.clock.mock.callCount(), 1);
    assert.equal(ui.floating.fit.mock.callCount(), 1);
});

test('收起时通知和提示仍贴合键盘，正文等待挂载时仍会重试', t => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const { ui, viewport, props, frames, notices, resize } = setup(t);
    ui.tip('已保存');
    assert.equal(props.get('--vv'), '840px');
    viewport.height = 430;
    resize();
    frames.shift()();
    assert.equal(props.get('--vv'), '430px');
    t.mock.timers.tick(3600);
    resize();
    assert.equal(frames.length, 0);
    notices.childElementCount = 2;
    viewport.offsetTop = 10;
    resize();
    frames.shift()();
    assert.equal(props.get('--off'), '10px');
    notices.childElementCount = 0;
    ui.inline.waiting = {};
    resize();
    frames.shift()();
    assert.equal(ui.inline.schedule.mock.callCount(), 1);
    assert.equal(ui.floating.fit.mock.callCount(), 0);
});
