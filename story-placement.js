// Find the end of the rendered prose without changing the saved message.
// A status panel or a collapsed thought *above* the story is not its end.
const extraName =
    /(?:^|[\s_-])(?:status(?:bar|panel|card|block|box|info|placeholderimpl)?|summary|theat(?:er|re)|sidebar|choices?|options?|postscript|footer|ooc)(?:$|[\s_-])|状态栏|状态面板|小剧场|本轮总结|剧情总结/i;
const storyName = /^(?:content|maintext|storybody|storytext|narrative|正文)$/i;
const skip = 'script,style,template,noscript,[hidden],[aria-hidden="true"],.mes_reasoning';
const extra = 'details,summary,iframe,pre,footer,[data-status],[data-status-bar]';
// Match headings at the start of a line, not dialogue mentioning a panel.
const heading =
    /(?:^|\n)[\p{Extended_Pictographic}\uFE0F#*=_<>·|【「〔〖《\[（(▌▶▼◆◇✦—\-\t 　]*(?:(?:角色|人物|当前|主角|个人|世界|场景|综合|实时)?状态(?:栏|面板|信息|卡)|小剧场|番外(?:篇|小剧场)?|(?:剧情|本轮|本次|本楼|阶段|前情|情节|故事)?(?:小结|总结|摘要|回顾)|(?:后续|行动|剧情|下一步)?选项|status(?:[ _-]?(?:bar|panel))?|summary|theat(?:er|re))(?=$|[\s|：:【】」〕〗》\]）)\/<>=*_·\-])/iu;

function isExtra(node) {
    if (
        node.matches(extra) ||
        extraName.test([node.localName, node.id, node.getAttribute('class')].join(' '))
    )
        return true;
    if (!node.matches('div,section,article,table') || !node.childElementCount) return false;
    // Some status cards have only unlabelled wrappers around a time grid.
    const header = node.textContent.slice(0, 180).replace(/\s/g, '');
    return /^(?:[^。！？“”]{0,32}time[·._|/-]*data)?(?:季节.{0,5})?日期.{0,20}星期.{0,5}时间/i.test(header);
}

// Keep a heading's surrounding wrapper and any preceding divider together.
function beforeBlock(node, root, host) {
    while (node !== root) {
        let sibling = node.previousSibling;
        while (sibling) {
            if (
                sibling === host ||
                sibling.nodeType === 8 ||
                sibling.matches?.(skip) ||
                (sibling.nodeType === 3 && !sibling.data.trim())
            ) {
                sibling = sibling.previousSibling;
            } else if (sibling.matches?.('br,hr')) {
                node = sibling;
                sibling = sibling.previousSibling;
            } else return node;
        }
        if (node.parentNode === root) return node;
        node = node.parentNode;
    }
}

// Usually the boundary is between elements. Some themes instead output the
// whole message in a single pre-wrapped text node, hence the optional offset.
export function storyBoundary(root, host) {
    let prose = false;
    let ended = false;
    function scan(parent) {
        for (const node of parent.childNodes) {
            if (node === host || node.nodeType === 8) continue;
            if (node.nodeType === 3) {
                const text = node.data;
                if (!text.trim()) continue;
                const label = heading.exec(text);
                if (!ended && label && text.slice(0, label.index).trim())
                    return { node, offset: label.index };
                if (ended || (prose && label)) {
                    const start = beforeBlock(node, root, host);
                    // Bold words in the middle of a sentence aren't headings.
                    if (
                        !ended &&
                        start.parentNode.localName === 'p' &&
                        start.previousSibling &&
                        !start.matches?.('br,hr')
                    )
                        continue;
                    return { node: start };
                }
                if (!label && /[\p{L}\p{N}]/u.test(text)) prose = true;
                continue;
            }
            if (node.nodeType !== 1 || node.matches(skip)) continue;
            if (node.matches('br,hr')) continue;
            const story =
                storyName.test(node.localName) ||
                node.matches('[data-story-body],.story-body,.main-text,.story-content');
            if (ended || (!story && isExtra(node))) {
                if (prose) return { node: beforeBlock(node, root, host) };
                continue;
            }
            const boundary = scan(node);
            if (boundary) return boundary;
            if (story && prose) ended = true;
        }
    }
    return scan(root);
}
