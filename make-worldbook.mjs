// Generate the importable SillyTavern World Info from the same examples
// the parser recognises. Each category can be edited as plain paragraphs.
import { writeFileSync } from 'node:fs';
import { bookHeader, bookEnd, groups, stickerKeywords, stickerIntro, stickerRule } from './story-book.js';
import { relationshipRule } from './relations.js';
import { bookExamples } from './story-formats.js';
import { reactionIcons } from './messages.js';

const entries = {};
const example = (key, i = 0) => {
    const data = bookExamples[key]?.[i];
    if (!data) throw Error('没有示例 ' + key + ' ' + i);
    return '<!--JJPHONE ' + JSON.stringify(data) + '-->';
};
const part = (name, ...lines) => ['【' + name + '】', ...lines].join('\n');
function add(name, parts, words = '', scanDepth = 3) {
    const uid = Object.keys(entries).length;
    const keys = words ? [...new Set(words.trim().split(/\s+/))] : [];
    entries[uid] = {
        uid, key: keys, keysecondary: [], comment: String(uid + 1).padStart(2, '0') + ' · ' + name,
        content: [bookHeader(name), ...parts, bookEnd].join('\n\n'),
        constant: !keys.length, vectorized: false, selective: true, selectiveLogic: 0,
        addMemo: true, order: keys.length ? 650 + uid : 950 - uid, position: 4,
        disable: false, excludeRecursion: true, preventRecursion: true, delayUntilRecursion: false,
        probability: 100, useProbability: true, depth: 1, role: 0, scanDepth, matchWholeWords: false,
        caseSensitive: false, useGroupScoring: false, group: '', groupOverride: false, groupWeight: 100,
        sticky: null, cooldown: null, delay: null, automationId: '', displayIndex: uid,
        triggers: ['normal', 'continue', 'swipe', 'regenerate'], ignoreBudget: false,
    };
}

add(groups.rules, [
    part('什么时候写',
        '正文里有人实际收发消息、查看具体内容，或手机上的状态发生变化时，写出对应画面。',
        '只提到手机、准备操作、回忆旧事，或没有展示具体内容时，照常写剧情。'),
    part('写在哪里',
        '先写动作。紧接着另起一行写隐藏注释，空一行后继续剧情。换到下一处手机事件时，就在新的段落下写。',
        'anchor 用来定位画面。从刚写完的那一段原样复制一句简短的动作，只填在这组注释的第一条。',
        '同一段聊天按顺序连续写，一条气泡一行。别把注释堆到文末、状态栏或思考区。'),
    part('正文示例',
        '他翻了翻短信，在日历上圈了一个日期。', example('inlineSms'), '',
        '走到车站时，他给你发来一条微信。', example('inlineChat'), '',
        '车门打开，他把手机收进口袋。'),
    part('谁的手机',
        '{{user}}参与的微信私聊、收到的分享和能看到的朋友圈都省略 device。即使从{{char}}这边写发送动作，也一样。',
        '仅旁观{{char}}手机里的其他内容时，每条加 "device":"char"。这不会让{{user}}自动知情。',
        'from 写实际发信人、作者或下单人，to 写收件人。用{{char}}、{{user}}或当事人的名字。时间明确时填 time，格式为 HH:mm。'),
    part('注释写法',
        '照示例写 JJPHONE 隐藏注释，每行只放一个 JSON 对象。用英文双引号，内容换行写成 \\n。不要输出代码框、网页或字段说明。',
        '正文写动作和反应，屏幕原文放进注释。照抄示例会被忽略，按剧情替换内容和编号。',
        '只浏览时加 "notify":false。已经同步的内容不重复发送。不要替{{user}}发言、验证好友、付款或收款。'),
    part('临时出现的手机事件',
        '即使没看到应用的详细示例，也按下列 type 和字段写。只选剧情需要的格式。',
        stickerIntro,
        '微信群用 group，写 title、from、text、member。旁观私聊用 screen，app 填微信，title 填联系人。',
        '短信 sms、电话 call 写 from、text。邮件 mail 再写 to、title。发出的短信也写 to。',
        '微博 weibo、小红书 xhs 写 from、title、text。配图用 image。热搜 hot 只写 titles 词条数组。',
        '论坛 forum、豆瓣 douban 写 board、title、from、text，配图用 pic。评论放在 comments 数组，每条写 from 和 text。',
        '已有微博或笔记收到新互动用 interaction，写 app、from、postText 和 comment 或 like。',
        '外卖 food、购物 shop 写 from、store、title、price。下单后才加 status、recipient。更新进度沿用 order。',
        '听歌 music 写 title、artist。应用通知 app、其他画面 screen 写 app、title、text。'),
]);

