// Prefer the model's structured event. For unmarked prose, use only actions
// actually described in the visible story. Quoted captions are data, not events.
import { inboxName, inboxRecord } from './inbox.js';
import { parseApp } from './world.js';
import { cash, decode } from './messages.js';
import { paymentInProse, receiptInProse, storyPeer, playerSubject, transferScene } from './story-payments.js';

const platform = { 朋友圈: 'moment', 微博: 'weibo', 小红书: 'xhs' };
const published =
    /^(.{0,28}?)(?:发布|发|晒|更新|分享|转发|上传|贴)(?:了|出了|好了)(?:自己[的]?|一|个|新|条|篇|则|张|最新的|新的)*(朋友圈|微博|小红书)(?:动态|笔记|帖子|博文)?/u;
const done = /^(.{0,28}?)(?:发|更新|分享)(?:了)?(朋友圈|微博|小红书)(?:了|啦)/u;
const onPlatform =
    /^(.{0,28}?)在(朋友圈|微博|小红书)(?:上|里)?(?:发布|发|晒|更新|分享|转发|上传|贴)(?:了|出了|好了)(?:一|个|新|条|篇|则|张|新的)*(?:动态|笔记|博文|微博|帖子|朋友圈|自拍照?|照片)?/u;
const toPlatform =
    /^(.{0,28}?)(?:把|将)?((?:刚才|之前|刚发的|刚拍的|刚刚|给你发的|的|那|这|一|张)*(?:自拍照?|照片|合照|图片))?(?:发|晒|分享|发布|传|转发)(?:到|上)(?:了)?(朋友圈|微博|小红书)(?:上|里)?(?:了|啦)?/u;
const visiblePost =
    /^(?:.{0,12}?(?:在|打开))?(朋友圈|微博|小红书)(?:上|里)?(?:刷到|看到|弹出|出现)了?(?:一[条篇则])?[@＠]?([\p{L}\d._·-]{1,16}?)(?:刚刚?|新)?(?:发布|发|晒|更新)?的(?:一[条篇则])?(?:动态|笔记|帖子|博文|微博|朋友圈)/u;
const product =
    /^(.{0,20}?)在(外卖|美团外卖|美团|饿了么|购物|淘宝|京东|天猫)(?:上|里)?(?:给你|帮你|替你|为你)?(下单|点|买|订|分享|推荐|看中)了(?:一[份杯个盒件单套])?\s*[：:]?\s*\uE000(\d+)\uE001/u;
const refusal =
    /如果|要是|假如|假装|打算|准备|想要|本来|听说|声称|以为|似乎|好像|是不是|差点|差一点|要不要|没有|并未|并没|还没|并非|要他|让他|让她|未曾|昨天|上次|曾经|仅自己|私密|不可见|屏蔽|对你隐藏|撤回|删除|删掉|发错|失败|草稿|[？?]|[吗么嘛]$/u;
const mods =
    /(?:随后|然后|接着|于是|还|也|又|就|刚|刚才|顺便|顺手|随手|直接|已经|悄悄地?|默默地?|偷偷地?|还真|果然|立刻|马上|又一次|终于|真的|飞快地?|点开手机|拿起手机|掏出手机|低头|笑着|并)+$/u;
