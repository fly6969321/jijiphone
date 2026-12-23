import test from 'node:test';
import assert from 'node:assert/strict';
import { inlineLayout, floorBody, latestReplyBody } from '../embedded-phone.js';
import { FloatingPhone, layoutLabel, windowLayout } from '../floating-phone.js';

function floor(id, { visible = true, nested = false } = {}) {
    const body = { getClientRects: () => (visible ? [{}] : []) };
    return {
        body,
        closest: (selector) => selector === '.mes_text' && nested,
        getAttribute: (key) => (key === 'mesid' ? String(id) : null),
        querySelector: (selector) => (selector === '.mes_text' ? body : null),
    };
}

test('嵌入选择最新可见正文，排除系统楼、隐藏楼、正文嵌套内容和无效编号', () => {
    const first = floor(0),
        last = floor(1);
    const chat = {
        querySelectorAll: () => [
            last,
            first,
            floor(2, { visible: false }),
            floor(3),
            floor(4, { nested: true }),
            floor('x'),
            floor(9),
        ],
    };
    const rows = [{}, { is_user: true }, {}, { is_system: true }, {}];
    assert.equal(floorBody(chat, rows), last.body);
    assert.equal(floorBody(chat, rows, 0), first.body);
    assert.equal(floorBody(chat, rows, 2), undefined);
    assert.equal(floorBody(chat, []), undefined);
});

test('打开手机只看最新一条模型回复，跳过用户和系统楼，排版中不回找旧楼', () => {
    const nodes = [floor(0), floor(1), floor(2), floor(3)];
    const rows = [{ mes: '有手机注释' }, { mes: '这一楼没有' }, { is_user: true }, { is_system: true }];
    const chat = { querySelectorAll: () => nodes };
    assert.equal(latestReplyBody(chat, rows), nodes[1].body);
    rows.push({ mes: '新的回复' });
    assert.equal(latestReplyBody(chat, rows), undefined);
    nodes.push(floor(4));
    assert.equal(latestReplyBody(chat, rows), nodes[4].body);
    assert.equal(latestReplyBody(chat, [{ is_user: true }]), nodes[0].body);
});

test('临时放大后仍能找回原楼层，再次打开跟到新楼，删除所在楼层时不会误选别楼', () => {
    const nodes = [floor(0)],
        rows = [{}];
    const chat = { querySelectorAll: () => nodes };
    const initial = floorBody(chat, rows);
    nodes.push(floor(1));
    rows.push({});
    assert.equal(floorBody(chat, rows, 0), initial);
    assert.equal(floorBody(chat, rows), nodes[1].body);
    nodes.shift();
    assert.equal(floorBody(chat, rows, 0), undefined);
});

test('嵌入三档只改变高度，宽度、字号和图标缩放保持一致', () => {
    const layouts = [0, 1, 2].map((inlineSize) => inlineLayout(10, 380, { inlineSize }));
    assert.deepEqual(
        layouts.map((l) => l.height),
        [380, 430, 480],
    );
    for (const [inlineSize, layout] of layouts.entries()) {
        const floating = windowLayout({ inlineSize }, { width: 390, height: 844 });
        assert.equal(layout.width, 335);
        assert.equal(layout.width, floating.width);
        assert.equal(layout.x, floating.left);
        assert.equal(layout.x, 27.5);
        assert.equal(layout.scale, layouts[1].scale);
    }
    assert.deepEqual(inlineLayout(10, 380, {}), layouts[1]);
    assert.equal(inlineLayout(250, 1030, {}).x, 472.5);
});

test('窄楼层和裁切主题下留出左右边距，过窄时退回悬浮窗口', () => {
    const narrow = inlineLayout(68, 364, {});
    assert.equal(narrow.x, 74);
    assert.equal(narrow.width, 284);
    assert.equal(narrow.height, 430);
    assert.equal(narrow.width / narrow.scale, 360);
    assert.equal(inlineLayout(23, 193, {}), null);
});

test('嵌入版需主动选择，单独保留原尺寸与悬浮小窗', () => {
    assert.equal(layoutLabel({ inlinePhone: true }), '悬浮小窗 · 高 430');
    assert.equal(layoutLabel({ embeddedPhone: true, inlineSize: 0 }), '正文嵌入 · 高 380');
    assert.equal(layoutLabel({ embeddedPhone: true, compactPhone: false }), '原尺寸悬浮窗');
});

test('首次展示蓝条时若最后一楼还没有渲染，保留全部未读，成功后原地继续聊天', (t) => {
    const rows = [
        { mes: '原文。' },
        { mes: '第一楼。' },
        { is_user: true, mes: '然后呢？' },
        { mes: '第二楼。' },
    ];
    const list = { scrollHeight: 1500, clientHeight: 300, scrollTop: 454 };
    const bar = { remove: t.mock.fn() };
    const v = {
        p: { ctx: () => ({ chat: rows }) },
        inline: { active: true, read: t.mock.fn(() => false) },
        tip: t.mock.fn(),
        hide: t.mock.fn(),
        paint: t.mock.fn(),
        updateLauncher: t.mock.fn(),
        $: (selector) => (selector === '.dialogue' ? list : bar),
    };
    const panel = Object.assign(Object.create(FloatingPhone.prototype), {
        v,
        after: 0,
        through: 3,
        fit: t.mock.fn(),
    });
    globalThis.document = { querySelector: () => ({}) };
    t.after(() => delete globalThis.document);
    panel.readStories();
    assert.deepEqual(v.inline.read.mock.calls[0].arguments, [1, 3]);
    assert.equal(v.scene, '2 条新剧情');
    assert.equal(panel.after, 0);
    assert.equal(bar.remove.mock.callCount(), 0);
    v.inline.read = () => true;
    panel.readStories();
    assert.equal(panel.after, 3);
    assert.equal(v.scene, '');
    assert.equal(bar.remove.mock.callCount(), 1);
    assert.equal(v.paint.mock.callCount() + v.hide.mock.callCount(), 0);
    assert.equal(list.scrollTop, 454);
});
