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
// Keys are an allow-list of photos actually bundled with the extension. The
// model selects a subject, never a URL. road.jpg and river.jpg are the same shot.
const subjects = {
    palette: '眼影盘和化妆刷',
    blush: '腮红粉饼和眼影盘',
    makeup: '口红、腮红和化妆刷',
    skincare: '紫色护肤品',
    nails: '深色美甲',
    corgi: '橘色背景的小柯基',
    dogs: '两只狗在户外奔跑',
    bouquet: '婚礼捧花',
    love: '几只手比出 LOVE',
    hearts: '粉色爱心灯光',
    tapes: '一墙磁带',
    coffeeshop: '咖啡馆内景',
    coffee: '几杯拉花咖啡',
    cafe: '咖啡店门头',
    tea: '热饮饼干',
    dumpling: '水饺',
    cake: '巧克力蛋糕',
    bread: '欧包',
    noodles: '一碗面',
    breakfast: '煎蛋吐司',
    kitchen: '蔬菜沙拉',
    puppy: '小狗',
    dog: '金毛',
    rose: '玫瑰',
    bloom: '郁金香',
    cherry: '樱花',
    snow: '积雪的小路',
    sunset: '落日',
    sea: '傍晚海滩',
    water: '晴天海浪',
    rain: '雨夜撑伞',
    cloud: '阴云',
    sky: '星空',
    shanghai: '外滩天际线',
    night: '城市夜色',
    japan: '霓虹街道',
    tokyo: '日文灯牌',
    alley: '东京塔',
    river: '林间河流',
    hills: '山湖',
    forest: '林间小路',
    train: '火车',
    books: '一排书',
    clothes: '衣架上的上衣',
    room: '客厅',
    desk: '办公楼走廊',
    record: '吉他',
    music: '舞台歌手',
    live: '演出观众',
    cinema: '电影院座椅',
    running: '跑步鞋',
    camera: '相机',
};
const matches = [
    [/美甲|甲油|指甲油|穿戴甲/, 'nails'],
    [/保湿|水乳|爽肤水|乳液|护肤|防晒霜|精华液|面霜/, 'skincare'],
    [/眼影|眼妆|眼线/, 'palette'],
    [/化妆刷|刷子套装/, 'palette makeup'],
    [/粉饼|修容|高光盘|底妆|定妆/, 'blush'],
    [/口红|唇釉|唇膏/, 'makeup'],
    [/腮红/, 'blush makeup'],
    [/彩妆|化妆品|美妆|化妆包|化妆台|妆容/, 'makeup palette blush'],
    [/柯基/, 'corgi'],
    [/两只狗|两只小狗|俩狗|狗狗奔跑|遛两只|狗狗赛跑/, 'dogs'],
    [/捧花|婚礼花束|手捧花/, 'bouquet'],
    [/手势爱心|手比.{0,3}love|love手势/i, 'love'],
    [/爱心灯|心形灯|粉色爱心|爱心光斑/, 'hearts'],
    [/录音带|磁带|卡带/, 'tapes'],
    [/咖啡(馆|店|厅)(内|里|座位)|咖啡店装修|咖啡馆环境/, 'coffeeshop'],
    [/店招|门头|咖啡馆|咖啡店|咖啡厅|café|\bcafe\b/i, 'cafe coffeeshop coffee'],
    [/拿铁|咖啡|美式|拉花|卡布奇诺|coffee|latte/i, 'coffee cafe'],
    [/奶茶|红茶|下午茶|热饮|饼干|茶杯/, 'tea'],
    [/饺|早茶|点心铺/, 'dumpling'],
    [/蛋糕|甜点|甜品|巧克力|cake/i, 'cake'],
    [/面包|烘焙|欧包|面包房/, 'bread'],
    [/拉面|拌面|面馆|汤面|冷面|面条|牛肉面|浇头|一碗面|ramen/i, 'noodles'],
    [/早餐|早饭|早午餐|吐司|煎蛋|brunch/i, 'breakfast'],
    [/蔬菜|沙拉|减脂餐|轻食/, 'kitchen'],
    [/小狗|狗狗|金毛|小犬|遛狗|狗子|幼犬|汪星人|puppy/i, 'puppy dog corgi dogs'],
    [/玫瑰/, 'rose'],
    [/樱花|樱树/, 'cherry'],
    [/花海|花店|花束|郁金香|公园的花|鲜花|花开|花市/, 'bloom cherry rose'],
    [/大雪|下雪|雪景|积雪|初雪|雪地|暴雪|飘雪/, 'snow'],
    [/海边|大海|沙滩|海岸|海浪|看海|海滩|海风|海水|海岛|海景|海面|海湾|beach|ocean/i, 'sea water'],
    [/落日|日落|晚霞|黄昏|夕阳|火烧云|暮色|傍晚|朝霞|sunset/i, 'sunset'],
    [/下雨|雨天|雨夜|暴雨|撑伞|雨伞|雨中|雨季|雨幕/, 'rain'],
    [/阴天|阴云|乌云|雷暴|暴风雨/, 'cloud'],
    [/夜空|星空|银河|观星|繁星|流星/, 'sky'],
    [/上海|外滩|黄浦江|陆家嘴/, 'shanghai'],
    [/东京塔/, 'alley'],
    [/东京|日本|新宿|涩谷/, 'tokyo japan'],
    [/夜景|霓虹|夜色|夜街|夜市|深夜的街|夜晚的街|华灯|灯火|城市街头|高楼|城市天际线|写字楼外/, 'night japan'],
    [/江边|江畔|河边|河岸|河流|溪流|小溪|湖畔/, 'river'],
    [/山谷|登山|山顶|山里|云海|徒步|山景|雪山|群山|湖边|湖泊|山湖|山峰|爬山/, 'hills'],
    [/公园|树木|树林|森林|林间|郊游|露营|林荫|绿道|林子|山林/, 'forest'],
    [/列车|火车|铁轨|站台|铁路|绿皮车/, 'train'],
    [/书店|图书|书架|读书|阅读|课本|教材|考研|自习|旧书|备考|教辅|书本/, 'books'],
    [/穿搭|衣服|衣柜|衣架|衣橱|上衣|短袖|服装店|衬衫|换季|衣帽间/, 'clothes'],
    [/家居|客厅|装修|沙发|出租屋|租房|搬家|新家|看房|公寓内/, 'room'],
    [/办公|公司|工位|会议室|写字楼|走廊|加班|上班|打工人|实习生/, 'desk'],
    [/吉他|排练|琴房|乐器|乐队/, 'record'],
    [/演唱|音乐节|演出|舞台|观众席|livehouse|乐迷|歌手|音乐会/i, 'music live'],
    [/电影|影院|放映厅|影厅/, 'cinema'],
    [/跑步|夜跑|运动鞋|晨跑|马拉松|跑鞋|慢跑/, 'running'],
    [/相机|摄影器材|单反|微单|胶片机/, 'camera'],
];
const privatePhoto =
    /自拍|合照|合影|肖像|人像|证件照|截图|聊天记录|结婚照|正脸|情侣照|手写信|证书|二维码|票根|船票特写|手臂试色|上唇效果|上脸效果|妆前妆后/;
