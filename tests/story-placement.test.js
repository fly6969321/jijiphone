import test from 'node:test';
import assert from 'node:assert/strict';
import { storyBoundary } from '../story-placement.js';

// Small DOM-shaped fixtures for the boundary search. No browser globals.
function el(name, ...children) {
    const [localName, cls] = name.split('.');
    const node = {
        localName,
        nodeType: 1,
        getAttribute: (attr) => (attr === 'class' ? cls : null),
        matches: (selector) => selector.split(',').some((s) => s === localName || (cls && s === '.' + cls)),
    };
    node.childNodes = children.map((entry) =>
        typeof entry === 'string' ? { nodeType: 3, data: entry } : entry,
    );
    node.childElementCount = node.childNodes.filter((n) => n.nodeType === 1).length;
    node.textContent = node.childNodes.map((n) => n.textContent ?? n.data).join('');
    node.childNodes.forEach((child, index) => {
        child.parentNode = node;
        child.previousSibling = node.childNodes[index - 1] || null;
    });
    return node;
}

test('正文后紧跟状态栏、小剧场和总结，手机放在第一块附加内容之前', () => {
    const status = el('div.role-status-card', '浮生若梦');
    const body = el(
        'div',
        el('p', '他朝你挥挥手。'),
        status,
        el('details', '小剧场'),
        el('p', '【本轮总结】'),
    );
    assert.equal(storyBoundary(body).node, status);
});

test('前置思考和顶部状态不截断正文，分隔线和嵌套的折叠内容留在手机下面', () => {
    const line = el('hr');
    const prose = el('p', '“你看见状态栏上的时间了吗？”');
    const wrap = el('article', prose, line, el('div', el('details', el('summary', '小剧场'))));
    const body = el('div', el('details', '思考'), el('div.status', '时间'), wrap);
    assert.equal(storyBoundary(body).node, line);
});

test('动态加载的状态卡、独立标题、脚本框和普通标题中的状态词', () => {
    for (const panel of [
        el(
            'div',
            '浮生若梦 ACTIVE',
            el('b', 'TIME · DATA'),
            el('div', '季节 冬 日期 2月2日 星期 星期五 时间 深夜 23:28'),
        ),
        el('p', el('strong', '📋 角色状态栏')),
        el('h3', '本轮总结'),
        el('section', el('iframe')),
        el('pre', el('code', '状态信息')),
    ]) {
        const host = el('div');
        const body = el('div', el('p', '他讲完了那个小剧场里的笑话。'), host, panel);
        assert.equal(storyBoundary(body, host).node, panel);
    }
});

test('显式正文结束后为自定义附加内容留出位置', () => {
    const tail = el('aside', '自定义面板');
    assert.equal(storyBoundary(el('div', el('content', '她点了点头。'), tail)).node, tail);
});

test('纯文本只在独立的标记行前分隔，普通对白中的关键词不触发', () => {
    const line = '他把总结发给了同事。';
    const prose = el('div', line + '\n【状态栏】\n深夜 23:28');
    assert.equal(storyBoundary(prose).offset, line.length);
    assert.equal(
        storyBoundary(el('div', el('p', '状态栏亮了起来。'), el('p', '“这段小剧场写得真好。”'))),
        undefined,
    );
});

test('行内加粗的状态栏字样仍属于对白，实际折叠块才是分界', () => {
    const tail = el('details', '小剧场');
    const prose = el('p', '他指着', el('strong', '状态栏'), '上的时间。');
    assert.equal(storyBoundary(el('div', prose, tail)).node, tail);
});
