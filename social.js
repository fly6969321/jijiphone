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
export const artNames =
    'alley bloom books bread breakfast cafe cake camera cherry cinema clothes cloud coffee desk dog dumpling forest hills japan kitchen live music night noodles puppy rain record river road room rose running sea shanghai sky snow sunset tea tokyo train water'.split(
        ' ',
    );
const pick = (s, items) => items[parseInt(hash(s), 36) % items.length];
const photo = (key) => new URL('./social/' + key + '.jpg', import.meta.url).href;
export const portrait = (name) =>
    photo(
        /地铁|交通|铁路/.test(name)
            ? 'train'
            : /新闻|发布|城市|日报|晚报/.test(name)
              ? 'alley'
              : /乐队|音乐|唱片/.test(name)
                ? 'record'
                : /图书|书店/.test(name)
                  ? 'books'
                  : /咖啡/.test(name)
                    ? 'coffee'
                    : pick(
                          name,
                          artNames.filter((x) => x !== 'live'),
                      ),
    );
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
export function socialPrompt(app, query, seen, topic) {
    const task = topic
        ? '围绕微博热搜 #' +
          JSON.stringify(topic) +
          '# 生成三条互相独立、观点各异的讨论。先写具体缘由，再写目击者或当事人的回应和普通人的吐槽。'
        : (app === 'xhs'
              ? '生成三篇小红书笔记，有可操作的经验、日常记录或求助，各配有具体细节的图片描述。'
              : '生成三条微博，长短不同，有新鲜事、随手拍或有趣吐槽，不强求标题和配图。') +
          (query ? '围绕搜索词 ' + JSON.stringify(query) : '');
    return (
        task +
        '必须贴合当前角色卡的时代、地名、圈子与近期公开事件，让其中的熟人自然出现，不要把每条都写成主角新闻。每人用不同的口语和网名，要有细节和分歧，避免营销腔。根据热度给每条不同的点赞数和发布时间（距现在几分钟），每条至少两条具体热评，可以有楼主回复。仅返回 JSON 数组，示例格式 [{"from":"作者昵称","title":"标题","text":"正文","image":"可选画面描述","likes":126,"minutesAgo":17,"comments":[{"from":"网名","text":"评论原文","likes":12}]}]。不重复 ' +
        JSON.stringify(seen) +
        '。不代替玩家发言，不泄露私聊、隐私、旁白或未公开情节。不要输出链接。'
    );
}
export function chartPrompt(old) {
    return (
        '为当前角色卡所在世界写微博热搜榜，按热度列出恰好50个不同话题，每行仅4至18个汉字，不要编号和解释。前十至少三项用到设定里的真实地名、机构、作品、行业或公开事件；其余在同一时代混合民生、突发、娱乐、地方生活、体育、网络梗。像人们会搜索的短语。不要泄露私聊、玩家身份、未公开情节和角色秘密，不要把普通人物写成明星。避免照搬上榜旧词 ' +
        JSON.stringify(old.slice(0, 12))
    );
}
