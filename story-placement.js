// Find the end of the rendered prose without changing the saved message.
// A status panel or a collapsed thought *above* the story is not its end.
const extraName =
    /(?:^|[\s_-])(?:status(?:bar|panel|card|block|box|info|placeholderimpl)?|summary|theat(?:er|re)|sidebar|choices?|options?|postscript|footer|ooc)(?:$|[\s_-])|状态栏|状态面板|小剧场|本轮总结|剧情总结/i;
const storyName = /^(?:content|main_?text|storybody|storytext|story|narrative|正文)$/i;
const skip = 'script,style,template,noscript,[hidden],[aria-hidden="true"],.mes_reasoning,.sdg-tag';
const ignored = (node) => node.style?.display === 'none' || node.matches?.(skip);
const artwork = '.sdg-slot,.sdg-bar,.sdg-imgbox,.sdg-orphan';
// A separate control or media block at the end may
// follow the last paragraph. Later prose cancels this tentative boundary.
const panel = 'aside,figure,form,nav,button,table,video,audio,canvas,img,[role="button"],' + artwork;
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
                ignored(sibling) ||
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

// Prefer the story itself. A theme may keep the wrapper, or strip it and
// render just its text. In the latter case match the end of the source
// against the visible text, even when inline formatting splits a sentence.
const storySelector =
    '[data-story-body],.story-body,.main-text,.story-content,.story-text,.narrative,.maintext,main';
const compact = (s) => s.replace(/[^\p{L}\p{N}]/gu, '');
function sourceEnding(source) {
    if (!source) return;
    const raw = source.replace(/<!--[\s\S]*?-->/g, '');
    const marked = Array.from(
        raw.matchAll(
            /<(content|maintext|main_text|storybody|storytext|story|narrative|正文|main)(?=[\s>])[^>]*>([\s\S]*?)<\/\1\s*>/gi,
        ),
    ).at(-1);
    // An unmarked floor may contain both the prose and the extras in
    // its source. Do not anchor to the last word of a summary or a widget.
    if (
        !marked &&
        (heading.test(raw) || /<(?:div|section|aside|details|pre|iframe|table|footer)\b|```/i.test(raw))
    )
        return;
    const body = (marked?.[2] ?? raw).replace(/<[^>]+>/g, '').trim();
    const tail = compact(body.slice(body.lastIndexOf('\n') + 1)).slice(-48);
    if (tail && (marked || tail.length >= 4)) return { tail, marked: !!marked };
}

function anchoredBoundary(root, host, source) {
    const ending = sourceEnding(source);
    let wrapper,
        last,
        recent = '';
    function visit(parent) {
        for (const node of parent.childNodes) {
            if (node === host) continue;
            if (node.nodeType === 3 && ending) {
                const lines = ending.marked ? node.data.split('\n') : [node.data];
                let offset = -1;
                for (const line of lines) {
                    offset += line.length + 1;
                    const part = compact(line);
                    if (!part) continue;
                    recent = (recent + part).slice(-ending.tail.length);
                    if (recent === ending.tail) {
                        last = { node, offset: offset < node.data.length ? offset : undefined };
                    } else if (
                        !ending.marked &&
                        last &&
                        parent.localName === 'p' &&
                        (parent.parentNode === last.node.parentNode ||
                            parent.parentNode === last.node.parentNode.parentNode)
                    ) {
                        // A new paragraph in the live view can be ahead of a
                        // still-streaming unmarked source.
                        last = undefined;
                    }
                }
            }
            // A gallery can repeat the last sentence in its hidden prompt.
            // Neither its controls nor its metadata are story text.
            if (node.nodeType !== 1 || ignored(node) || node.matches(artwork)) continue;
            if (storyName.test(node.localName) || node.matches(storySelector)) {
                if (node.textContent.trim()) wrapper = node;
            } else if (!node.matches('pre,code,textarea')) visit(node);
        }
    }
    visit(root);
    if (wrapper) return { wrapper };
    if (!last) return;
    const end = last.offset ? last : afterStory(last.node, root, host);
    if (end || ending.marked) return { end };
}

function afterStory(node, root, host) {
    for (; node && node !== root; node = node.parentNode) {
        for (let next = node.nextSibling; next; next = next.nextSibling) {
            if (next === host || next.nodeType === 8 || ignored(next)) continue;
            if (next.nodeType === 3 && !/[\p{L}\p{N}]/u.test(next.data)) continue;
            return { node: next };
        }
    }
}

// Usually the boundary is between elements. Some themes instead output the
// whole message in a single pre-wrapped text node, hence the optional offset.
export function storyBoundary(root, host, source) {
    const anchor = anchoredBoundary(root, host, source);
    if (anchor && !anchor.wrapper) return anchor.end;
    // Some themes put the gallery inside the story wrapper. Keep looking
    // past each embedded panel until we know whether more prose follows.
    const wrapper = anchor?.wrapper;
    const scope = wrapper || root;
    let prose = false;
    let trailing;
    const boundaryAt = (node) => trailing || { node: beforeBlock(node, scope, host) };
    function scan(parent) {
        for (const node of parent.childNodes) {
            if (node === host || node.nodeType === 8) continue;
            if (node.nodeType === 3) {
                const text = node.data;
                if (!text.trim()) continue;
                const label = !wrapper && heading.exec(text);
                if (label && text.slice(0, label.index).trim()) return { node, offset: label.index };
                if (prose && label) {
                    const start = beforeBlock(node, scope, host);
                    // Bold words in the middle of a sentence aren't headings.
                    if (
                        start.parentNode.localName === 'p' &&
                        start.previousSibling &&
                        !start.matches?.('br,hr')
                    )
                        continue;
                    return trailing || { node: start };
                }
                if (!label && /[\p{L}\p{N}]/u.test(text)) {
                    prose = true;
                    trailing = undefined;
                }
                continue;
            }
            if (node.nodeType !== 1 || ignored(node)) continue;
            if (node.matches('br,hr')) continue;
            if (isExtra(node)) {
                if (prose && !wrapper) return boundaryAt(node);
                if (prose) trailing = boundaryAt(node);
                continue;
            }
            // A paragraph followed by a separate custom widget need not
            // have a recognisable title or a specific extension class.
            const widget =
                !wrapper &&
                prose &&
                node.matches('div,section,article') &&
                (node.id || node.getAttribute('class') || node.childElementCount) &&
                !node.querySelector?.('p,' + artwork) &&
                !/[。！？…][”」』]?\s*$/u.test(node.textContent);
            if (widget || node.matches(panel) || (!wrapper && node.localName.includes('-'))) {
                if (prose) trailing = boundaryAt(node);
                continue;
            }
            const boundary = scan(node);
            if (boundary) return boundary;
        }
    }
    return scan(scope) || trailing || (wrapper ? afterStory(wrapper, root, host) : undefined);
}