function speaker(prefix, me, narrator, user) {
    const name = prefix
        .trim()
        .replace(mods, '')
        .replace(/^[@＠]/, '');
    if (user) return ['我', me].includes(name) ? me : '';
    if (!name || ['他', '她', '自己', '对方', '我', narrator].includes(name)) return narrator;
    if (
        name === me ||
        /[不没别要想你会该能让给他她我才等打算计划先前说告诉的将把看像又和都还就竟曾正当只着了已在到时]/u.test(
            name,
        )
    )
        return '';
    return /^(?:[\p{Script=Han}·]{2,5}|[a-zA-Z][\w.-]{1,20})$/u.test(name) ? name : '';
}
function caption(tail, words) {
    const explicit = tail.match(
        /^(?:[，,。；\s]*)(?:(?:配文|文案|正文|标题|内容|文字|写道|写着|写的是|配字|配了一句)(?:是|为|写着|只有)?\s*)?[：:]?\s*\uE000(\d+)\uE001/u,
    );
    if (explicit) return words[explicit[1]] || '';
    const direct = tail.match(
        /^(?:[，,\s]*(?:配文|文案|正文|标题|内容|配字)(?:是|为)?)?\s*[：:]\s*([^\n\uE000\uE001]{1,1000})$/u,
    );
    return direct?.[1]?.trim() || '';
}
// Match reactions only to the player's own post, never to somebody else's feed.
export function storyReaction(d, me, from, time = '') {
    const app = { moment: 'moment', xhs: 'xhs', weibo: 'weibo', ...platform }[d.app];
    if (!['moment', 'xhs', 'weibo'].includes(app) || !from || from === me) return [];
    const comment = typeof d.comment === 'string' ? d.comment.trim().slice(0, 400) : '';
    const reaction = {
        from,
        owner: me,
        author: me,
        time,
        reaction: true,
        platform: app,
        postText: typeof d.postText === 'string' ? d.postText.trim().slice(0, 100) : '',
    };
    const items = [];
    if (d.like === true) items.push({ ...reaction, kind: 'like', on: true, text: '' });
    if (comment && !/<!--|data:image|<[/]?(script|style|iframe)\b/i.test(comment))
        items.push({ ...reaction, kind: 'comment', text: comment });
    return items;
}
// Other apps share a read-only event view. The story controls plain text only.
export function appRecord(d, owner, from, time = '') {
    const inbox = inboxName(['app', 'notice'].includes(d.type) && typeof d.app === 'string' ? d.app.trim() : d.type);
    if (inbox) return inboxRecord(d, inbox, owner, from, time);
    const channel = { sms: '短信', 短信: '短信', call: '电话', 电话: '电话' }[d.type] || d.app;
    if (!['sms', '短信', '电话', 'call', 'app', 'notice'].includes(d.type) || typeof channel !== 'string') return;
    const name = channel.trim().slice(0, 24);
    const title = typeof d.title === 'string' ? d.title.trim().slice(0, 80) : '';
    const raw = d.text || d.content || (name === '电话' && d.status);
    const text = typeof raw === 'string' ? raw.trim().slice(0, 1000) : '';
    if (
        !name ||
        !(text || title) ||
        /[<>\n\r]/.test(name) ||
        /<!--|<\/?(?:script|iframe|style)\b|data:image/i.test(text + title)
    )
        return;
    const silent =
        d.notify === false ||
        from === owner ||
        (d.notify !== true && !['短信', '电话', '邮件'].includes(name) && d.type !== 'notice');
    const record = { kind: 'record', channel: name, from, owner, title, text, time, silent };
    if (name === '电话') {
        if (['微信', 'wechat', '微信语音'].includes(d.app)) record.wechat = true;
        if (typeof d.status === 'string' && d.status !== raw) record.callStatus = d.status.slice(0, 40);
        if (['browse', 'view', '浏览', '查看'].includes(d.action)) record.browsing = true;
    }
    return record;
}
export function eventKey(e) {
    if (e.kind === 'friendAccept') return JSON.stringify([e.kind, e.owner, e.to]);
    if (e.kind === 'record' && e.channel === '短信')
        return JSON.stringify([e.channel, e.from, e.to || e.owner, e.text]);
    if (e.kind === 'msg') {
        const message = e.format ? e : decode(e.text);
        const content = cash(message)
            ? message.cents
            : (message.note || message.text).normalize('NFKC').replace(/\s+/g, ' ').trim().replace(/。$/, '');
        return JSON.stringify([e.owner, 'msg', e.from, e.to, message.format || 'text', content]);
    }
    return JSON.stringify([
        e.owner,
        e.app || e.kind,
        e.kind,
        e.from,
        e.kind === 'trend' ? e.title : e.platform || e.channel || '',
    ]);
}
function acceptedFriend(clause, me, narrator, user) {
    if (!narrator || !/通过|同意|加上|扫码加了|添加成功|成为.{0,3}好友|互加/.test(clause)) return;
    const s = clause.replace(/[。！!；;]+$/u, '').replace(/\s+/g, '');
    if (/打算|等待|等到|还未|拒绝|想起|回忆|取消|之前|当时|上次|别人|失败|拒收|还没|没有|不想|并未|提醒他/.test(s)) return;
    const own = s.match(/^(.{0,15}?)(?:通过了?|同意了?)(.{1,16}?)的(?:微信)?好友(?:申请|验证|请求)$/u);
    const added = s.match(/^(.{0,12}?)(?:扫码加了|(?:扫码)?(?:互加了|加上了?|添加了))(.{1,16}?)的微信(?:好友)?$/u);
    let peer;
    if (added && playerSubject(added[1], me, user)) peer = storyPeer(added[2], narrator);
    else if (own && playerSubject(own[1], me, user)) peer = storyPeer(own[2], narrator);
    else if (!user && own && ['你', me].includes(own[2])) peer = speaker(own[1], me, narrator, false);
    else if (/^(?:你们|两人|双方|彼此|我们)(?:终于|已经|成功|正式|顺利)?(?:互加了|加上了|成为了?)(?:微信好友|微信|好友)$/.test(s) ||
        /^(?:微信)?好友(?:申请|验证)?(?:已|已经)?通过了?$/.test(s) ||
        /(?:屏幕|手机|微信).{0,16}(?:跳出|显示|弹出)(?:了)?(?:微信)?好友(?:申请|验证)?(?:已)?通过(?:的)?(?:通知|提示|消息)$/.test(s)) peer = narrator;
    if (!peer || peer === me) return;
    return { kind: 'friendAccept', from: me, to: peer, owner: me, time: '', confirmed: true };
}
// A concrete inbound request only. Scanning, exchanging numbers, hypothetical
// dialogue and the player's own actions do not create a verification gate.
function friendRequest(clause, next, words, me, narrator) {
    if (!/好友|加.*微信/.test(clause)) return;
    // Match only the player as recipient, never a request sent to a third party.
    const target = clause.replace(/\{\{user\}\}|\buser\b/gi, '你');
    const text = me && me !== '我' ? target.replaceAll(me, '你') : target;
    const sent = text.match(
        /^(.{0,18}?)(?:刚刚?|第一次|首次)?(?:在微信上?)?(?:向[你我]|给[你我]|对[你我])?(?:发送|发来|发出|发起|提交|递交|发了)(?:了)?(?:一[条个份则])?(?:新的?)?(?:微信)?(?:添加)?好友(?:验证(?:申请|请求|消息)?|申请|请求)(?:消息)?(?=[，。：:！!\s\uE000]|$)/u,
    );
    const received = text.match(
        /^(?:[你我]的?)?(?:微信(?:里|上)?)?(?:收到|弹出|跳出)(?:了)?(?:一[条个份则])?(?:来自)?(.{1,16}?)的(?:微信)?好友(?:验证)?(?:申请|请求)/u,
    );
    const added = text.match(/^(.{1,16}?)(?:第一次|首次)?(?:添加|加)了[你我](?:的)?微信(?:好友)?(?=[。，,！!\s]|$)/u);
    const applied = text.match(/^(.{0,16}?)(?:在微信上?)?申请添加[你我]为(?:微信)?好友(?=[。，,！!\s]|$)/u);
    const match = sent || received || added || applied;
    if (!match || /没|不曾|从未|希望|打算|不想|取消|拒绝|通过了|已经是|原本是|之前|那天|当时|回忆|想起|记得|当初/.test(text)) return;
    if (/.向|.给|.对|.替|.为|帮|提醒|通知|系统|手机/.test(match[1])) return;
    const from = speaker(match[1], me, narrator, false);
    if (!from || from === me) return;
    let tail = text.slice(match[0].length).trim();
    if (!tail && /^(?:验证|附言|留言)/.test(next || '')) tail = next;
    const note = caption(tail.replace(/^(?:验证(?:消息|信息|内容)?|附言|留言)(?:是|为|写着|写的是)?/u, ''), words);
    return { kind: 'friendRequest', owner: me, from, to: me, time: '', text: note.slice(0, 160) };
}

