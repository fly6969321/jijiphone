// The same complete, valid JSON examples are used by the editor and the
// offline narrator. Never import a verbatim copy of a placeholder as an event.
const samples = new Set();
function section(title, topic, instructions, ...examples) {
    const lines = examples.map((data) => {
        const json = JSON.stringify(data);
        samples.add(json);
        return '<!--JJPHONE ' + json + '-->';
    });
    return [title, [instructions, ...lines].join('\n'), topic];
}
export const isStoryExample = (data) => data && typeof data === 'object' && samples.has(JSON.stringify(data));

// Attach an example only to the event it describes. These rules never enter
// the manually requested feeds or the private WeChat reply prompt.
export const storyEvents = {
    storyMessage: section('微信私聊', 'chat',
        '收到微信时，from 填实际发信人，text 写原话。一条气泡一条注释。同一段私聊首条可加 anchor，照抄正文中对应的手机动作短句。只同步玩家亲自写出的已发消息，from 填“用户”，to 填收件人，不替玩家发言。',
        { type: 'msg', from: '角色', text: '微信原文', time: '19:30' }),
    storyFriend: section('好友申请', 'friend',
        '对方刚发来好友验证用 friendRequest，等玩家通过后再私聊。双方已经完成验证用 friendAccepted，from 填对方。只扫码、提议或原本就是好友不写。',
        { type: 'friendRequest', from: '角色', text: '验证附言' }),
    storyVoice: section('微信语音', 'voice',
        '发语音时保留说出口的原话。秒数按每秒约四个字估算，取 1 至 60 的整数。',
        { type: 'msg', from: '角色', text: '[语音 3秒] 语音原话' }),
    storyPhoto: section('微信照片', 'photo',
        '收到照片时写镜头里看见的画面，不写链接。照片与文字分开发。',
        { type: 'photo', from: '角色', text: '照片画面描述' }),
    storySticker: section('微信表情包', 'sticker',
        '收到表情包时，text 填表情库里的原名，单独写一条。',
        { type: 'sticker', from: '角色', text: '表情包名称' }),
    storyLocation: section('微信位置', 'location',
        '对方确实分享位置时才写，text 填地点名。只在对话中提到地名时不用。',
        { type: 'location', from: '角色', text: '地点名称' }),
    storyContact: section('微信名片', 'contact',
        'from 是推荐名片的人，text 是名片上的联系人。收到名片不等于加了好友。',
        { type: 'contact', from: '角色', text: '联系人姓名' }),
    storyPat: section('微信拍一拍', 'pat',
        '只记录微信里的拍一拍，保留消息前缀。现实中拍肩膀不用。',
        { type: 'msg', from: '角色', text: '[拍一拍] 拍了拍你' }),
    storyRed: section('微信红包', 'red',
        '对方发来红包时写金额和祝福语。收发方向、金额和回执同转账。',
        { type: 'red', from: '角色', amount: 8.88, note: '祝福语' }),
    storyTransfer: section('微信转账', 'transfer',
        '好友通过用 friendAccepted，from 填对方。转账、收款和来信按顺序逐项记录。amount 用元，最多两位小数。玩家已转给对方时用 "from":"用户","to":"角色"，对方当场收下加 "receipt":"accept"，退回用 "refund"，未处理省略。已有记录不重发，不能替玩家付款或收款。',
        { type: 'transfer', from: '角色', amount: 52, note: '转账备注' }),
    storyGroup: section('微信群', 'group',
        '群里确实有新消息时，逐条记录。title 是群名，from 是说话的人。玩家在群内才把 member 填 true。首次出现或成员变化时写 members。旁观不等于玩家知情。同一幕连续写完所有可见发言。',
        { type: 'group', title: '群名', from: '发言人', text: '原话', member: false, members: ['角色', '群友'] }),
    storyMomentPost: section('朋友圈', 'moment',
        '角色或熟人确实发圈时才写。纯文字省略 image，新图写画面描述，沿用本人刚发的微信照片填 "last"。点赞和留言只来自能看见这条动态的熟人。回复某人时加 replyTo，没有互动就省略对应字段。',
        { type: 'moment', from: '角色', text: '公开文案', image: '画面描述', likes: ['好友姓名'], comments: [{ from: '昵称', text: '留言原话', replyTo: '被回复人' }] }),
    storyInteractionFormat: section('朋友圈互动', 'momentReply',
        '角色给玩家已有的朋友圈点赞或留言时，post 照抄本轮提供的完整 P 编号。只点赞时用 "like":true 并省略 comment。回复已有留言才加 replyTo，不重新发帖。',
        { type: 'momentInteraction', post: '本轮的P编号', from: '互动者姓名', comment: '评论原话' }),
    storySms: section('短信', 'sms',
        '收到短信或玩家已明确发出短信时，每条单独写。收信用第一种，发信用第二种。收件人填真实联系人或号码。只显示已经发生的往来，不代写回复。',
        { type: 'sms', from: '发件人或号码', text: '短信原文', time: '17:35' },
        { type: 'sms', from: '用户', to: '收件人或号码', text: '发出的内容' }),
    storyCall: section('来电', 'call',
        '电话确实打来时，注明来电人和当时状态。未接电话不编造通话内容。',
        { type: 'call', from: '来电人', text: '未接来电', time: '22:15' }),
    storyNotice: section('锁屏与应用通知', 'notice',
        '确实收到应用通知时才提醒，已有微信、短信或订单不用重复。日历、备忘录等只供查看时填 notify:false。旁观他人的手机界面时用 type 为 screen，只展示，不算玩家的收发或操作。',
        { type: 'app', app: '应用名', from: '通知来源', title: '通知标题', text: '通知内容', notify: true }),
    storyMusic: section('音乐播放', 'music',
        '真正开始播放才记录。听歌人、曲名和歌手按剧情填写，歌手不详可省略。',
        { type: 'music', from: '听歌人', title: '歌名', artist: '歌手' }),
    storyShareMusic: section('微信分享歌曲', 'shareMusic',
        '对方在微信里分享歌曲时，保留消息前缀，填上歌名和歌手。收到分享不等于已经播放。',
        { type: 'msg', from: '角色', text: '[音乐] 《歌名》 · 歌手' }),
    storyWeibo: section('微博', 'weibo',
        '发布或看到具体博文时，话题写在原文里。完整展示要有作者、时间、赞数 likes、评论总数 commentCount 和三至六条可见评论，含评论者、原话、赞数和回复对象 replyTo。配图写 image 画面描述，纯文字省略。只浏览加 "notify":false。',
        { type: 'weibo', from: '博主昵称', text: '博文原文', image: '配图描述', likes: 86, comments: [{ from: '昵称', text: '评论原话' }] }),
    storyHot: section('微博热搜', 'hot',
        '看到热搜榜时按排名写词条。完整榜单片段写五至八条，只看到一条就写一条。不附博文或评论，事情有公开来由才能上榜。',
        { type: 'hot', titles: ['词条一', '词条二', '词条三', '词条四', '词条五'] }),
    storyXhs: section('小红书', 'xhs',
        '看到或发布具体笔记时，标题、正文和话题照实写。完整画面写作者、时间、封面 image、点赞 likes、收藏 saves 和评论 comments。评论写 from、text、likes，楼中楼加 replyTo。作者用原昵称，没图省略 image。只浏览加 "notify":false。',
        { type: 'xhs', from: '作者昵称', title: '笔记标题', text: '笔记正文 #话题', image: '封面描述', likes: 32, comments: [{ from: '昵称', text: '评论原话' }] }),
    storySocialFormat: section('微博与小红书互动', 'socialReply',
        '角色在玩家已有帖子下互动时，app 填 weibo 或 xhs，postText 摘录可定位的原帖片段。只点赞加 "like":true 并省略 comment。私下回应不记为公开评论。',
        { type: 'interaction', app: 'weibo', from: '互动者姓名', postText: '原帖片段', comment: '评论原话' }),
    storyForum: section('论坛', 'forum',
        '只写眼前这篇帖子。主楼为 1 楼，回帖从 2 楼顺排，replyTo 填引用楼号。完整讨论可写四至八层，楼主用原名，匿名用“匿名用户”。只有配图时才填 pic。',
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
        '角色真的将微博、笔记、商品或订单转发给玩家时，在原应用记录上加 share 和 sender。from 保留原作者或下单人。手机自动生成分享卡片，不再补一条相同微信。',
        { type: 'xhs', from: '原作者', title: '笔记标题', text: '原文', share: true, sender: '转发人姓名' }),
};

// Keep the editor and the offline narrator in the same order. The five
// message examples stay individually editable even without a topic match.
export const coreStoryKeys = ['storyMessage', 'storyVoice', 'storyTransfer', 'storyRed', 'storyPhoto'];
export const optionalStoryKeys = Object.keys(storyEvents).filter((key) => !coreStoryKeys.includes(key));