add(groups.wechat, [
    part('微信私聊 · 什么时候写',
        '{{char}}或其他人和{{user}}私聊时，消息紧跟在发送或收到的那段正文后。每条气泡单独写一行注释，同一段连续发的消息放在一起。',
        '这类会话要能直接回复。省略 device，不用 screen、浏览动作或截图代替。已经在微信里发过的消息不要再写一遍。',
        '根据剧情和说话习惯选择消息形式。{{user}}可以直接在聊天里回复、引用、转发、撤回自己的消息或处理款项，等实际操作后再接着写。'),
    part('微信私聊 · 加好友',
        '对方实际向{{user}}发送好友申请，才写 friendRequest。text 填验证附言。只扫了二维码、交换微信号或原本就是好友时跳过。',
        example('request')),
    part('微信私聊 · 好友验证',
        '申请待处理时，等{{user}}在「新的朋友」里通过验证。不要重复申请、抢先发私信或用注释代替{{user}}通过。',
        '如果剧情已明确双方完成验证，且手机里没有待处理申请，用 friendAccepted。from 填对方。通过后再写聊天内容。',
        example('accepted')),
    part('微信私聊 · 删除与拉黑',
        relationshipRule.replaceAll('玩家', '{{user}}'),
        '只有{{user}}已经发出好友申请，对方实际通过或拒绝时才写 friendAccepted 或 friendDeclined。双方删除后须重新加好友，解除拉黑不能代替验证。'),
    part('微信私聊 · 文字',
        '{{char}}发给{{user}}的消息，text 写微信原话。连续几条就按发送顺序分行写。',
        example('message'), '',
        '只有{{user}}亲自写明已经发出、且手机还没记录时，才按下面的方向补记。发过的语音、照片、表情包、位置或名片也用这个方向，各自的格式见下文。',
        example('storyMessage')),
    part('微信私聊 · 引用回复',
        '{{char}}引用{{user}}的微信回复时，用 quoteText 逐字抄那条消息，text 写新回复。普通回复省略 quoteText。',
        example('quote')),
    part('微信私聊 · 表情回应',
        '{{char}}长按{{user}}的消息添加回应时，用 react。targetText 照抄原话，icon 从 ' + reactionIcons.join('、') + ' 中选一个。回应贴在原气泡上。单独发图见「表情包」。',
        example('react')),
    part('微信私聊 · 撤回',
        '{{char}}撤回自己刚发出的消息时，targetText 照抄那条原话。刚发又撤回时先写发送，再写撤回。红包和转账只能按收退款规则处理。',
        '引用、表情回应和撤回都只认这段私聊中能唯一对应的原话。原话缺失或重复时不猜。不要替{{user}}操作。',
        example('recall')),
    part('微信私聊 · 语音',
        '保留语音前缀，按说话时长填秒数。后面只写说出口的话。',
        example('voice')),
    part('微信私聊 · 照片',
        'text 描述镜头里的景物、光线和人物动作。配文另发文字气泡。',
        example('photo')),
    part('微信私聊 · 表情包', stickerRule),
    part('微信私聊 · 拍一拍',
        '在微信里双击头像拍了拍{{user}}，才写这一条。现实中拍肩膀不用写。',
        example('pat')),
    part('微信私聊 · 位置和名片',
        '分享位置时写地点名。推荐名片时写联系人姓名，收到名片不会自动加好友。',
        example('location'), example('contact')),
    part('微信私聊 · 红包和转账',
        'amount 填元，保留到分。红包的 note 写祝福语，转账的 note 写备注。',
        example('red'), example('transfer')),
    part('微信私聊 · 收款和退回',
        '如果{{user}}明确转给{{char}}且还没入账，写清 from 和 to。当场收下加 "receipt":"accept"，退回用 "refund"，未处理省略。',
        example('storyTransfer'), '',
        '已经有记录时，只写 receipt。target 照抄待处理款项的完整编号。op 用 accept 表示收下，用 refund 表示退回。没有编号不编造。',
        example('storyTransfer', 1)),
    part('微信私聊 · 分享歌曲和应用卡片',
        '分享歌曲用音乐消息。播放歌曲另用 music。',
        example('shareMusic'), '',
        '转给{{user}}的微博、笔记、商品或订单，在原格式上加 share 和 sender。from 保留原作者或下单人。省略 device 和 notify，不另发重复消息。',
        example('forward')),
    part('朋友圈 · 发动态和配图',
        '{{user}}可见的新动态用 moment。text 写文案，image 描述配图。沿用发布者刚发的微信照片时填 "last"，纯文字省略 image。',
        'likes 填实际点赞人的姓名数组，comments 填已有留言。回复具体某人时再加 replyTo。只让有权限看到的人参与。',
        example('storyMomentPost')),
    part('朋友圈 · 点赞、评论和回复',
        '给已有动态点赞、评论或回复时用 momentInteraction。post 照抄本轮对应的完整 P 编号，没有编号就不猜、不重发原帖。',
        '只点赞填 "like":true。评论填 comment。回复已有留言再填 replyTo，写被回复人的名字。',
        example('like'), example('reply')),
]);

