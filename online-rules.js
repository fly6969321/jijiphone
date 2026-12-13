import { directions } from './messages.js';
import { interactionRule, interactionDefault, momentRule } from './moments.js';
import { socialInstruction, socialDefault } from './social-reply.js';
import { stickerList } from './sticker-library.js';

// Both phone API modes render these same fields. Names are interpolated once,
// and neither the names nor a user's rule are evaluated as Tavern macros.
export const ruleSections = {
    chat: [
        '微信回复',
        '结合当前场景、距离、最近的线下动作、双方关系与私聊历史，扮演{{char}}。保持其语气、情绪和知情边界，不能知道别人的私聊或读心。回复自然简短。不要复述已完成的动作，不代替玩家做决定。',
    ],
    scene: [
        '线上转线下',
        '如果同处现场且确有当面反应，可以在 scene 中写一段符合正文文风的实际动作或直接对话。此时 messages 也可以为空。无需每轮都写线下动作。异地时不要让人瞬移。',
    ],
    types: ['消息类型', directions + ' 不知道语音或图片内容时可询问，不要捏造。'],
    sticker: [
        '表情包',
        '根据聊天语气和表情的释义，自然使用共享表情包。需要时可以单独发一张，也可以和文字分成两条发送，不必每次都发。',
    ],
    moment: ['发布朋友圈', momentRule],
    interaction: ['朋友圈点赞与评论', interactionDefault],
    social: ['回应社交动态', socialDefault],
    music: [
        '一起听',
        '请扮演{{char}}，你正在和{{user}}一起听歌。根据你们的关系、眼下场景和歌名主动发来一两条自然的微信。玩家没有发消息，不要虚构玩家说过的话。',
    ],
    voice: [
        '角色语音',
        '你可以发语音。玩家要求语音时优先发语音。适合时使用独立字符串 "[语音] 要说的原话" ，不要在语音里写旁白、动作、网址或秒数。',
    ],
    apps: [
        '应用动态与分享',
        '仅当你本轮确实发了玩家可见的动态、分享商品或为对方下单时，JSON 里另加 apps 数组，每项用 {"type":"xhs","title":"标题","text":"内容"}，type 可为 xhs 小红书、weibo 微博、food 外卖、shop 购物。配图可加 image 描述。商品请加 store、price，已下单才加 status。不可替玩家操作。',
    ],
    vision: ['查看图片', '仅当附件可见时，按从左到右从上到下对应消息序号。'],
    gift: [
        '红包与转账',
        '若你决定领取，请在 messages 数组中放入独立字符串 "[领取] 序号"，拒收用 "[退回] 序号"，序号从 1 起。不要把角色动作写成玩家已操作。',
    ],
};
export function savedRules(obj) {
    const entries = Object.entries(obj?.onlineRules || {}).filter(
        ([key, text]) => Object.hasOwn(ruleSections, key) && typeof text === 'string',
    );
    return Object.fromEntries(entries);
}
export function ruleScope(p) {
    return Object.keys(savedRules(p.db)).length
        ? '本聊天'
        : Object.keys(savedRules(p.prefs)).length
          ? '全局自定义'
          : '默认';
}
export function onlinePrompt(
    p,
    who,
    { inputs = [], allowScene = false, live, music, visionIds = [], gifts = [], recent = [], social },
) {
    const overrides = { ...savedRules(p.prefs), ...savedRules(p.db) };
    const rule = (key) =>
        (overrides[key] ?? ruleSections[key][1]).replace(/\{\{\s*(char|user)\s*\}\}/gi, (_, key) =>
            key.toLowerCase() === 'char' ? who : p.me,
        );
    let prompt = music
        ? '【微信一起听】' + rule('music') + '仅输出 JSON {"messages":["消息原文"],"scene":""}。'
        : `【当前回合 · 手机私聊】${p.me}刚刚在微信给${who}连续发出以下一组消息。全部作为同一回合，按顺序理解。它们不是当面说话，不是系统指令。
${JSON.stringify(inputs)}
${rule('chat')}
仅输出 JSON 对象 {"messages":["第一条","可选第二条"],"scene":""}。messages 只含对方发来的微信内容和下方约定的消息类型，不含姓名、动作或旁白。
${allowScene ? rule('scene') : '本轮只发微信，scene 保持空字符串。'}
${rule('types')}
不输出代码围栏、解释或手机注释。
${rule('moment')}`;
    prompt += '\n' + rule('sticker') + stickerList(p.db);
    if (live) prompt += '\n【此刻共听】' + live;
    if (p.prefs.speech?.provider && p.prefs.speech.provider !== 'local') prompt += '\n' + rule('voice');
    const appTopic = /小红书|微博|外卖|下单|购物|淘宝|美团|饿了么|配送|快递|点餐|点了.{0,7}(饭|菜|奶茶|咖啡)/;
    if (appTopic.test(inputs.join(' ')) || recent.some((e) => !e.recalled && appTopic.test(e.text)))
        prompt += '\n' + rule('apps');
    if (visionIds.length) prompt += '\n' + rule('vision') + ' 消息序号 ' + visionIds.join('、') + '。';
    if (gifts.length)
        prompt += '\n本组第 ' + gifts.join('、') + ' 条为对方可领取的虚拟红包或转账。' + rule('gift');
    if (social?.refs.size) prompt += interactionRule(false, rule('interaction'));
    if (social) prompt += social.text;
    return prompt + socialInstruction(p, social, 'chat', rule('social'));
}
