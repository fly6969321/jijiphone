import { uid } from './engine.js';
import { interactionEvents } from './moments.js';

export const socialDefault =
    '【本轮必须回应】{{char}}刚看到了{{user}}的这些公开互动，包括在别人帖子下的操作。请挑最近一件有意思的细节，结合人设和眼下的剧情接话。要能从回应中认出是哪件事。关注了谁、给哪条内容点赞、评论了什么都可以聊。不要只说看到了，不要逐条汇报，不预设吃醋，也不要虚构玩家发过私信。';
export function socialInstruction(p, round, mode, behavior) {
    if (!round?.active?.size) return '';
    const action =
        behavior ?? socialDefault.replace(/\{\{(char|user)\}\}/g, (_, key) => (key === 'char' ? p.main : p.me));
    if (mode === 'story')
        return (
            '\n' +
            action +
            '这次正文里让角色当面自然回应。若不在身旁或更适合发微信，就在本轮末尾附一条该角色的 JJPHONE msg 来信。两种方式选一种。'
        );
    return (
        '\n' +
        action +
        '把这句微信放在同一 JSON 对象顶层的 "socialReply" 字符串里。messages 继续回答玩家刚发的微信，别重复这句话。'
    );
}

export function momentResponses(p, round, data) {
    const result = [];
    if (!round?.refs.size || !data?.length) return result;
    const fallback = round.refs.size === 1 ? round.refs.keys().next().value : '';
    for (const item of data) {
        for (const event of interactionEvents(item, p.me, p.main, fallback)) {
            const post = round.refs.get(event.postRef);
            if (post && p.timeline.moments.has(post))
                result.push({ id: uid(), ...event, post, source: true, time: p.time() });
        }
    }
    return result;
}
