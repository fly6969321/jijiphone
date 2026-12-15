import test from 'node:test';
import assert from 'node:assert/strict';
import { Phone } from '../phone.js';
import { InlinePhone, inlineLayout, layoutLabel, floorBody } from '../inline-phone.js';
import { view } from '../views.js';

function floor(id, { visible = true, nested = false } = {}) {
    const body = { getClientRects: () => (visible ? [{}] : []) };
    return {
        body,
        closest: (selector) => selector === '.mes_text' && nested,
        getAttribute: (key) => (key === 'mesid' ? String(id) : null),
        querySelector: (selector) => (selector === '.mes_text' ? body : null),
    };
}

test('旧设置沿用悬浮窗口，显示方式跨聊天共享，待发草稿和正文保持独立', () => {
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
    assert.equal(layoutLabel(p.prefs), '悬浮窗口');
    assert.match(html(), /显示方式.*悬浮窗口/);
    p.stage(p.main, '我在门口');
    const meta = c.chatMetadata;
    p.setup({ inlinePhone: true, inlineSize: 2 });
    c.extensionSettings = structuredClone(c.extensionSettings);
    c.chatId = 'B';
    c.chatMetadata = {};
    p.attach();
    assert.equal(layoutLabel(p.prefs), '正文嵌入 · 高 480');
    assert.equal(p.prefs.wall, 2);
    assert.deepEqual(p.draft(p.main).queue, []);
    c.chatId = 'A';
    c.chatMetadata = meta;
    p.attach();
    assert.deepEqual(p.draft(p.main).queue, ['我在门口']);
    assert.deepEqual(c.chat, a);
    assert.equal(layoutLabel({ inlinePhone: true, inlineSize: 'x' }), '正文嵌入 · 高 430');
});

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
    for (const layout of layouts) {
        assert.equal(layout.width, 345);
        assert.equal(layout.x, 22.5);
        assert.equal(layout.scale, layouts[1].scale);
    }
    assert.deepEqual(inlineLayout(10, 380, {}), layouts[1]);
    assert.equal(inlineLayout(250, 1030, {}).x, 467.5);
});

test('窄楼层和裁切主题下留出左右边距，过窄时退回悬浮窗口', () => {
    const narrow = inlineLayout(68, 364, {});
    assert.equal(narrow.x, 74);
    assert.equal(narrow.width, 284);
    assert.equal(narrow.height, 430);
    assert.equal(narrow.width / narrow.scale, 360);
    assert.equal(inlineLayout(23, 193, {}), null);
});

test('定位时忽略本楼画室标记，正文标签被移除也能定位，楼层原文保持不变', () => {
    const text = (data) => ({ nodeType: 3, data });
    const story = text('收件箱里只剩下一封信。');
    const note = text('没有标题的附言');
    const body = { childNodes: [story, note] };
    story.parentNode = note.parentNode = body;
    story.nextSibling = note;
    const host = {};
    body.insertBefore = (node, before) => {
        assert.equal(node, host);
        assert.equal(before, note);
    };
    for (const tag of ['image###未展示的描述###', '<draw>远景</draw>', '[自定义插图]']) {
        const mes = '<content>' + story.data + '\n' + tag + '</content>\n' + note.data;
        const message = { mes, extra: tag.startsWith('[') ? { sdg_tag: tag } : {} };
        const v = { host, p: { ctx: () => ({ chat: [{ mes: '旧楼。' }, message] }) } };
        assert.equal(InlinePhone.prototype.placeAfterStory.call({ v, index: 1 }, body), true);
        assert.equal(message.mes, mes);
    }
});
