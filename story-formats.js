import { relationshipRule } from './relations.js';
import { deviceGroupRule, stickerRule, stickerExample } from './story-book.js';
// The same complete, valid JSON examples are used by the editor and the
// offline narrator. Never import a verbatim copy of a placeholder as an event.
const samples = new Set();
function register(data) {
    const json = JSON.stringify(data);
    samples.add(json);
    // Older books used literal aliases. Their unedited templates remain inert.
    samples.add(json.replaceAll('{{char}}', '角色').replaceAll('{{user}}', '用户'));
    return json;
}
function section(title, topic, instructions, ...examples) {
    const lines = examples.map((data) => {
        const json = register(data);
        return '<!--JJPHONE ' + json + '-->';
    });
    return [title, [instructions, ...lines].join('\n'), topic];
}
export function isStoryExample(data, me, narrator) {
    if (!data || typeof data !== 'object') return false;
    if (samples.has(JSON.stringify(data))) return true;
    // SillyTavern expands name macros before sending World Info. Compare
    // names only, without substituting inside actual dialogue or captions.
    if (!me || !narrator) return false;
    const name = (value) => value === me ? '{{user}}' : value === narrator ? '{{char}}' : value;
    return samples.has(JSON.stringify(data, (key, value) => {
        if (key === 'members' && Array.isArray(value)) return value.map(name);
        return ['from', 'to', 'sender', 'recipient', 'replyTo'].includes(key) ? name(value) : value;
    }));
}

