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

// Also used on hosts without World Info hooks and with the old merged entry.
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