export function useGallery(p, e) {
    return (
        e?.app === 'xhs' &&
        e.background &&
        !e.source &&
        e.from !== p.main &&
        e.from !== p.me &&
        p.prefs.xhsGallery !== false
    );
}
function candidates(e) {
    if (!e || e.media || (e.app !== 'xhs' && e.app !== 'weibo') || (!e.background && !e.note && !e.source))
        return [];
    const desc = [e.note, e.title, e.text].filter(Boolean).join(' ');
    if (privatePhoto.test(desc) || e.coverType === 'text') return [];
    const explicit = Object.hasOwn(subjects, e.subject) ? e.subject : '';
    const match = matches.find(([re]) => re.test(e.note || desc));
    const group = match?.[1].split(' ') || [];
    if (explicit && (!e.note || !match || group.includes(explicit)))
        return [explicit, ...group.filter((k) => k !== explicit)];
    if (group.length) {
        const first = pick(e.id || desc, group);
        return [first, ...group.filter((k) => k !== first)];
    }
    // Older recommendations often have a vague photo description. Only fall
    // back to the body for a general scene, never for a specific close-up.
    if (e.background && e.note && !/特写|近照|近景|手持|海报|收据|门票|菜单|照片里的人/.test(e.note)) {
        return matches.find(([re]) => re.test([e.title, e.text].join(' ')))?.[1].split(' ') || [];
    }
    return [];
}
export function scenePhoto(e) {
    const key = candidates(e)[0];
    return key ? photo(key) : '';
}
export function galleryIndex(p, posts) {
    const urls = new Map(),
        recent = [],
        ordinary = new Set();
    let batch = [];
    const flush = () => {
        if (!batch.length) return;
        // Pick a stable mix for this batch. A like, reload or visit to the
        // detail page must not change a cover.
        const salt = batch[0].galleryBatch || batch[0].id;
        const order = batch
            .map((e) => ({ e, options: candidates(e), rank: parseInt(hash(salt + e.id), 36) }))
            .filter((x) => x.options.length)
            .sort((a, b) => a.rank - b.rank);
        // Preserve explicit photo/text choices. Only vary the fallback for legacy
        // feeds in which every single post has a matching generic picture.
        const count =
            order.length === batchSize && !batch.some((e) => e.subject || e.coverType)
                ? batchSize - 1 - (parseInt(hash(salt), 36) % 3)
                : batch.length;
        const used = new Set();
        for (const { e, options } of order) {
            if (used.size >= count) break;
            const key =
                options.find((k) => !used.has(k) && !recent.includes(k)) || options.find((k) => !used.has(k));
            if (!key) continue;
            used.add(key);
            urls.set(e.id, photo(key));
        }
        recent.push(...used);
        recent.splice(0, Math.max(0, recent.length - 8));
        batch = [];
    };
    for (const e of posts) {
        if (useGallery(p, e)) {
            if (batch.length && e.galleryBatch !== batch[0].galleryBatch) flush();
            batch.push(e);
            if (batch.length === batchSize) flush();
        } else if (p.prefs.stockPhotos) {
            const key = candidates(e).find((k) => !ordinary.has(k));
            if (key) {
                ordinary.add(key);
                urls.set(e.id, photo(key));
            }
        }
    }
    flush();
    return urls;
}

