import test from 'node:test';
import assert from 'node:assert/strict';
import { storyBoundary } from '../story-placement.js';
import { paragraphs, sceneLine } from '../story-scenes.js';

// Small DOM-shaped fixtures for the boundary search. No browser globals.
function el(name, ...children) {
    const [localName, cls] = name.split('.');
    const node = {
        localName,
        hasAttribute: () => false,
        nodeType: 1,
        getAttribute: (attr) => (attr === 'class' ? cls : null),
        matches: (selector) => selector.split(',').some((s) => s === localName || (cls && s === '.' + cls)),
    };
    node.childNodes = children.map((entry) =>
        typeof entry === 'string' ? { nodeType: 3, data: entry } : entry,
    );
    node.lastChild = node.childNodes.at(-1);
    node.childElementCount = node.childNodes.filter((n) => n.nodeType === 1).length;
    node.textContent = node.childNodes.map((n) => n.textContent ?? n.data).join('');
    node.childNodes.forEach((child, index) => {
        child.parentNode = node;
        child.nextSibling = node.childNodes[index + 1] || null;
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

test('没有状态栏时排在画室第一条文末折叠栏前，切换图和展开状态不影响位置', () => {
    const slot = el(
        'div.sdg-slot',
        el('div.sdg-slot-body', el('div.sdg-bar', '展开图片')),
        el('div.sdg-tag', '提示词'),
    );
    const host = el('div');
    const root = el('div', el('p', '故事结尾。'), host, slot, el('div.sdg-slot'), el('details', '总结'));
    assert.equal(storyBoundary(root, host).node, slot);
    const line = el('br');
    const wrapped = el('div', el('p', '最后一句。', line, el('div.sdg-slot', '收起图片')));
    assert.equal(storyBoundary(wrapped).node, line);
    const orphan = el('img.sdg-orphan');
    assert.equal(storyBoundary(el('div', '正文', orphan)).node, orphan);
});

test('画室插图之后还有正文时，不在中间断开，单独的插图也不冒充正文', () => {
    const slot = () => el('div.sdg-slot', el('div.sdg-bar', '收起图片'));
    const last = el('div', slot());
    const body = el('div', slot(), '开头。', slot(), el('p', '后半段。'), last, el('div.status', '状态栏'));
    assert.equal(storyBoundary(body).node, last);
    assert.equal(storyBoundary(el('div', '一段。', slot(), '二段。')), undefined);
    assert.equal(storyBoundary(el('div', slot(), slot())), undefined);
});

test('以正文容器的末尾为准，跳过正文内的折叠栏，跟在后面的任意组件无需识别', () => {
    const tail = el('div.unknown', '下一页。');
    const body = el('story', el('p', '第一句。'), el('details', '途中插图'), el('p', '最后一句。'));
    const host = el('div');
    assert.equal(storyBoundary(el('div', el('div', body), host, tail), host).node, tail);
    assert.equal(storyBoundary(el('div', body)), undefined);
});

test('正文标签被美化移除，原文末句可以跨行内样式，后面接普通段落也能找准', () => {
    for (const tag of ['content', 'maintext', '正文', 'story']) {
        const source = '<' + tag + '>他想了想。\n我们明天就出发。</' + tag + '>\n临时附言。';
        const story = el('p', '我们', el('strong', '明天'), '就出发。');
        const extra = el('p', '临时附言。');
        const root = el('div', el('p', '他想了想。'), story, extra);
        assert.equal(storyBoundary(root, null, source).node, extra);
    }
});

test('没有正文标签时对照原文定位后加的任意内容，已写入楼层的总结仍留在手机下面', () => {
    const prose = el('p', '明天就出发。');
    const tail = el('div', '一段任意的文字。');
    const root = el('div', prose, tail);
    assert.equal(storyBoundary(root, null, '明天就出发。<!--JJPHONE {}-->').node, tail);
    const summary = el('p', '【总结】\n这里是本轮的总结。');
    assert.equal(
        storyBoundary(el('div', prose, summary), null, '明天就出发。\n【总结】\n这里是本轮的总结。').node,
        summary,
    );
});

test('无标记时允许陌生组件在文末和文中出现，连续普通段落留在一起', () => {
    const tail = el('div.my-own', el('button', '展开'));
    const root = el('div', el('p', '开头。'), el('custom-widget', '内容'), el('p', '正文结尾。'), tail);
    assert.equal(storyBoundary(root).node, tail);
    assert.equal(storyBoundary(el('div', el('p', '开头。'), el('div.paragraph', '还在写正文。'))), undefined);
});

test('正文和附言美化后同属一段纯文本，分割后再次定位时仍在同一处', () => {
    const last = '他把文件合上。';
    const raw = '<content>' + last + '</content>\n没有标题的附加内容';
    const root = el('div', last + '\n没有标题的附加内容');
    assert.equal(storyBoundary(root, null, raw).offset, last.length);
    const host = el('div');
    const split = el('div', last, host, '\n没有标题的附加内容');
    assert.equal(storyBoundary(split, host, raw).node, split.childNodes[2]);
});

const gallery = (description = '镜头里的场景') =>
    el(
        'div.sdg-slot',
        el('div.sdg-slot-body', el('div.sdg-bar', '查看图片', el('button', '重画')), el('div.sdg-imgbox', el('img'))),
        el('div.sdg-tag', description),
    );

test('画室提示词重复末句时，先找可见正文，不能定位到图片栏内部或之后', () => {
    const ending = '她推开了车站的玻璃门。';
    const pictures = el('p', gallery(ending));
    const root = el('div', el('p', '她推开了', el('b', '车站的玻璃门。')), pictures, el('footer', '结束'));
    assert.equal(storyBoundary(root, null, ending).node, pictures);
});

test('不同正文容器里的文末图片栏留在手机下方，支持短对白、同段换行和多图', () => {
    for (const name of ['main', 'content', 'div.story-body', 'section.narrative']) {
        const pictures = el('section', el('p', gallery()), gallery());
        const host = el('div');
        const wrapper = el(name, el('p', '清晨。', el('q', '嗯。')), host, pictures);
        const root = el('div', wrapper, el('details', '摘要'));
        assert.equal(storyBoundary(root, host).node, pictures);
        const br = el('br');
        const line = el('p', el('span', '最后一班车开走了。'), br, gallery());
        assert.equal(storyBoundary(el('div', el(name, line))).node, br);
    }
});

test('文中插图后继续写正文时，结尾随新内容移动，只在最后一组图片前放手机', () => {
    const host = el('div');
    const next = el('aside', '附注');
    const final = el('p', gallery());
    const prose = [el('p', '雨落了下来。'), host, gallery(), el('p', '她撑开伞。')];
    assert.equal(storyBoundary(el('div', el('story', ...prose), next), host).node, next);
    const root = el('div', el('story', ...prose, final), next);
    assert.equal(storyBoundary(root, host).node, final);
});

test('隐藏图注和样式隐藏的附加文字不会把手机挤到整楼末尾', () => {
    const slot = gallery();
    const info = el('span', '扩展内部信息');
    info.style = { display: 'none' };
    const root = el('div', el('main', el('p', '走吧。'), slot, el('div.sdg-tag', '隐藏图片描述'), info));
    assert.equal(storyBoundary(root).node, slot);
    const last = '他把旧照片收了起来。';
    const duplicate = el('span', last);
    duplicate.style = { display: 'none' };
    const plain = el('div', el('p', last), slot, duplicate, el('aside', '下一步'));
    assert.equal(storyBoundary(plain, null, last).node, slot);
});

test('状态栏内部的 main、正文样式和末句副本不能接管正文位置', () => {
    const last = '她把灯关了。';
    for (const wrap of ['main', 'div.story-body', 'p']) {
        const status = el('div.status-bar', el(wrap, last));
        const root = el('div', el('p', last), status, el('footer', '小结'));
        assert.equal(storyBoundary(root, null, '<content>' + last + '</content>')?.node, status);
    }
});

test('美化把正文和状态卡一起包进 main 时，按原文结束位置分隔', () => {
    for (const source of [
        '<content>回去吧。</content>\n<StatusPlaceHolderImpl/>',
        '回去吧。\n<StatusPlaceHolderImpl/>\n<UpdateVariable>场景变化</UpdateVariable>',
        '<details>思考</details>\n回去吧。\n<StatusPlaceHolderImpl/>',
        '回去吧。\n<status_bar>心情：愉快。</status_bar>',
    ]) {
        const status = el('section.moon', el('p', '浮生若梦'), el('p', '心情：愉快。'));
        const root = el('div', el('main', el('p', '回去吧。'), status));
        assert.equal(storyBoundary(root, null, source)?.node, status);
    }
});

test('容器内独立的状态标题和角色状态组件后面还有其他文字时，不再越过状态栏', () => {
    for (const status of [el('p', el('strong', '【状态栏】')), el('div.statusBarContainer', '晴天')]) {
        const root = el('div', el('main', el('p', '她离开了。'), status, el('p', '今天心情不错。')));
        assert.equal(storyBoundary(root)?.node, status);
    }
});

test('同一段有新正文时不被旧末句截断，顶部状态和文中折叠块保持原位', () => {
    const status = el('section.status', '时间 20:00');
    const story = el(
        'main',
        el('div.status', '白天'),
        el('p', '出发去车站。'),
        el('details', '路上'),
        el('p', '终于赶上了。'),
        status,
    );
    const root = el('div', story);
    assert.equal(storyBoundary(root, null, '出发去车站。')?.node, status);
});

test('无正文标签时，主题给整楼套的 main 不会遮掉原文末句', () => {
    const custom = el('section.moon', el('p', '浮生若梦'), el('p', '她今天心情很好。'));
    const root = el('div', el('main', el('p', '他收好了雨伞。'), custom));
    assert.equal(storyBoundary(root, null, '他收好了雨伞。')?.node, custom);
});

test('前置状态卡和正文里的状态栏对白不会抢走文末位置', () => {
    const tail = el('div.status', '夜');
    const line = el('p', '她看了看', el('strong', '状态栏'), '上的时间。');
    const root = el('div', el('main', el('div.status', '白天'), line, tail));
    assert.equal(storyBoundary(root, null, '<status>白天</status>\n她看了看状态栏上的时间。')?.node, tail);
});

test('正文分段、跨样式的微信、重复手机动作和换行不落进思考或状态栏', () => {
    const first = el('p','他点开',el('em','微信'),'消息。');
    const middle = el('br');
    const last = el('p','他点开微信消息。');
    const body = el('div',el('details','他点开微信消息。'),first,
        el('p','他发了条朋友圈。',middle,'他查看短信。\n他收起了手机。'),last,
        el('div.status-bar','他发了条朋友圈。'));
    const lines = paragraphs(body);
    assert.equal(lines.length,5);
    const used = new Set();
    const locate = (anchor) => {
        const line = sceneLine(lines,{anchor},used);
        used.add(line);
        return line;
    };
    assert.equal(locate('他点开微信消息').after,first);
    assert.equal(locate('他发了条朋友圈').after,middle);
    assert.equal(locate('他查看短信').offset,'他查看短信。\n'.length);
    assert.equal(locate('他点开微信消息').after,last);
});