add(groups.chats, [
    part('微信群',
        '每条气泡写群名 title、发言人 from 和原话 text。{{user}}在群里才填 "member":true，首次出现或成员变化可填 members。',
        '只看{{char}}的群时，每条都加 "device":"char"，member 填 false。群聊按发言顺序连续写。',
        example('storyGroup'), example('storyGroup', 1)),
    part('旁观私聊',
        '仅限{{user}}没有参与的私聊。展示{{char}}和其他人的微信时，app 填微信，title 填聊天对象。每条气泡写实际说话人和原话。',
        example('screen'), example('privateReply')),
    part('旁观朋友圈',
        '只在{{char}}手机上看到的动态，用 moment 加 "device":"char"。按画面写文案和已有的点赞、留言。',
        example('privateMoment')),
], '微信群 群聊 群消息 班群 同事群 群聊记录 群里 群内 群中 群通知 群主 群友 群公告 工作群 微信群组 同学群 班级群 项目群 宿舍群 家族群 家庭群 排练群 业主群 群发言 聊天记录 私聊记录 微信聊天 他的微信 她的微信 他的手机 她的手机 朋友圈 仅自己可见 分组可见');

add(groups.inbox, [
    part('短信',
        'from 写联系人或号码。发出去的短信还要写 to。同一个联系人来回发的内容按顺序写。',
        example('storySms'), example('storySms', 1)),
    part('电话',
        'from 填拨号人。title 区分来电、未接或拨给谁。text 写来电状态或通话时长。未接时不补对话。',
        '微信语音正在呼入时用 call，text 写“微信语音来电”。等{{user}}接听或拒绝，接通后在正文继续对话，不重复来电。通话结束时写“微信语音通话已结束”。语音消息仍用 msg。',
        example('storyCall')),
    part('邮件',
        'title 写主题，text 写可见的正文。附件用 files 列出文件名，没有附件就省略。不要补写没打开的附件内容。',
        example('storyMail')),
], '短信 短消息 信息收件箱 验证码 取件码 iMessage SMS 来电 来电显示 未接 接听 电话 拨号 拨打 通话 挂断 响铃 手机铃声 邮件 邮箱 电邮 收件箱 发件箱 来信 附件 email e-mail mail');

add(groups.weibo, [
    part('微博正文',
        '写博主、时间、正文和可见评论。话题用 topic，配图用 image。赞、转发、评论总数分别用 likes、reposts、commentCount。',
        '评论保留各自口吻和赞数，回复某人用 replyTo。信息流里的博文分别写。私聊和未公开行程不能凭空上微博。',
        example('storyWeibo')),
    part('微博热搜',
        'titles 按屏幕排名填写纯词条，去掉序号、井号和热度值。榜单不带博文或评论。点开某条后，再在点开的段落下写 weibo。',
        example('storyHot')),
    part('已有微博的新互动',
        '只记录{{user}}已发微博上确实出现的互动。postText 照抄能找到原帖的片段。只点赞时用 "like":true，省略 comment。',
        example('weiboReply')),
], '微博 微博正文 博文 博主 超话 微博评论 转发微博 热搜 热榜 话题榜 热度榜 榜一 冲榜 爆榜 撤热搜 吃瓜 热门话题 trending weibo');

