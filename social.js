import { hash, clean } from './engine.js';

const topics = [
    '在巷子里吃到小时候的味道',
    '末班车能不能多等五分钟',
    '天台拍到的晚霞',
    '图书馆里借到一本夹着信的书',
    '今年的第一场音乐节',
    '当宠物第一次看见自己',
    '公园的花真的开了',
    '雨后被拍到的双彩虹',
    '旧电影院要重新开门了',
    '江边夜跑路线',
    '周末短途旅行去哪儿',
    '理想中的早餐铺',
    '你会留着以前的票根吗',
    '这届年轻人的搬家仪式',
    '菜市场里挤满了拍照的人',
    '同一扇窗的四季',
    '新开的面馆为什么排长队',
    '通勤路上遇见的小狗',
    '演唱会最后一首歌',
    '第一次做饭能有多离谱',
    '毕业后才听懂的一首歌',
    '有人把阳台种成了花园',
    '周五晚上适合看什么电影',
    '你家附近还有夜市吗',
    '开了十年的旧书店',
    '把耳机分给朋友听',
    '公园长椅上的小纸条',
    '这条路骑车比坐车快',
    '穿了五年的外套',
    '一整天不看手机的体验',
    '早起去山里看云海',
    '上班路上最治愈的十分钟',
    '街头偶遇乐队排练',
    '什么时候突然觉得自己长大了',
    '深夜食堂的隐藏菜单',
    '落日和海浪同框了',
    '下雨天适合听的歌',
    '把房间重新布置了一遍',
    '用相机记录每天的天空',
    '约朋友见面有多难',
    '最舍不得删的一张照片',
    '早市的第一笼包子',
    '朋友之间才懂的暗号',
    '楼下的咖啡店开始卖花了',
    '学生时代的夏天',
    '迟到了好多年的生日礼物',
    '黄昏时分的车站',
    '独自旅行的第一天',
    '散步时发现的秘密小路',
    '你会在哪一刻按下快门',
];
const pick = (s, items) => items[parseInt(hash(s), 36) % items.length];
const photo = (key) => new URL('./social/' + key + '.jpg', import.meta.url).href;
const people = Array.from({ length: 30 }, (_, i) => 'user' + (i + 1));
// Large silhouettes and minimal details remain readable in 20 px bylines.
function momo(name) {
    const v = /^momo$/i.test(name) ? 0 : 1 + (parseInt(hash(name), 36) % 4);
    const [bg, skin, plates] = [
        ['#f8f3ee', '#ffb7ce', '#f3688c'],
        ['#c2e0fa', '#ffcada', '#f47598'],
        ['#ffe8b6', '#ffb4c8', '#ee6f85'],
        ['#e2e6fa', '#f5bfe5', '#ca80c8'],
        ['#b9e6d6', '#ffbfd5', '#ee7893'],
    ][v];
    const extra = [
        '',
        '<path d="M24 24Q25 5 42 7Q60 9 61 22L75 25Q66 31 45 26Z" fill="#5291cc"/><path d="M30 20Q42 16 60 21" fill="none" stroke="#295b97" stroke-width="2.2"/>',
        '<path d="M17 37Q14 32 24 33L40 34Q44 35 42 42Q38 56 24 49ZM48 34H71Q76 34 73 40L67 49Q54 55 50 44Z" fill="#24252d"/><path d="M37 37H54" stroke="#24252d" stroke-width="4"/>',
        '<g transform="translate(25 21) rotate(-18)" fill="#fcfcf1"><ellipse rx="5" ry="13"/><ellipse rx="13" ry="5"/><circle r="5" fill="#ffd45e"/></g>',
        '<path d="M28 68Q4 39 28 17Q52 -2 71 24" stroke="#384353" stroke-width="6" fill="none"/><rect x="15" y="39" width="17" height="25" rx="8" fill="#4a5264"/><rect x="65" y="39" width="13" height="23" rx="6" fill="#4a5264"/>',
    ][v];
    const svg =
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96"><path fill="' +
        bg +
        '" d="M0 0H96V96H0Z"/>' +
        '<path fill="' +
        plates +
        '" d="M22 34L10 26Q7 23 13 21L28 18L24 9Q23 5 31 8L46 15L39 34ZM21 40L6 44Q2 46 7 50L21 57L6 63L20 72Z"/>' +
        '<path fill="' +
        skin +
        '" d="M11 99Q6 82 16 63C25 45 9 26 34 15C52 6 67 16 69 34C96 34 98 61 75 65L67 66Q76 79 77 99Z"/>' +
        '<path fill="#fff2e3" d="M40 98Q39 67 64 69Q76 77 76 98Z"/>' +
        '<ellipse cx="43" cy="37" rx="3.9" ry="5.6" fill="#392229"/><ellipse cx="62" cy="35" rx="3.4" ry="5" fill="#392229"/>' +
        '<ellipse cx="33" cy="49" rx="7" ry="4" fill="#fb83a7"/><circle cx="76" cy="42" r="1.8" fill="#af5975"/>' +
        '<path d="M51 50Q61 62 84 53M28 70Q48 70 45 80Q44 85 31 81" fill="' +
        skin +
        '" stroke="#702c44" stroke-linecap="round" stroke-width="2.5"/>' +
        extra +
        '</svg>';
    return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
}
export function portrait(name) {
    if (/^(?:m[o0]m[o0]|摸摸|莫莫)(?:$|[^a-z])/i.test(name.normalize('NFKC'))) return momo(name);
    const group = [
        [/地铁|交通|铁路/, 'train shanghai night'],
        [/新闻|发布|城市|日报|晚报/, 'shanghai alley tokyo'],
        [/乐队|音乐|唱片/, 'user10 user23 record'],
        [/图书|书店/, 'books desk'],
        [/咖啡/, 'coffee cafe'],
        [/狗|汪汪|薯条|小熊/, 'user19 user20 dog puppy'],
        [/看海|浪花|海风/, 'user25 sea'],
        [/画画|颜料|画笔/, 'user21 camera'],
    ].find(([pattern]) => pattern.test(name));
    return photo(pick(name, group ? group[1].split(' ') : people));
}
const matches = [
    [/拿铁|咖啡|美式/, 'coffee cafe'],
    [/奶茶|红茶|下午茶/, 'tea'],
    [/饺|包子|早茶/, 'dumpling'],
    [/蛋糕|甜点|甜品/, 'cake'],
    [/面包|烘焙/, 'bread'],
    [/拉面|拌面|面馆|汤面/, 'noodles'],
    [/早餐|早饭|早午餐/, 'breakfast'],
    [/蔬菜|沙拉|减脂餐/, 'kitchen'],
    [/小狗|狗狗|金毛|小犬/, 'puppy dog'],
    [/玫瑰/, 'rose'],
    [/花海|花店|花束|樱花|春天|花开/, 'bloom cherry'],
    [/大雪|下雪|雪景/, 'snow'],
    [/落日|日落|晚霞|黄昏/, 'sunset'],
    [/海边|大海|沙滩|海岸|海浪|看海/, 'sea water'],
    [/下雨|雨天|雨夜|暴雨/, 'rain cloud'],
    [/夜空|星空/, 'sky'],
    [/上海|外滩|黄浦江/, 'shanghai'],
    [/夜景|霓虹|夜色/, 'japan night'],
    [/东京|日本/, 'tokyo alley'],
    [/街景|街道|路口|街头/, 'alley'],
    [/江边|江畔|湖边|河边|河岸/, 'river'],
    [/山谷|登山|山顶|山里|云海|徒步|山景/, 'hills'],
    [/公园|树|森林|郊游|露营/, 'forest road'],
    [/列车|火车/, 'train'],
    [/书店|图书|读书|阅读/, 'books'],
    [/穿搭|衣服|衣柜/, 'clothes'],
    [/家居|客厅|装修/, 'room'],
    [/办公|公司|工位/, 'desk'],
    [/吉他|排练/, 'record'],
    [/演唱|音乐节|演出|舞台/, 'music live'],
    [/电影|影院/, 'cinema'],
    [/跑步|夜跑|运动鞋/, 'running'],
    [/相机|摄影器材/, 'camera'],
];
export function scenePhoto(e) {
    if (!e || e.media || (e.app !== 'xhs' && e.app !== 'weibo') || (!e.background && !e.note && !e.source))
        return '';
    const desc = [e.note, e.title, e.text].filter(Boolean).join(' ');
    if (/自拍|合照|合影|肖像|人像|证件照|聊天截图|聊天记录|结婚照/.test(desc)) return '';
    // If the author described a photo, don't substitute a different object mentioned in the caption.
    const group = matches.find(([re]) => re.test(e.note || desc))?.[1];
    if (group) return photo(pick(e.id || desc, group.split(' ')));
    return '';
}
export const topicKey = (t) => t.toLowerCase().replace(/[\s#＃，。？！、.,!?]/g, '');
export function chartTitles(raw, publicPosts = [], seed = '') {
    let data = String(raw || '')
        .replace(/<think>[\s\S]*?<\/think>/gi, '')
        .replace(/^```(?:json)?\s*|\s*```$/g, '')
        .trim();
    let rows;
    try {
        const obj = JSON.parse(data);
        rows = obj.topics || obj;
    } catch {
        rows = data.startsWith('[')
            ? Array.from(data.matchAll(/"([^"\n]{3,60})"\s*[,\]]/g), (m) => m[1])
            : data.split('\n');
    }
    const unique = new Map();
    function add(value) {
        const title = clean(value, 64)
            .replace(/^\s*(?:第?\d{1,2}[.、)）\s]|[-*])\s*/, '')
            .replace(/[#＃]/g, '')
            .trim();
        const key = topicKey(title);
        if (
            !unique.has(key) &&
            key.length >= 3 &&
            title.length <= 34 &&
            !/[<>\[\]{}"]|https?:|^\s*(?:以下是|热搜榜单|微博热搜榜)/i.test(title)
        )
            unique.set(key, title);
    }
    if (Array.isArray(rows)) for (const t of rows) add(typeof t === 'string' ? t : t?.title || t?.topic);
    const generated = unique.size;
    for (const e of publicPosts) if (!e.topic && !e.background) add(e.title || e.text?.split(/[。\n]/)[0]);
    const salt = parseInt(hash(seed), 36);
    for (const t of [...topics].sort((a, b) => parseInt(hash(a + salt), 36) - parseInt(hash(b + salt), 36)))
        add(t);
    return { titles: [...unique.values()].slice(0, 50), generated: Math.min(generated, 50) };
}
export function formatCount(n) {
    return n >= 10000 ? (n / 10000).toFixed(1).replace(/\.0$/, '') + '万' : String(n);
}
export function heat(title, i) {
    return Math.floor((3450000 / Math.pow(i + 1, 0.85)) * (1 + (parseInt(hash(title), 36) % 25) / 2000));
}
export const batchSize = 6;
export function socialPrompt(app, query, seen, topic, need = batchSize) {
    const task = topic
        ? '围绕微博热搜 #' +
          JSON.stringify(topic) +
          '# 写不同立场的讨论，交代缘由，让当事人、围观者和本地人各有看法。'
        : (app === 'xhs'
              ? '写小红书笔记，每篇有标题、具体照片描述和完整正文。混搭日常记录、好用经验、求助帖，穿插真实口吻的 momo、momo（潜水版）之类的匿名网友。'
              : '写微博，长短不同，混搭本地新鲜事、随手拍和吐槽，不强求标题和配图。') +
          (query ? '只写与搜索词 ' + JSON.stringify(query) + ' 有关的内容。' : '');
    return (
        '这是剧情中的' +
        (app === 'xhs' ? '小红书' : '微博') +
        '。本次请生成恰好 ' +
        need +
        ' 条新动态。' +
        task +
        '符合角色卡的年代、地点、圈子和近期公开事件。发帖人可以是虚构陌生网友，也可有卡中合理知情的 NPC，用其原名。不要把每个人都写成主角的熟人。每条都写完整的正文和不重复的细节，避免广告、套话和流水账。' +
        '每条配 2 至 4 条有昵称、具体内容和赞数的评论，至少一位路人发言，其他人或作者接话、追问、反驳或玩梗。作者回复时 from 填作者原名，replyTo 填前面评论者的昵称。让赞数和发布时间有落差。' +
        '只返回 JSON 数组，每条格式 {"from":"昵称","title":"标题","text":"完整正文","image":"画面描述","likes":126,"minutesAgo":17,"comments":[{"from":"网名","text":"具体评论","likes":12},{"from":"昵称","replyTo":"网名","text":"针对评论的回复","likes":3}]}。' +
        '不要重复以下内容 ' +
        JSON.stringify(seen) +
        '。不替玩家发言，不泄露私聊、隐私、旁白或未公开情节，不输出网址。'
    );
}
export function chartPrompt(old) {
    return (
        '为当前角色卡所在世界写微博热搜榜，按热度列出恰好50个不同话题，每行仅4至18个汉字，不要编号和解释。前十至少三项用到设定里的真实地名、机构、作品、行业或公开事件；其余在同一时代混合民生、突发、娱乐、地方生活、体育、网络梗。像人们会搜索的短语。不要泄露私聊、玩家身份、未公开情节和角色秘密，不要把普通人物写成明星。避免照搬上榜旧词 ' +
        JSON.stringify(old.slice(0, 12))
    );
}