const interests = [
    '美妆试色、持妆体验',
    '美甲或理发翻车',
    '穿搭和旧衣改造',
    '护肤空瓶回购',
    '宠物怪癖和日常抓拍',
    '救助或领养后续',
    '情侣间的小事和相处烦恼',
    '约会记录',
    '朋友之间的尴尬瞬间',
    '家人趣事',
    '搭子招募',
    '婚礼筹备',
    '合租、搬家和房间改造',
    '打工人的午饭',
    '本地探店',
    '做饭失败和补救',
    '街拍与随手记',
    '散步路线和短途出游',
    '学生日常',
    '转行和兼职',
    '二手交换',
    '通勤见闻',
    '演出和追星',
    '手作过程',
    '游戏和小众爱好',
    '读书或影视讨论',
    '运动打卡',
    '方言和习俗',
    '节庆活动',
    '生活成本和价格变化',
    '新手求助',
    '街坊互助',
];
const audiences = [
    '从没见过的普通网友的日常',
    '本地人和外地人的不同经历',
    '同好圈的分享和争论',
    '熟人的近况穿插在陌生人的笔记里',
    '角色本人的随手分享或评论',
    '路人发帖，熟人偶尔在下面接话',
    '与主线无关的热门话题',
    '附近学校、店铺和工作场所的趣事',
];
export function notePlan(seed, gallery, date, previous) {
    const order = (list) => [...list].sort((a, b) => parseInt(hash(seed + a), 36) - parseInt(hash(seed + b), 36));
    const topics = order(interests).slice(0, 9);
    const unused = Object.keys(subjects).filter((k) => !previous.has(k));
    const pool = order(unused).concat(order([...previous]).filter((k) => Object.hasOwn(subjects, k)));
    const options = pool.map((k) => k + '=' + subjects[k]).join('、');
    return [
        '故事时间 ' +
            date +
            '。把这里当成角色生活的世界。想想本世界独有的生活习惯、物价、交通、季节或审美会怎样影响普通人的一天。让细节自然露出来，不必篇篇点地名、介绍设定或复述剧情。',
        '这次可以多看看' +
            pick(seed + 'people', audiences) +
            '。发帖人和评论者可以是陌生网友、卡里的 NPC 或角色本人，随机穿插，不限人数。整批只有路人也可以。陌生人有自己的生活，不知道主角的私事。',
        '选题灵感有' +
            topics.join('、') +
            '。可以另想，别按顺序套题。先看这个时代和环境下什么事会发生。搜索时以搜索词为准。',
        '像本人拿手机随手发的。有人只想晒一张照片，有人来问一句，有人认真写了用过几个月的感受。标题别把正文再说一遍。语气、篇幅、表情和话题标签随人而变。评论抓住帖里的一个细节聊，追问、补充、开玩笑或有不同看法都行。别让所有作者用同一种口头禅。',
        gallery
            ? '图文和文字帖随机穿插。有贴切的照片时，在笔记里加 subject，填下列英文代号，image 写照片里的画面。同一张图只用一次。选不到合适的图，或本人只想说几句，就把 subject 填 text，image 留空。先写想分享的内容，再选图，不要为了配图换话题。可选照片 ' +
              options +
              '。'
            : '图文和文字帖随机穿插。文字帖的 image 留空。',
    ].join('\n');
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
              ? '写小红书笔记，每篇都有标题和正文。昵称各有特点，偶尔能见到 momo 一类的匿名网友。'
              : '写微博，长短不同，混搭本地新鲜事、随手拍和吐槽，不强求标题和配图。') +
          (query ? '只写与搜索词 ' + JSON.stringify(query) + ' 有关的内容。' : '');
    return (
        '这是剧情中的' +
        (app === 'xhs' ? '小红书' : '微博') +
        '。本次请生成恰好 ' +
        need +
        ' 条新动态。' +
        task +
        (app === 'xhs'
            ? '角色本人发帖或留言时，from 填当前角色卡的完整名称。'
            : '符合角色卡的年代、地点、圈子和近期公开事件。发帖人可以是虚构陌生网友，也可有卡中合理知情的 NPC，用其原名。不要把每个人都写成主角的熟人。每条都写完整的正文和不重复的细节，避免广告、套话和流水账。') +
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
