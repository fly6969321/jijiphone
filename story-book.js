// Mark only our own World Info entries. Other books may mention the phone
// or use HTML comments too. Keep them and the user's global WI scan intact.
export const bookHeader = (name) => '【咕叽Phone·正文｜' + name + '】';
export const bookEnd = '【/咕叽Phone】';
export const hasStoryBook = (s) => s.includes(bookHeader('手机事件总则')) && s.includes(bookEnd);
export const stripStoryBook = (s) => s.replace(/【咕叽Phone·正文｜[^】\n]+】[\s\S]*?【\/咕叽Phone】/g, '');

// The generator and live supplements refer to the same group names.
export const groups = {
    rules: '手机事件总则',
    wechat: '微信互动｜私聊与朋友圈',
    chats: '微信群与旁观微信',
    inbox: '短信、电话与邮件',
    weibo: '微博与热搜',
    xhs: '小红书',
    discussion: '论坛与豆瓣',
    orders: '外卖与购物',
    other: '音乐、通知与其他屏幕',
    stickers: '微信表情包库',
};

export const groupIntro = '微信群用 group，写 title、from、text、member。旁观群聊时，在这段对话的第一条消息中用 members 数组写出已知群成员。旁观私聊用 screen，app 填微信，title 填联系人。';
export const deviceGroupRule = '每条都加 "device":"char"，member 填 false。在这段群聊的第一条消息中，用 members 数组列出已知群成员，包括这次没说话的人。沿用原来的称呼，不虚构成员。按发言顺序连续写。';
export const stickerIntro = '微信私聊用 msg，照片用 photo，朋友圈用 moment。都写 from、text。表情包用 sticker，写 from、intent、fallback。';
export const stickerRule = '按语气主动发表情包或动图时，单独写一条 sticker。intent 写情绪、动作等关键词，fallback 写没匹配到图时要发的原话或 emoji。插件本地选图，不写图名和链接。';
export const stickerExample = { type: 'sticker', from: '{{char}}', intent: '委屈、撒娇、求抱抱', fallback: '抱抱我嘛' };

// Upgrade only our old shipped sentences in the prompt being sent. Never
// change saved World Info, activation settings or custom text.
export function localStoryRules(s) {
    if (!s.includes('【咕叽Phone·正文｜')) return s;
    return s.replace(/【咕叽Phone·正文｜[^】\n]+】[\s\S]*?【\/咕叽Phone】/g, block => block
        .replace('微信群用 group，写 title、from、text、member。旁观私聊用 screen，app 填微信，title 填联系人。', groupIntro)
        .replace('每条都加 "device":"char"，member 填 false。群聊按发言顺序连续写。', deviceGroupRule)
        .replace('微信私聊用 msg，照片用 photo，表情包用 sticker，朋友圈用 moment。都写 from、text。', stickerIntro)
        .replace('本轮附有表情库时，按语气选图，单独发一条 sticker。没有可选表情时自然回文字或 emoji，不编名称。', stickerRule)
        .replace('看本轮【当前微信表情库】，里面有咕叽和我的表情。每项第一个值是名称，第二个值是释义。没有释义时按名称理解。', stickerRule)
        .replace('可以按聊天语气主动发表情包。挑一张符合当下情绪的，type 填 sticker，text 只照抄名称，保留原有符号和数字。', '可以按聊天语气主动发表情包。')
        .replace(/例如库里有「贴贴」，而[^\n]*?这时想撒娇，可以这样发。库里没有合适的就自然回话，不编名称。/g, '想撒娇时可以这样发。')
        .replace(/从本轮【当前微信表情库】里挑符合[^\n]*?语气的图。每项第一个值是名称，第二个值是可选释义。/g, '表情包按本轮语气在本地匹配。')
        .replace('静态和动态表情都用 sticker。text 只照抄名称，保留符号与数字。不要写释义、图片地址或文件名。', '静态和动态表情都用 sticker，写 intent 和 fallback。')
        .replace('表情包单独占一个气泡，配字另发 msg。没有合适的就自然回话。下面的例子只在库里有「贴贴」时适用。', '表情包单独占一个气泡，配字另发 msg。')
        .replace('"text":"贴贴","anchor":"他挑了张撒娇的表情包"', '"intent":"委屈、撒娇、求抱抱","fallback":"抱抱我嘛","anchor":"他挑了张撒娇的表情包"'));
}

// Retain the existing export for integrations which still use this name.
export { localStoryRules as localStickerRules };

// Also used to show an extra example on hosts without World Info hooks.
// Keep these as plain, editable keywords in the exported book.
export const stickerKeywords = [
    '表情包', '表情动图', '动态表情', '动图表情', '表情图', '表情贴纸', '表情贴图',
    '微信表情', '表情库', '斗图', 'GIF表情', '表情GIF', '[表情]',
    '发表情', '发个表情', '发张表情', '发一个表情', '发一张表情', '发了个表情', '发了张表情',
    '发了一个表情', '发了一张表情', '发来表情', '发来一个表情', '发来一张表情',
    '回个表情', '回了个表情', '回一个表情', '回了一个表情', '甩个表情', '甩张表情', '丢个表情',
    '发动图', '发张动图', '发个动图', '发一张动图', '发了张动图', '发了一张动图',
    '发来一张动图', '回张动图', '回了张动图', '甩张动图', '甩了张动图',
];
const stickerTerms = stickerKeywords.map(word => word.toLowerCase());
export function hasStickerCue(text) {
    if (!text || typeof text !== 'string') return false;
    const line = text.toLowerCase();
    return stickerTerms.some(word => line.includes(word));
}
