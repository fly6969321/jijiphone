// Run with Node to regenerate the SillyTavern World Info import.
import { writeFileSync } from 'node:fs';
import { bookHeader, bookEnd } from './story-book.js';
import { storyEvents, coreStoryKeys, optionalStoryKeys, bookExamples } from './story-formats.js';
import { triggers } from './prompt-topics.js';

const entries = {};
function add(name, body, keys = []) {
    const uid = Object.keys(entries).length;
    entries[uid] = {
        uid, key: keys, keysecondary: [], comment: String(uid + 1).padStart(2, '0') + ' · ' + name,
        content: [bookHeader(name), body, bookEnd].join('\n'),
        constant: !keys.length, vectorized: false, selective: true, selectiveLogic: 0,
        addMemo: true, order: keys.length ? 650 + uid : 900 + uid, position: 4,
        disable: false, excludeRecursion: true, preventRecursion: true, delayUntilRecursion: false,
        probability: 100, useProbability: true, depth: 1, role: 0, scanDepth: 3, matchWholeWords: false,
        caseSensitive: false, useGroupScoring: false, group: '', groupOverride: false, groupWeight: 100,
        sticky: null, cooldown: null, delay: null, automationId: '', displayIndex: uid,
        triggers: ['normal', 'continue', 'swipe', 'regenerate'], ignoreBudget: false,
    };
}

const rules = [
    '只在写故事正文时使用。{{char}}是当前角色，{{user}}是玩家。先写当前情节中的动作和反应。确有收发、发布、查看到具体画面或状态变化时，在该事件对应的正文段落结束后，立刻另起一行写隐藏注释，空一行再接后续剧情。先后发生的手机事件分段写，各自就地插入。禁止集中堆到文末、状态栏、总结、折叠栏或思考区。按本书示例使用 JJPHONE 隐藏注释，每条只放一个合法 JSON 对象。每条单独成行，不加代码框、HTML 页面、说明或段落名。只用半角双引号，正文换行在 JSON 内写成 \\n，字符串内禁用注释结束符。示例只示范字段，不复用示例人物、内容、数字或占位词。',
    '无手机事件就完全省略。提议、打算、回忆、草稿、单纯提到应用均不触发。若剧情明确展示一页内容，直接写足屏幕上看得见的部分，不能只写“有一条消息”。同一事件只写一次。正文不复述整屏原文，续写和重抽只按当前分支处理。',
    '每幕首条加 anchor，逐字摘抄前一段连续 4 至 20 个字，选能唯一定位的短句。一屏内连续气泡紧挨着写，沿用相同 anchor 或省略后续 anchor。切应用、换人、换场景或隔段再看时，另起正文段，换新的 anchor。time 写剧情时间 HH:mm，不明则省略。from 恒为真实发件人、发布者或下单人，可写“角色”或“用户”。to 是收件人。只浏览填 "notify":false。仅按真实知情范围行动，旁观者不自动知情，不替玩家发言、付款、收款、加好友或操作账号。',
    '先判断画面属于谁。只展示角色自己的屏幕时，每条加 "device":"char"，包括后续群消息、回复、订单更新。它们只供旁观。玩家收到或看到的内容省略 device。角色给玩家发微信、转发卡片、发布玩家可见的朋友圈也省略 device。不要用 owner、borrow 或 return。私聊、账单、未公开行程不变成公开消息。',
    '玩家收到的微信用 msg，语音用 msg 配 [语音 3秒] 前缀，照片用 photo。可见朋友圈用 moment，写 from、text、可选 image、likes 姓名数组及 comments 留言数组。好友申请用 friendRequest。其余按应用选择 type。微博 weibo、小红书 xhs 写 from、title、text、comments。热搜 hot 写 titles。论坛 forum 和豆瓣 douban 写 board、title、from、text、comments。短信 sms、邮件 mail、电话 call、群聊 group 写实际收发，邮件和群聊带 title。外卖 food、购物 shop 写 store、title、price，成交才带 status。其他界面用 screen，填 app、title、text。comments 每项含 from 和 text，可加 replyTo 和 likes。纯浏览不增加点赞、回复、关注或下单。未匹配到专用格式时也必须按上述字段就地写注释。',
].join('\n');
add('手机事件总则', rules + '\n' + [
    '位置示例（仅示范段落归属，不照搬）：',
    '他翻了翻短信，在日历上圈了一个日期。',
    ...examples('inlineSms'),
    '',
    '走到车站时，他给你发来一条微信。',
    ...examples('inlineChat'),
    '',
    '车门打开，他把手机收进口袋。',
].join('\n'));

