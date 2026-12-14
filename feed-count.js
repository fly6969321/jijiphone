import { template, rule } from './prompt-book.js';

export const defaultFeedCount = 6;

// Match a post-count instruction in the saved template, before inserting names,
// search terms or examples from the story. Never infer a batch from comment counts.
const quantity =
    /(?<![\d０-９.])([\d０-９]{1,2})(?:[ \t]*[-－—–~～至到][ \t]*([\d０-９]{1,2}))?(?![\d０-９.])(?:[ \t]*(\{\{\s*count\s*\}\}))?(?:[ \t]*([条篇则个]))?/gi;
const postNoun = /^(?:不同的?|全新|新的?|完整的?|原创的?|小红书|推荐的?)*(?:帖子|贴子|笔记|动态|微博|博文|帖)/;
const instruction =
    /(?:生成|推荐|输出|返回|写出?|刷新|每次|每批|每轮|条数|篇数|数量|共计?)(?:恰好|正好|随机|约|为|是|[：:\s])*$/;
function directive(text) {
    for (const match of text.matchAll(quantity)) {
        const [raw, lo, hi, slot, unit] = match;
        const start = match.index,
            end = start + raw.length;
        const before = text.slice(Math.max(0, start - 24), start);
        const after = text.slice(end, end + 24).trimStart();
        const post = postNoun.test(after);
        const explicit = instruction.test(before);
        if (!explicit && !slot && !/(?:^|[。！？\n])\s*$/.test(before)) continue;
        if (!post && !(explicit && unit && /^(?:[，,、。！!；;：:]|$)/.test(after))) continue;
        if (!slot && !unit && !explicit) continue;
        const min = Number(lo.normalize('NFKC')),
            max = Number((hi || lo).normalize('NFKC'));
        if (min && max >= min) return { min, max, start, end, unit: unit || (post ? '条' : '') };
    }
}

export function feedGoal(p, app, query = '', topic = '') {
    const keys = [
        ...(topic ? ['weiboTopic'] : []),
        ...(!query && !topic ? [app + 'Random'] : []),
        query ? app + 'Search' : app,
        app + 'Style',
        app + 'Format',
    ];
    for (const key of keys) {
        const goal = directive(template(p, key));
        if (goal) {
            const { min, max } = goal;
            return { min, max, label: min === max ? String(min) : min + '-' + max };
        }
    }
    const min = defaultFeedCount,
        max = topic ? min : 8;
    return { min, max, label: min === max ? String(min) : min + '-' + max };
}

// Normalize the saved "6-8{{count}}帖子" form once. All sections of this
// request share a single randomly selected count. Never change the editor text.
export function feedRule(p, key, vars) {
    let text = template(p, key);
    const target = directive(text);
    if (target) text = text.slice(0, target.start) + '{{count}}' + target.unit + text.slice(target.end);
    return rule(p, key, vars, text);
}