// Attach an example only to the event it describes. These rules never enter
// the manually requested feeds or the private WeChat reply prompt.
export const storyEvents = {
    storyMessage: section('微信私聊', 'chat',
        '收到微信时，from 填实际发信人，text 写原话。一条气泡一条注释。同一段私聊首条加 anchor，照抄正文中对应的手机动作短句。只同步{{user}}亲自写出的已发消息，from 填“{{user}}”，to 填收件人，不替{{user}}发言。' + relationshipRule.replaceAll('玩家', '{{user}}'),
        { type: 'msg', from: '{{char}}', text: '微信原文', time: '19:30' }),
    storyFriend: section('好友申请', 'friend',
        '对方刚发来好友验证用 friendRequest，等{{user}}通过后再私聊。双方已经完成验证用 friendAccepted，from 填对方。只扫码、提议或原本就是好友不写。',
        { type: 'friendRequest', from: '{{char}}', text: '验证附言' }),
    storyVoice: section('微信语音', 'voice',
        '发语音时保留说出口的原话。秒数按每秒约四个字估算，取 1 至 60 的整数。',
        { type: 'msg', from: '{{char}}', text: '[语音 3秒] 语音原话' }),
    storyPhoto: section('微信照片', 'photo',
        '收到照片时写镜头里看见的画面，不写链接。照片与文字分开发。',
        { type: 'photo', from: '{{char}}', text: '照片画面描述' }),
    storySticker: section('微信表情包', 'sticker', stickerRule,
        { type: 'sticker', from: '{{char}}', intent: '情绪、动作', fallback: '备用原话' }),
    storyLocation: section('微信位置', 'location',
        '对方确实分享位置时才写，text 填地点名。只在对话中提到地名时不用。',
        { type: 'location', from: '{{char}}', text: '地点名称' }),
    storyContact: section('微信名片', 'contact',
        'from 是推荐名片的人，text 是名片上的联系人。收到名片不等于加了好友。',
        { type: 'contact', from: '{{char}}', text: '联系人姓名' }),
    storyPat: section('微信拍一拍', 'pat',
        '只记录微信里的拍一拍，保留消息前缀。现实中拍肩膀不用。',
        { type: 'msg', from: '{{char}}', text: '[拍一拍] 拍了拍你', anchor: '他点了两下白狗头像' }),
    storyRed: section('微信红包', 'red',
        '对方发来红包时写金额和祝福语。收发方向、金额和回执同转账。',
        { type: 'red', from: '{{char}}', amount: 8.88, note: '祝福语' }),
    storyTransfer: section('微信转账', 'transfer',
        '转账、收款和来信按顺序逐项记录。amount 用元，最多两位小数。{{user}}已转给对方时用 "from":"{{user}}","to":"{{char}}"，对方当场收下加 "receipt":"accept"，退回用 "refund"，未处理省略。已有记录不重发，不能替{{user}}付款或收款。',
        { type: 'transfer', from: '{{char}}', amount: 52, note: '转账备注' }),
    storyGroup: section('微信群', 'group',
        '群里确实有新消息时，逐条记录。title 是群名，from 是说话的人。{{user}}在群内才把 member 填 true。首次出现或成员变化时写 members。旁观不等于{{user}}知情。只看{{char}}的群时，' + deviceGroupRule,
        { type: 'group', title: '群名', from: '发言人', text: '原话', member: false, members: ['{{char}}', '群友'] }),
    storyMomentPost: section('朋友圈', 'moment',
        '{{char}}或熟人确实发圈时才写。纯文字省略 image，新图写画面描述，沿用本人刚发的微信照片填 "last"。点赞和留言只来自能看见这条动态的熟人。回复某人时加 replyTo，没有互动就省略对应字段。',
        { type: 'moment', from: '{{char}}', text: '公开文案', image: '画面描述', likes: ['好友姓名'], comments: [{ from: '昵称', text: '留言原话' }, { from: '作者', replyTo: '昵称', text: '回复原话' }] }),
    storyInteractionFormat: section('朋友圈互动', 'momentReply',
        '{{char}}给{{user}}已有的朋友圈点赞或留言时，post 照抄本轮提供的完整 P 编号。只点赞时用 "like":true 并省略 comment。回复已有留言才加 replyTo，不重新发帖。',
        { type: 'momentInteraction', post: '本轮的P编号', from: '互动者姓名', comment: '评论原话' }),
    storySms: section('短信', 'sms',
        '展示短信收发时，每条单独写。收信用第一种，发信用第二种。收件人填剧情内的联系人或号码。只同步{{user}}已经明确发出的短信，不代写回复。',
        { type: 'sms', from: '发件人或号码', text: '短信原文', time: '17:35' },
        { type: 'sms', from: '{{user}}', to: '收件人或号码', text: '发出的内容' }),
    storyCall: section('来电', 'call',
        '电话确实打来时，注明来电人和当时状态。微信语音正在呼入时用 call，text 写“微信语音来电”。接听与否以正文为准。已接听、未接或已结束的通话按正文写明结果。未接时不补对话。',
        { type: 'call', from: '来电人', text: '未接来电', time: '22:15' }),
    storyNotice: section('锁屏与应用通知', 'notice',
        '确实收到应用通知时才提醒，已有微信、短信或订单不用重复。日历、备忘录等只供查看时填 notify:false。旁观{{char}}手机上的应用通知加 "device":"char"，没有专用格式的界面可用 screen。',
        { type: 'app', app: '应用名', from: '通知来源', title: '通知标题', text: '通知内容', notify: true }),
    storyMusic: section('音乐播放', 'music',
        '真正开始播放才记录。听歌人、曲名和歌手按剧情填写，歌手不详可省略。',
        { type: 'music', from: '听歌人', title: '歌名', artist: '歌手' }),
    storyShareMusic: section('微信分享歌曲', 'shareMusic',
        '对方在微信里分享歌曲时，保留消息前缀，填上歌名和歌手。收到分享不等于已经播放。',
        { type: 'msg', from: '{{char}}', text: '[音乐] 《歌名》 · 歌手' }),
    storyWeibo: section('微博', 'weibo',
        '发布或看到具体博文时，话题写在原文里。完整展示要有作者、时间、赞数 likes、评论总数 commentCount 和三至六条可见评论，含评论者、原话和赞数。回复前面的评论时加 replyTo 写对方昵称。配图写 image 画面描述，纯文字省略。只浏览加 "notify":false。',
        { type: 'weibo', from: '博主昵称', text: '博文原文', image: '配图描述', likes: 86, comments: [{ from: '昵称', text: '评论原话' }] }),
    storyHot: section('微博热搜', 'hot',
        '看到热搜榜时按排名写词条。完整榜单片段写五至八条，只看到一条就写一条。不附博文或评论，事情有公开来由才能上榜。',
        { type: 'hot', titles: ['词条一', '词条二', '词条三', '词条四', '词条五'] }),
    storyXhs: section('小红书', 'xhs',
        '看到或发布具体笔记时，标题、正文和话题照实写。完整画面写作者、时间、封面 image、点赞 likes、收藏 saves 和评论 comments。评论写 from、text、likes，楼中楼加 replyTo。作者用原昵称，没图省略 image。只浏览加 "notify":false。',
        { type: 'xhs', from: '作者昵称', title: '笔记标题', text: '笔记正文 #话题', image: '封面描述', likes: 32, comments: [{ from: '昵称', text: '评论原话' }] }),
    storySocialFormat: section('微博与小红书互动', 'socialReply',
        '{{char}}在{{user}}已有帖子下互动时，app 填 weibo 或 xhs，postText 摘录可定位的原帖片段。只点赞加 "like":true 并省略 comment。私下回应不记为公开评论。',
        { type: 'interaction', app: 'weibo', from: '互动者姓名', postText: '原帖片段', comment: '评论原话' }),
    storyForum: section('论坛', 'forum',
        '只写眼前这篇帖子。主楼为 1 楼，回帖从 2 楼顺排，replyTo 填引用楼号。完整讨论可写四至八层，楼主用原名，匿名用“匿名”。只有配图时才填 pic。',
        { type: 'forum', board: '版块名', title: '帖子标题', from: '楼主昵称', text: '主楼正文', pic: '图片内容', views: 320, replies: 8, likes: 12, comments: [{ from: '昵称', text: '回帖原文', replyTo: 1, likes: 3 }] }),
    storyDouban: section('豆瓣小组', 'douban',
        '看到豆瓣讨论时，board 写小组名。保留正文、时间、点赞数和可见评论、回复及各自赞数。直接回复不填 quote，引用时照抄被回复的原话。配图可加 pic。',
        { type: 'douban', board: '小组名', title: '讨论标题', from: '楼主昵称', text: '主帖原文', likes: 12, comments: [{ from: '组员昵称', quote: '被引用原话', text: '回复原文', likes: 3 }] }),
    storyMail: section('邮件', 'mail',
        '实际收发邮件时，写清发件人、收件人、主题和正文。附件只列文件名，没有就省略 files。',
        { type: 'mail', from: '发件人', to: '收件人', title: '邮件主题', text: '邮件正文', files: ['附件名'] }),
    storyFood: section('美团外卖', 'food',
        '已下单写实际下单人、店名、餐品、价格和收餐人。仅展示菜单时去掉 status 和 recipient。进度变化只写第二种，沿用原订单编号，不重复下单。',
        { type: 'food', from: '下单人', store: '店名', title: '餐品', price: 32, recipient: '收餐人', status: '已下单' },
        { type: 'food', order: '原订单编号', status: '配送中' }),
    storyShop: section('淘宝购物', 'shop',
        '仅展示商品时去掉 status 和 recipient。确已购买才写下单人和收件人。发货、签收或退款用第二种，沿用原订单编号。',
        { type: 'shop', from: '下单人', store: '店名', title: '商品名', price: 88, text: '规格', recipient: '收件人', status: '已下单' },
        { type: 'shop', order: '原订单编号', status: '已发货' }),
    storyForward: section('转发到微信', 'forward',
        '{{char}}真的将微博、笔记、商品或订单转发给{{user}}时，在原应用记录上加 share 和 sender。from 保留原作者或下单人。手机自动生成分享卡片，不再补一条相同微信。',
        { type: 'xhs', from: '原作者', title: '笔记标题', text: '原文', share: true, sender: '转发人姓名' }),
};