const extra = {
    storyMessage: '角色和玩家之间的微信沿用原私聊。已在手机发送或已随正文提交的玩家消息不再抄一次。角色同别人的聊天只作旁观，用 screen。不要在正文回复中输出线上接口的 messages、scene 对象。',
    storyFriend: '验证通过与新发申请分开。已有待验证申请时等玩家操作，不用注释替玩家同意。',
    storyVoice: '语音气泡与普通文字分开，不在原话里添加动作和配音说明。',
    storyPhoto: '具体写拍摄视角、光线、场景，人物的穿着、动作和表情。只描述实际入镜的内容。',
    storyTransfer: '若玩家之前的款项已有编号，对方此刻才处理则单写 receipt。target 照抄本轮待处理清单里的完整编号，op 用 accept 或 refund。不得编编号。',
    storyGroup: '玩家微信里的旁观群省略 device，member 为 false。若镜头只给角色自己的群聊，每条加 device，角色本人发言时 from 填“角色”。保留群聊不同人的节奏，不把群发言当作私信。',
    storyMomentPost: '玩家可见的新朋友圈进原有互动页，likes 是姓名数组。仅在角色手机上看到、玩家无权看的旧动态用 screen，app 填“朋友圈”。',
    storyInteractionFormat: '必须有本轮提供的 P 编号。回复玩家在他人帖子上的留言时，replyTo 填玩家姓名，不能为没有权限的人补评论。',
    storySms: '角色屏幕上，收到的短信只填真实来源，发出的短信写 from 为“角色”、to 为对应联系人。同一会话双方每条都写 device。短信验证码只用剧情内虚构信息。',
    storyMail: '收件箱预览不能补写没有打开的附件内容。files 最多四个纯文件名。多段正文用 \\n 换行。仅角色收发时加 device。',
    storyCall: 'text 可写来电、未接、已拒接或通话时长。仅旁观通话记录也可以用 screen。拨出时 from 写“角色”或“用户”，title 写“拨给某人”，text 写实际状态。电话与微信语音分开。',
    storyNotice: 'app 填日历、提醒事项、备忘录、闹钟、天气等实际名称。只记录当前可见的标题和内容，不借通知改动剧情时间。',
    storyMusic: '普通 music 记录进入最近听过。只展示角色听歌页面时加 device。不要假设开启共听。',
    storyWeibo: '只写能公开的事，官号、目击者和围观者的依据与口吻有别。转发数用 reposts，关联热搜可写 topic。完整信息流可按剧情写六条以上独立博文，单篇详情只写这一篇。',
    storyHot: 'titles 是从高到低的纯词条列表，每条 2 至 34 个字，不带排名、井号、热度值或链接。若真的点开某一条，再另写 weibo 并换 anchor。',
    storyXhs: '标题点出具体体验，正文补过程、价格、感受或取舍。多篇笔记各用一条注释，作者、话题、语气有差异。图文写可见画面，纯文字可加 "subject":"text"。commentCount 不少于可见评论数。',
    storyForum: '回复总数填 replies，浏览量用 views。comments 最多八条。replyTo 只能引用已出现的楼层。displayTime 可保留屏幕显示的日期时间。',
    storyDouban: '只显示当前讨论。replies 写回应总数，comments 最多八条。楼主和组员保留原昵称。引用用 quote 写原话，别把楼层号当成原话。',
    storyFood: '价格是元，最多两位小数。外卖可写规格 text，预计到达时刻 eta 或还需几分钟 minutes，骑手已知才写 rider。只看菜单不写 status。玩家可见的新订单不写 order，后续照抄记录里 order= 后的编号。角色自用订单每条带 device，可从首条起沿用同一剧情订单号。未送达不写已送达。',
    storyShop: '价格按元，text 写颜色、尺码、规格。状态可为待发货、已发货、运输中、已签收、退款中、已退款。玩家可见的新单不写 order，后续照抄已有编号。角色自用的订单每条带 device，编号保持一致。没有付款动作不生成购买记录。',
    storyForward: '转给玩家的内容省略 device、action 和 notify。不能把分享卡变成新的购买、收款或下单。分享歌曲用微信音乐消息。',
    storySocialFormat: '只展示剧情里已经出现的点赞或评论变化，不发起互动，不生成操作按钮。限已有的玩家原帖有确切新互动时。可见评论随原帖用 comments。浏览、收藏或看到热搜不产生互动。',
};
const keywords = {
    momentReply: ['朋友圈', '发圈', '评论区', '给我点赞', '回复了评论'],
    socialReply: ['微博评论', '小红书评论', '给我的帖子', '给我的笔记', '给我的微博'],
    food: ['订单', '配送中', '送达', '美团', '外卖', '点单'],
    shop: ['订单', '下单', '退款', '签收', '购物', '淘宝'],
    notice: ['提醒事项', '天气预报', '锁屏', '闹铃', '日程'],
    group: ['群聊', '项目群', '宿舍群', '排练群', '家族群', '群里'],
    forum: ['校园墙', '校内网', '帖子', '讨论串'],
    hot: ['热搜榜', '排行榜', '热搜'],
    xhs: ['种草笔记', '小红书', '避雷笔记'],
};
function examples(key) {
    return (bookExamples[key] || []).map((value) => '<!--JJPHONE ' + JSON.stringify(value) + '-->');
}
for (const key of [...coreStoryKeys, ...optionalStoryKeys]) {
    const [name, format, topic] = storyEvents[key];
    const keys = coreStoryKeys.includes(key) ? [] : [...new Set([
        ...(keywords[topic] || []), ...(triggers[topic] ? [triggers[topic].toString()] : []),
    ])];
    if (!coreStoryKeys.includes(key) && !keys.length) throw Error(key);
    const [instruction, ...sample] = format.split('\n');
    add(name, [instruction, extra[key], ...sample, ...examples(key)].filter(Boolean).join('\n'), keys);
}
add('其他屏幕与旁观', [
    '只看角色与他人的私聊、付款截图、相册、备忘录、地图导航、搜索记录、浏览器、朋友圈旧帖、视频简介时，可用 screen。app 是应用名称，title 为本页标题，text 只写可见的内容。屏幕里的原文不产生另一条实际的私聊、付款、好友关系或订单。已有专用应用格式时优先使用对应格式。',
    ...examples('screen'),
].join('\n'), ['他的手机', '她的手机', '手机屏幕', '手机界面', '手机里', '旁观', '聊天记录', '相册', '地图', '导航', '截屏', '截图', '搜索记录', '浏览器', '短视频', '旧帖']);
add('出行、取件和服务通知', [
    '剧情中确有叫车、行程变更、购票、到站、取件、缴费或支付提醒时，用 app 展示原通知。内容按剧情给出来源、标题、地点、时刻、金额或进度，只填当下看得到的部分。仅展示的通知不能发起真实交易。平台通知与已经给过的订单详情不重复。',
    ...examples('services'),
].join('\n'), ['打车', '叫车', '网约车', '滴滴', '上车点', '行程提醒', '登机', '检票', '到站', '车票', '航班', '取件码', '驿站', '支付通知', '扣款', '缴费', '支付宝', '银行通知']);
const text = JSON.stringify({ entries }, null, 2) + '\n';
writeFileSync(new URL('./咕叽Phone-手机事件世界书.json', import.meta.url), text);
console.log(Object.keys(entries).length + ' 条目，' + Object.values(entries).filter((e) => e.constant).length + ' 常驻。');