add(groups.xhs, [
    part('笔记和配图',
        '写作者、标题、正文和话题。图文笔记的 image 写封面，纯文字省略图片。多篇笔记各写一条。',
        'likes 是赞数，saves 是收藏数，commentCount 是评论总数。comments 只列看得见的评论。回复时加 replyTo。',
        example('storyXhs')),
    part('已有笔记的新互动',
        '只记录{{user}}已发笔记上确实出现的互动。postText 照抄原帖片段。评论填 comment，只点赞填 "like":true。',
        example('xhsReply')),
], '小红书 小红薯 小红书评论 笔记 发笔记 刷笔记 种草 拔草 避雷 探店 瀑布流 xhs rednote');

add(groups.discussion, [
    part('论坛和贴吧',
        '只展示当前帖子。board 写版块名，主楼算第 1 楼，回帖按出现顺序排列。replyTo 写被引用的楼号。',
        'views 写浏览量，replies 写回帖总数，comments 只列可见回帖。有图时用 pic 描述画面。',
        example('storyForum')),
    part('豆瓣小组',
        'board 写小组名。保留楼主、组员昵称、赞数和回应。引用时用 quote 摘录原话，普通回复省略。配图用 pic。',
        example('storyDouban')),
], '论坛 校园论坛 校园网 校园墙 表白墙 贴吧 贴子 帖子 发帖 回帖 帖主 楼主 主楼 几楼 回楼 灌水 讨论串 板块 版块 豆瓣 豆组 小组讨论 组员 组内 douban tieba bbs');

add(groups.orders, [
    part('菜单和商品',
        '外卖用 food，购物用 shop。store 填店名，title 填品名，text 填规格，price 填元。只看商品时不写 status、recipient 或 order。',
        example('product')),
    part('外卖和配送',
        '下单后写实际下单人 from、收餐人 recipient 和状态 status。minutes 填剩余分钟，eta 填预计送到时刻，rider 填骑手姓名。',
        example('storyFood'), example('storyFood', 1)),
    part('购物和物流',
        '实际购买后记录收件人和状态。发货、签收或退款只更新原单。',
        example('storyShop'), example('storyShop', 1)),
    part('订单编号',
        '{{user}}能看到的新订单省略 order。更新时照抄已有的订单编号。',
        '{{char}}自用的订单每条都加 "device":"char"，首条写剧情订单号，进度变化时沿用同一个 type 和 order。'),
], '外卖 美团 饿了么 点餐 点单 订餐 菜单 宵夜 奶茶 骑手 配送 送餐 送达 淘宝 天猫 京东 拼多多 购物 商品 购物车 下单 订单 付款 发货 包裹 快递 物流 签收 退款 退货 收货 取餐码');

add(groups.other, [
    part('音乐播放',
        '实际开始播放才写 music。title 是歌名，artist 是歌手。不自动开启一起听。',
        example('storyMusic')),
    part('锁屏和应用通知',
        'app 写来源应用，title 写标题，text 写可见内容。收到新提醒用 "notify":true，查看现有内容用 false。',
        example('storyNotice'), example('storyNotice', 1)),
    part('出行、取件和支付',
        '按通知显示检票口、上车点、取件地点或支付结果。已经展示的订单不重复。通知本身不会发起付款。',
        example('services'), example('services', 3)),
    part('其他屏幕',
        '没有对应格式的画面用 screen。写应用、页面标题和当前可见内容。截图、旧记录和搜索结果只供查看。',
        example('screen', 1), example('screen', 4)),
], '音乐 听歌 播放 歌曲 歌单 网易云 耳机 锁屏 通知 提醒 日历 日程 天气 闹钟 闹铃 备忘录 打车 叫车 滴滴 网约车 车票 机票 检票 登机 航班 到站 上车点 取件 快递 驿站 缴费 支付宝 支付通知 扣款 银行 手机屏幕 手机界面 打开手机 看手机 屏幕亮起 截图 截屏 相册 地图 导航 搜索 浏览器 短视频');

add(groups.stickers, [
    part('微信私聊 · 选用表情包或表情动图',
        'intent 写这张图要表达的意思。比如撒娇时写「委屈、求抱抱」，道贺时写「开心、鼓掌」。不需要提前知道表情库里有哪些图。',
        '匹配成功只显示图，没匹配到只显示 fallback。需要另配文字时再发 msg，别重复发送备用文字。',
        example('sticker')),
], stickerKeywords.join(' '), 1);

const text = JSON.stringify({ entries }, null, 2) + '\n';
writeFileSync(new URL('./咕叽Phone-手机事件世界书.json', import.meta.url), text);
console.log(Object.keys(entries).length + ' 条目，' + Object.values(entries).filter((e) => e.constant).length + ' 常驻。');
