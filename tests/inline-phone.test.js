import test from 'node:test';
import assert from 'node:assert/strict';
import { Phone } from '../phone.js';
import { inlineWidth, layoutLabel, floorBody } from '../inline-phone.js';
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
    assert.equal(layoutLabel(p.prefs), '正文嵌入 · 大');
    assert.equal(p.prefs.wall, 2);
    assert.deepEqual(p.draft(p.main).queue, []);
    c.chatId = 'A';
    c.chatMetadata = meta;
    p.attach();
    assert.deepEqual(p.draft(p.main).queue, ['我在门口']);
    assert.deepEqual(c.chat, a);
    assert.equal(layoutLabel({ inlinePhone: true, inlineSize: 'x' }), '正文嵌入 · 标准');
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

test('嵌入三档等比例适应桌面与窄楼层，过窄时留给悬浮窗口处理', () => {
    const widths = (room, screen) => [0, 1, 2].map((n) => inlineWidth(room, screen, n));
    assert.deepEqual(widths(820, 1200), [260, 300, 340]);
    const mobile = widths(296, 390);
    assert.ok(mobile[0] < mobile[1] && mobile[1] < mobile[2]);
    assert.equal(mobile[2], 284);
    assert.ok(widths(170, 320).every((n) => n < 180));
});