// Keep the editor and the offline narrator in the same order. The five
// message examples stay individually editable even without a topic match.
export const coreStoryKeys = ['storyMessage', 'storyVoice', 'storyTransfer', 'storyRed', 'storyPhoto'];
export const optionalStoryKeys = Object.keys(storyEvents).filter((key) => !coreStoryKeys.includes(key));

// Extra World Info examples demonstrate direction and multi-step events.
// Register them here too so copying a template cannot create a real receipt,
// conversation or order. The JSON file is generated from these same objects.
export const bookExamples = {
    request: [{ type: 'friendRequest', from: '{{char}}', text: '我是刚才在门口借伞的人。', anchor: '他发来了好友申请' }],
    accepted: [{ type: 'friendAccepted', from: '{{char}}', anchor: '在花房门口加上了微信' }],
    message: [{ type: 'msg', from: '{{char}}', to: '{{user}}', text: '微信原文', anchor: '他按下了发送键' }],
    quote: [{ type: 'msg', from: '{{char}}', quoteText: '你带伞了吗？', text: '带了，够两个人撑。', anchor: '他引用了那条微信' }],
    react: [{ type: 'react', from: '{{char}}', targetText: '我到了南门。', icon: '❤️', anchor: '他给消息点了颗心' }],
    recall: [{ type: 'recall', from: '{{char}}', targetText: '我在北门。', anchor: '他撤回了发错的地址' }],
    voice: [{ type: 'msg', from: '{{char}}', text: '[语音 3秒] 我到南门了，慢慢走。', anchor: '他发来一段语音' }],
    photo: [{ type: 'photo', from: '{{char}}', text: '从车窗看出去，路灯下的白狗正抬头望着镜头。', anchor: '他又发来一张照片' }],
    sticker: [{ ...stickerExample, anchor: '他挑了张撒娇的表情包' }],
    pat: [{ type: 'msg', from: '{{char}}', text: '[拍一拍] 拍了拍你', anchor: '他点了两下白狗头像' }],
    location: [{ type: 'location', from: '{{char}}', text: '江城图书馆南门', anchor: '他发来定位' }],
    contact: [{ type: 'contact', from: '{{char}}', text: '林老师', anchor: '他推来一张名片' }],
    red: [{ type: 'red', from: '{{char}}', amount: 8.88, note: '开工顺利', anchor: '他发来一个红包' }],
    transfer: [{ type: 'transfer', from: '{{char}}', amount: 36, note: '昨天的车费', anchor: '他把车费转了过来' }],
    shareMusic: [{ type: 'msg', from: '{{char}}', text: '[音乐] 《沿岸》 · 海风乐队', anchor: '他分享了那首歌' }],
    forward: [{ type: 'xhs', from: '阿橙', title: '沿江散步路线', text: '从南岸走到灯塔。', share: true, sender: '{{char}}' }],
    like: [{ type: 'momentInteraction', post: '本轮的P编号', from: '{{char}}', like: true }],
    reply: [{ type: 'momentInteraction', post: '本轮的P编号', from: '{{char}}', replyTo: '{{user}}', comment: '我也想去，周末见？' }],
    privateReply: [{ type: 'screen', device: 'char', app: '微信', title: '小齐', from: '{{char}}', text: '收到，我晚上看。' }],
    privateMoment: [{ type: 'moment', device: 'char', from: '小齐', text: '今天提早收工。', likes: ['阿梨'], comments: [{ from: '{{char}}', text: '辛苦了。' }] }],
    weiboReply: [{ type: 'interaction', app: 'weibo', from: '{{char}}', postText: '江边的风', comment: '今天风大，多穿件衣服。' }],
    xhsReply: [{ type: 'interaction', app: 'xhs', from: '{{char}}', postText: '走到旧灯塔', like: true }],
    product: [{ type: 'shop', device: 'char', from: '光影商店', store: '光影商店', title: '帆布相机包', text: '米白色', price: 49 }],

    inlineSms: [{ type: 'sms', device: 'char', from: '剧场', text: '首演改到周日晚上。', anchor: '他翻了翻短信' }],
    inlineChat: [{ type: 'msg', from: '{{char}}', text: '周日有空吗？想请你去看场戏。', anchor: '他给你发来一条微信' }],
    storyMomentPost: [{ type: 'moment', from: '{{char}}', anchor: '他发了条朋友圈', text: '等到了今年的第一场雪。', image: '傍晚的街道，暖光路灯下飘雪，画面下方一只戴着毛线手套的手。', likes: ['小路'], comments: [{ from: '初一', text: '你那边已经下雪了？' }, { from: '{{char}}', replyTo: '初一', text: '刚开始飘。' }] }],
    storyMessage: [{ type: 'msg', from: '{{user}}', to: '{{char}}', text: '已经发出的原话' }],
    storyFriend: [{ type: 'friendAccepted', from: '已通过验证的联系人' }],
    storyTransfer: [
        { type: 'transfer', from: '{{user}}', to: '{{char}}', amount: 36, note: '昨天的餐费', receipt: 'accept' },
        { type: 'receipt', from: '{{char}}', target: '完整编号', op: 'accept' },
    ],
    storyGroup: [
        { type: 'group', device: 'char', title: '排练群', member: false, from: '阿梨', text: '琴房换到三楼了。', anchor: '他点开排练群' },
        { type: 'group', device: 'char', title: '排练群', member: false, from: '{{char}}', text: '好，我带谱子。' },
    ],
    storySms: [
        { type: 'sms', device: 'char', from: '陆姐', text: '样片已放在前台。', time: '15:08', anchor: '他低头读短信' },
        { type: 'sms', device: 'char', from: '{{char}}', to: '陆姐', text: '我六点前去拿。', time: '15:09' },
    ],
    storyCall: [{ type: 'call', device: 'char', from: '助理', title: '未接来电', text: '响铃 18 秒', time: '09:12', anchor: '他的手机响了' }],
    storyMusic: [{ type: 'music', device: 'char', from: '{{char}}', title: '沿岸', artist: '海风乐队', anchor: '他点开了播放页' }],
    storyNotice: [
        { type: 'app', device: 'char', app: '日历', from: '日程提醒', title: '明早九点', text: '录音棚试音', notify: false },
        { type: 'app', device: 'char', app: '备忘录', title: '回家路上', text: '取相片、寄明信片', notify: false },
        { type: 'app', device: 'char', app: '闹钟', title: '06:45', text: '工作日 · 已开启', notify: false },
    ],
    storyWeibo: [
        { type: 'weibo', device: 'char', anchor: '他点进那条微博', from: '西渡轮渡', time: '17:40',
            topic: '西渡夜航恢复', text: '#西渡夜航恢复# 今晚第一班船提前到七点，南岸从二号码头上船。',
            likes: 418, reposts: 73, commentCount: 39,
            comments: [{ from: '沿江走', text: '自行车也能上吗？', likes: 12 },
                { from: '西渡轮渡', replyTo: '沿江走', text: '可以，请从侧门推行。', likes: 9 },
                { from: '舟舟', text: '七点那班赶得上落日。', likes: 6 }] },
    ],
    storyHot: [
        { type: 'hot', device: 'char', anchor: '他滑到热搜榜', titles: ['西渡夜航恢复', '旧戏院重开首场', '夏至日落时间', '滨江步道暂时封闭', '雨后山城双彩虹'] },
    ],
    storyXhs: [
        { type: 'xhs', device: 'char', anchor: '他点开一篇笔记', from: '沿江走', time: '18:12', title: '下班后坐两块钱的船看晚霞',
            text: '从南岸上船，靠右坐。回程没赶上末班车，沿江走了二十分钟，反而捡到一片粉色的天。#通勤日记',
            image: '渡船右舷的白栏杆，橙红水面倒映旧码头，手机平视拍摄。', likes: 92, saves: 38, commentCount: 12,
            comments: [{ from: '早睡派', text: '周末也能带车吗？', likes: 6 },
                { from: '沿江走', replyTo: '早睡派', text: '我上周六带了折叠车。', likes: 3 }] },
    ],
    storyForum: [
        { type: 'forum', device: 'char', anchor: '他点开学院论坛', board: '失物招领', from: '半颗糖', title: '谁的耳机落在阶梯教室了',
            text: '最后一排靠窗那张桌子，盒盖上有贴纸。', displayTime: '今天 16:12', views: 243, replies: 2, likes: 7,
            comments: [{ from: '小舟', text: '是蓝鲸贴纸吗？', likes: 1 }, { from: '半颗糖', replyTo: 2, text: '是，私信我确认一下颜色。', likes: 2 }] },
    ],
    storyDouban: [
        { type: 'douban', device: 'char', anchor: '他翻到豆瓣小组', board: '周末去哪里', from: 'momo', title: '周六老戏院拼场',
            text: '晚八点的修复版，散场有人一起去吃夜宵吗？', likes: 18, replies: 2, displayTime: '今天 12:26',
            comments: [{ from: '小满', text: '我带了相机，提前半小时到。', likes: 3 },
                { from: 'momo', quote: '我带了相机，提前半小时到。', text: '那在门口白灯箱下碰面吧。', likes: 1 }] },
    ],
    storyMail: [
        { type: 'mail', device: 'char', from: '排练中心', to: '{{char}}', time: '16:20', title: '周五场地变更', text: '请改至三楼小厅。\n进门后在前台领取钥匙。', files: ['三楼平面图.pdf'], anchor: '他展开那封邮件' },
    ],
    storyFood: [
        { type: 'food', device: 'char', from: '{{char}}', store: '江边面馆', title: '雪菜肉丝面', text: '少辣，加蛋', price: 23.5, recipient: '{{char}}', status: '已下单', order: 'MT0712', minutes: 26, anchor: '他点好自己的晚饭' },
        { type: 'food', device: 'char', order: 'MT0712', status: '配送中', rider: '陈师傅', eta: '19:18' },
    ],
    storyShop: [
        { type: 'shop', device: 'char', from: '{{char}}', store: '海岸相馆', title: '一次性胶片相机', text: '27 张，含冲扫', price: 109, recipient: '{{char}}', status: '已发货', order: 'TB0618', anchor: '他查了下物流' },
        { type: 'shop', device: 'char', order: 'TB0618', status: '已签收' },
    ],
    screen: [
        { type: 'screen', device: 'char', app: '微信', from: '小齐', title: '小齐', text: '我把灯光表放你桌上了。', anchor: '他看了眼同事的消息' },
        { type: 'screen', device: 'char', app: '浏览器', title: '搜索结果', text: '江城图书馆周末开放时间\n周六、周日 09:00 至 17:30。' },
        { type: 'screen', device: 'char', app: '短视频', title: '沿江骑行日记', text: '发布者 @南岛。沿堤骑到旧灯塔的三条路线。字幕显示第二条正在修路。' },
        { type: 'screen', device: 'char', app: '相册', title: '最近项目', text: '桥边夜景、两张车票的合照，以及一张车站时刻表截图。' },
        { type: 'screen', device: 'char', app: '地图', title: '步行导航', text: '从南口出站，沿河向东 450 米。预计 7 分钟。' },
    ],
    services: [
        { type: 'app', device: 'char', app: '出行', from: '城际铁路', title: '开始检票', text: '16:20 发车 · 东站 5B 检票口 · 03 车 08C', notify: false },
        { type: 'app', device: 'char', app: '打车', from: '平台', title: '车辆已到', text: '南门上车点 · 白色轿车', notify: false },
        { type: 'app', device: 'char', app: '支付通知', from: '商户', title: '支付成功', text: '晴天书店 42.00 元', notify: false },
        { type: 'app', app: '快递', from: '东门驿站', title: '包裹到站', text: '请在 20:00 前凭取件码领取。', notify: true },
    ],
};
register({ type: 'sticker', from: '{{char}}', text: '表情包原名' });
register({ type: 'sticker', from: '{{char}}', text: '表情包名称' });
register({ type: 'sticker', from: '{{char}}', text: '贴贴', anchor: '他挑了张撒娇的表情包' });
for (const values of Object.values(bookExamples)) for (const item of values) register(item);