export function visibleAppText(visible) {
    return visible
        .replace(
            /<(think|thinking|analysis|reasoning|script|style|summary|details)\b[^>]*>[\s\S]*?(?:<\/\1>|$)/gi,
            '',
        )
        .replace(/<!--[\s\S]*?(?:-->|$)|\x60{3}[\s\S]*?(?:\x60{3}|$)/g, '')
        .replace(/<br\s*\/?>|<\/(?:div|p)>/gi, '\n')
        .replace(/<[^>]+>|[\uE000\uE001*]/g, '');
}

export function storyApps(visible, me, narrator, user, tagged = []) {
    if (
        !/朋友圈|微博|热搜|热榜|群聊|群里|群内|群中|小红书|外卖|美团|饿了么|购物|淘宝|京东|天猫|微信|好友|申请添加|消息|语音|红包|转账|转了|转给|转去|转过去|收款|网易云|音乐|播放|短信|电话|备忘录|日历|闹钟/.test(
            visible,
        )
    )
        return [];
    const words = [];
    const text = visible.replace(
        /“([^”]{1,1200})”|「([^」]{1,1200})」|《([^》]{1,1200})》|『([^』]{1,1200})』|"([^"\n]{1,1200})"/gu,
        (_, a, b, c, d, e) => '\uE000' + (words.push((a || b || c || d || e).trim()) - 1) + '\uE001',
    );
    const result = [],
        keys = new Map();
    for (const e of tagged) {
        const key = eventKey(e);
        keys.set(key, (keys.get(key) || 0) + 1);
    }
    function add(item) {
        if (!item) return;
        const key = eventKey(item);
        // One annotation accounts for just one matching WeChat action.
        if (keys.get(key)) {
            if (item.kind === 'friendAccept') tagged.find((e) => eventKey(e) === key).prose = true;
            if (item.kind === 'msg' || item.channel === '短信') keys.set(key, keys.get(key) - 1);
            return;
        }
        if (item.kind === 'trend' && tagged.some(
            (e) => e.kind === 'trend' && e.owner === item.owner && e.titles?.includes(item.title),
        )) return;
        // A structured order may use the merchant as its sender while the prose
        // names the person placing it. Treat them as one event.
        if (
            item.app &&
            tagged.some(
                (e) =>
                    e.owner === item.owner &&
                    e.app === item.app &&
                    ((e.title && e.title === item.title) || (e.text && e.text === item.text)),
            )
        )
            return;
        if (item.kind !== 'msg' && result.some((e) => eventKey(e) === key && e.title === item.title && e.text === item.text))
            return;
        result.push({
            ...item,
            prose: true,
            ...(item.from === me || item.kind === 'trend' ? { silent: true } : {}),
        });
    }
    const scene = !user && transferScene(text, me, narrator, words);
    if (scene?.connected && !scene.inferred)
        add({ kind: 'friendAccept', from: me, to: narrator, owner: me, time: '', confirmed: true });
    // Only labelled speech inside a named group can create a spectator
    // bubble. Do not misroute the quote to the narrator's private chat.
    let prose = text;
    if (!user && /微信群|群聊/.test(text)) {
        const group = /(?:微信群聊?|群聊)\s*\uE000(\d+)\uE001(?:里|内|中)?[，,：:\s]*([\p{L}\d·_.-]{1,16}?)(?:发来(?:了)?(?:一条)?消息|发言|回复|说(?:道)?)?\s*[：:]\s*\uE000(\d+)\uE001/gu;
        for (const m of text.matchAll(group)) {
            if (refusal.test(text.slice(Math.max(0, m.index - 24), m.index).split(/[。！？\n]/).at(-1))) continue;
            const title = words[m[1]], from = speaker(m[2], me, narrator, false);
            if (!from || from === me || !title || tagged.some((e) => e.channel === '微信群' && e.title === title)) continue;
            add(inboxRecord({ title, text: words[m[3]], notify: false }, '微信群', me, from, ''));
        }
        prose = text.replace(group, '。');
    }
    for (const sentence of prose.split(/(?<=[。！？!?；;])|(?<=\uE001)(?=[\p{L}])|\n+/u)) {
        if (refusal.test(sentence.trim().replace(/[。！!；;]$/u, ''))) continue;
        if (!user && !/打算|明天再|回忆|计划/.test(sentence) &&
            /(?:微博热搜|热搜榜|热榜)(?:榜|第一|榜首|上|是|了|[：:\s])*[#＃]|[#＃](?:冲上|登上|上)了?(?:微博)?热搜/u.test(sentence)) {
            const titles = [...sentence.matchAll(/[#＃]([^#＃\n]{2,34})[#＃]/gu)].map((m) => m[1]);
            if (titles.length) add(parseApp({ type: 'hot', titles }, me, '微博热搜'));
        }
        const parts = sentence.trim().split(/[，,]/);
        for (let i = 0; i < parts.length; i++) {
            const clause = parts[i].trim();
            const confirmed = acceptedFriend(clause, me, narrator, user);
            if (confirmed) {
                add(confirmed);
                continue;
            }
            const request = !user && friendRequest(clause, parts[i + 1]?.trim(), words, me, narrator);
            if (request) {
                add(request);
                continue;
            }
            const sms =
                !user &&
                clause.match(
                    /^(.{0,24}?)(?:给你发来|给你发|发来)(?:了)?(?:一?条)?短信\s*[：:]\s*\uE000(\d+)\uE001/u,
                );
            const call =
                !user && clause.match(/^(.{0,24}?)(?:给你打来|打来|给你拨来)了?(?:一(?:通|个))?(微信语音(?:电话|通话)?|电话)[。！!]?$/u);
            if (sms || call) {
                const from = speaker((sms || call)[1], me, narrator, false);
                if (from)
                    add(
                        appRecord(
                            sms ? { type: 'sms', text: words[sms[2]] } :
                                { type: 'call', text: call[2] === '电话' ? '来电' : '微信语音来电' },
                            me,
                            from,
                        ),
                    );
                continue;
            }
            const reaction =
                !user &&
                clause.match(
                    /^(.{0,24}?)(?:给|在)你(?:发的|的|最新的|刚发的|最新那条)(朋友圈|微博|小红书)(?:笔记|动态)?(?:下|下面)?(?:点了(?:一个|个)?赞|留了言|评论了?|留言道?)/u,
                );
            if (reaction) {
                const from = speaker(reaction[1], me, narrator, false);
                const like = reaction[0].endsWith('赞');
                const comment = like ? '' : caption(clause.slice(reaction[0].length), words);
                for (const e of storyReaction({ app: reaction[2], like, comment }, me, from)) add(e);
                continue;
            }
            const incoming = clause.match(
                /^(.{0,24}?)(?:发来|发给你|给你发来|给你发|回了你|回复了你|向你发来)(?:了)?(?:一[条段]|[条段])?(微信消息|微信语音|微信|消息|语音)\s*[：:]?\s*\uE000(\d+)\uE001/u,
            );
            if (incoming && !user) {
                const from = speaker(incoming[1], me, narrator, false);
                const text = words[incoming[3]];
                if (from && text && !/^\s*[【\[]/.test(text))
                    add({
                        kind: 'msg',
                        owner: me,
                        from,
                        to: me,
                        text: (incoming[2].includes('语音') ? '[语音] ' : '') + text,
                        time: '',
                    });
                continue;
            }
            const sent = clause.match(
                /^(.{0,20}?)(?:给|向)([\p{L}\d·_]{1,16}?)(?:发了|发送了|回复了|回了|发去|发)(?:一[条段]|[条段])?(微信消息|微信语音|微信|消息|语音|短信)\s*[：:]?\s*\uE000(\d+)\uE001/u,
            );
            if (sent && playerSubject(sent[1], me, user)) {
                const to = storyPeer(sent[2], narrator), text = words[sent[4]];
                if (to && to !== me && text && !/^\s*[【\[]/.test(text)) {
                    if (sent[3] === '短信') {
                        const entry = appRecord({ type: 'sms', text }, me, me);
                        if (entry) add({ ...entry, to });
                    } else {
                        add({ kind: 'msg', owner: me, from: me, to, time: '',
                            text: (sent[3].includes('语音') ? '[语音] ' : '') + text });
                    }
                }
                continue;
            }
            const memo = clause.match(/^(?:你|我)?(?:的|在|打开|点开|翻开)?(?:手机上?的?)?(备忘录|日历|闹钟)(?:上|里)?(?:写着|写下了|记下了|显示|提醒|弹出|新增了)\s*[：:]?\s*\uE000(\d+)\uE001/u);
            if (memo && !tagged.some((e) => e.channel === memo[1] && [e.text, e.title].includes(words[memo[2]]))) {
                add(appRecord({ type: 'app', app: memo[1], text: words[memo[2]], notify: false }, me, me));
                continue;
            }
            if (!/假设|本想|想起|记得|回忆|听说|上回|当时|以前|之前|收款码|支付宝|银行转账|银行卡|现金|截图|转账记录|聊天记录|举例|比如/.test(sentence)) {
                const payment = paymentInProse(clause, me, narrator, user, speaker) ||
                    receiptInProse(clause, me, narrator, user, speaker);
                if (payment) {
                    if (payment.kind === 'msg') {
                        const note = parts[i + 1]?.trim().match(/^备注(?:了|是|为|写着)?\s*[：:]?\s*\uE000(\d+)\uE001/u);
                        if (note && words[note[1]]) payment.text += ' ' + words[note[1]].slice(0, 120);
                    }
                    add(payment);
                    continue;
                }
            }
            const song = clause.match(
                /^(.{0,24}?)(?:在|打开|点开|用)(?:网易云音乐|网易云|音乐播放器|音乐)(?:上|里)?(?:播放|放|听|点开|点播)(?:了|起了)?(?:一?首)?\s*\uE000(\d+)\uE001/u,
            );
            if (song) {
                const from = speaker(song[1], me, narrator, user),
                    title = words[song[2]];
                if (from && title)
                    add({
                        kind: 'song',
                        owner: me,
                        from,
                        title: title.slice(0, 100),
                        text: title.slice(0, 100),
                        silent: true,
                    });
                continue;
            }
            const order = clause.match(product);
            if (order && !user) {
                const from = speaker(order[1], me, narrator, false);
                const title = words[order[4]];
                if (from && title)
                    add(
                        parseApp(
                            { type: order[2], title, status: /^(下单|点|买|订)$/.test(order[3]) ? '已下单' : '' },
                            me,
                            from,
                        ),
                    );
                continue;
            }
            const shown = clause.match(visiblePost);
            const share = clause.match(toPlatform);
            const match =
                shown || share || clause.match(onPlatform) || clause.match(published) || clause.match(done);
            if (!match) continue;
            if (share && !share[0].includes('了') && !share[0].includes('啦') && !share[2]) continue;
            const from = shown
                ? user
                    ? ''
                    : speaker(shown[2], me, narrator, false)
                : speaker(match[1], me, narrator, user);
            if (!from || (!user && from === me)) continue;
            const app = platform[shown ? shown[1] : share ? share[3] : match[2]];
            const tail = clause.slice(match[0].length);
            if (!/^\s*(?:[。！!；;：:\uE000]|配文|文案|正文|标题|内容|配字|$)/u.test(tail)) continue;
            const body = caption(tail + (i + 1 < parts.length ? '，' + parts[i + 1].trim() : ''), words);
            if (!body && shown) continue;
            const reuse = app === 'moment' && share?.[2] && /(刚才|那张|这张|刚发的|给你发的)/.test(share[2]);
            const item =
                app === 'moment'
                    ? {
                          kind: 'moment',
                          owner: me,
                          from,
                          time: '',
                          text: body,
                          ...(reuse ? { reuse: true, recovered: true, photoRequest: true } : {}),
                      }
                    : parseApp(
                          {
                              type: app,
                              text: body || ' ',
                              title: body ? '' : app === 'weibo' ? '发了一条微博' : '发布了一篇笔记',
                          },
                          me,
                          from,
                      );
            if (item && !body) item.activityOnly = true;
            if (item && shown) item.silent = true;
            add(item);
        }
    }
    if (scene) {
        const transfers = [...tagged, ...result].filter((e) => e.kind === 'msg' && cash(decode(e.text)));
        const same = transfers.filter((e) => eventKey(e) === eventKey(scene.event));
        if (scene.inferred && scene.connected && (!transfers.length || same.length === 1))
            add({ kind: 'friendAccept', from: me, to: narrator, owner: me, time: '', confirmed: true, inferred: true });
        if (same.length === 1) {
            same[0].beforeChat = true;
            if (scene.event.settlement) same[0].settlement ||= scene.event.settlement;
        } else if (!transfers.length) add(scene.event);
    }
    return result;
}
