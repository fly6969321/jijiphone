import { money, dollars, cash } from './messages.js';
import { chineseNumber } from './scene-clock.js';

// These are virtual WeChat events. Never infer a payment from a price alone.
export function amountInCents(value) {
    if (!['string', 'number'].includes(typeof value)) return 0;
    const raw = String(value).normalize('NFKC').trim().replace(/^¥\s*/, '').replace(/\s*(?:元|块钱?)$/, '');
    if (/^[一二两三四五六七八九]$|^[一二两三四五六七八九]?十[一二三四五六七八九]?$/.test(raw))
        return money(chineseNumber(raw));
    const hundreds = /^([一二两三四五六七八九])百(?:零([一二三四五六七八九])|([一二三四五六七八九]十[一二三四五六七八九]?))?$/.exec(raw);
    if (hundreds) return money(chineseNumber(hundreds[1]) * 100 + chineseNumber(hundreds[2] || hundreds[3] || '零'));
    return money(raw);
}

export function storyPeer(name, partner) {
    if (['你', '他', '她', '对方', '男主', '女主', '角色', '{{char}}'].includes(name)) return partner;
    if (/^(?:我|自己|别人|他们|她们|他人|对方的|某人|朋友们|大家|好友|用户|玩家)$|[想打算准备计划让要没不别又再才给向把将转发了的和与或每各]/u.test(name)) return '';
    return /^[\p{L}\d·_.-]{1,24}$/u.test(name) ? name : '';
}

const units = String.raw`(?:\d{1,8}(?:\.\d{1,2})?|[零一二两三四五六七八九十百]{1,5})`;
const amount = new RegExp('^(.{0,64}?)(¥?)(' + units + ')(元|块钱?)?(?:的)?(微信红包|红包|转账)?(?:了|啦)?$', 'u');
const amountFirst = new RegExp('^(.{0,26}?)(转了|转账了?)(¥?' + units + '(?:元|块钱?))给([\\p{L}·_]{1,24})$', 'u');
const received = new RegExp('^(.{1,16}?)(收到了?|收下了|领取了|退回了)(?:你(?:给[他她])?(?:转来|转给[他她]|发来|发给[他她])的?|你的)(?:一笔)?(' +
    units + ')(?:元|块钱?)的?(?:微信)?(转账|红包)(?:提示|通知|消息)?$', 'u');
const verbs = /^(.{0,30}?)(?:给|向)(.{1,24}?)(?:微信)?(转了|转账了?|转去(?:了)?|转过去了?|发了(?:一?个)?|发去(?:了)?(?:一?个)?|发了个红包|发了一个红包)$/u;
const reversed = /^(.{0,30}?)(转给了?|转了给|转账给了?|发给了?)(.{1,24}?)(?:了)?$/u;
const wechat = /(?:通过微信|在微信上?|用微信|打开微信|点开微信|微信里?|拿起手机|掏出手机|低头|随手|顺手|直接|顺便|然后|于是|悄悄地?|刚才|已经|立刻|马上|刚|就|又|再|还|也)+$/u;
export function playerSubject(raw, me, user) {
    const name = raw.replace(wechat, '');
    return name === me || (user ? !name || name === '我' : ['你', '玩家', '{{user}}'].includes(name));
}
export function paymentInProse(clause, me, narrator, user, speaker) {
    if (!/转|发|红包/.test(clause)) return;
    const text = clause.normalize('NFKC').replace(/\s+/g, '').replace(/^[(【]/, '').replace(/[。!;)】]+$/, '')
        .replace(/(元|块钱?)(?:的)?(?:车费|饭钱|路费|打车费)$/, '$1')
        .replace(amountFirst, '$1给$4$2$3');
    const incoming = !user && text.match(received);
    if (incoming) {
        const to = speaker(incoming[1], me, narrator, false);
        const cents = amountInCents(incoming[3]);
        if (!to || to === me || !cents) return;
        const event = { kind: 'msg', from: me, to, owner: me, time: '', beforeChat: true,
            text: '[' + incoming[4] + '] ' + cents / 100 };
        if (!incoming[2].startsWith('收到')) event.settlement = incoming[2] === '退回了' ? 'refund' : 'accept';
        return event;
    }
    const m = amount.exec(text);
    if (!m || !(m[2] || m[4] || m[5])) return;
    const cents = amountInCents(m[3]);
    if (!cents) return;
    const normal = verbs.exec(m[1]);
    const reversedMatch = !normal && reversed.exec(m[1]);
    if (!normal && !reversedMatch) return;
    const subject = (normal || reversedMatch)[1];
    const target = normal ? normal[2] : reversedMatch[3];
    const verb = normal ? normal[3] : reversedMatch[2];
    if (/[\d¥.零一二两三四五六七八九十百-]$|\d[eE]$/.test(target) && reversedMatch && target !== narrator) return;
    if (/^发/.test(verb) && !(m[5] || verb.endsWith('红包'))) return;
    const red = m[5]?.includes('红包') || verb.endsWith('红包');
    const outgoing = playerSubject(subject, me, user);
    const addressed = target === me || (!user && ['你', '{{user}}'].includes(target));
    if (!outgoing && (!addressed || user)) return;
    if (outgoing && addressed) return;
    const peer = outgoing ? storyPeer(target, narrator) : speaker(subject.replace(wechat, ''), me, narrator, false);
    if (!peer || peer === me) return;
    return {
        kind: 'msg', owner: me, from: outgoing ? me : peer, to: outgoing ? peer : me, time: '',
        text: (red ? '[红包] ' : '[转账] ') + (/^\d/.test(m[3]) ? m[3] : String(cents / 100)),
        ...(/又|再/.test(subject) ? { another: true } : {}),
    };
}

// An indirect scene may name the amount in a notification and describe the
// recipient tapping the bubble several paragraphs later. Require linked cues
// for both the recipient and the transaction. Never use an isolated price.
const notice = new RegExp('(?:跳出|弹出|收到|出现).{0,18}?(?:一笔|来自你的|你发来的|你转来的|你的)(' +
    units + ')(?:元|块钱?)的?(?:微信)?转账(?:提示|通知|消息|气泡)', 'gu');
// Some scenes first show a transfer card, then give the amount in its
// own sentence. A price or a reference to a previous ride is insufficient.
const bubble = new RegExp('(?:橙|橘)色的?(?:微信)?转账(?:气泡|卡片)?[。,.、:!—…\\s]+(?:金额(?:为|是)?|共计)?¥?(' +
    units + ')(?:元|块钱?)(?:整)?(?![零一二三四五六七八九十百\\d角分])', 'gu');
export function transferScene(text, me, peer, words = []) {
    if (!peer || !text.includes('转账')) return;
    const raw = text.normalize('NFKC').replace(/[ \t]/g, '')
        .replace(/\uE000(\d+)\uE001/g, (token, i) => /^(?:车费|钱|转账|款项|路费)$/.test(words[i]) ? words[i] : token);
    const notices = [...raw.matchAll(notice)];
    const split = !notices.length;
    const matches = split ? [...raw.matchAll(bubble)] : notices;
    if (matches.length !== 1) return;
    const [m] = matches;
    const cents = amountInCents(m[1]);
    const context = raw.slice(Math.max(0, m.index - (split ? 185 : 50)), m.index + m[0].length);
    const local = context.slice(-88);
    if (!cents || /如果|假如|假设|回忆|想起|截图|上次|昨天|曾经|并未|没有|迟迟|还没|失败|未能|来自(?!你)/.test(local)) return;
    const after = raw.slice(m.index + m[0].length, m.index + 1600);
    let connected = /好友(?:验证|申请)?(?:已)?通过/.test(m[0]);
    if (split) {
        const fresh = /(?:对话框|聊天窗(?:口)?)(?:才|刚刚?才?)(?:建立|创建)|新建的(?:对话框|聊天窗)/.test(local);
        const receiver = /[他她][^。！？\n]{0,70}(?:手机|屏幕|微信|对话框)/.test(context) || context.includes(peer);
        if (!receiver || !/(?:聊天|微信|对话框)/.test(local) ||
            /(?:你的|你手中|你掌中|你握着的)手机|群聊|群里|转给你|发给你|来自(?!你)|别人|他人|截图|回忆/.test(context)) return;
        if (!/(?:你|玩家)(?:的|发来|转来|转给)/.test(local) && !(fresh && (raw.includes('你') || raw.includes(me)))) return;
        connected = fresh || /好友(?:验证|申请)?(?:已)?通过/.test(context);
    } else {
        const phone = /(?:他|她)[^。！？\n]{0,72}(?:手机|屏幕|微信|对话框)/.test(after) ||
            context.includes(peer) || /[他她]的(?:手机|屏幕|微信)|[他她]收到/.test(context);
        if (!phone || !text.includes('你') || /你(?:的|手中的|掌中的)手机/.test(context)) return;
        if (!/你(?:发来|转来|的)/.test(m[0]) &&
            !(connected && /(?:聊天|对话框|微信)[^。！？\n]{0,44}转账(?:气泡|卡片)/.test(after))) return;
    }
    const event = {
        kind: 'msg', owner: me, from: me, to: peer, time: '', text: '[转账] ' + cents / 100,
        beforeChat: true,
    };
    for (const clause of after.split(/[。！？，,；;\n]/)) {
        if (/不曾|未曾|没|并未|还未|打算|准备|想要|如果|差点|拒绝|你|要不要|没有|失败|是否|想了想|不想/.test(clause)) continue;
        if (/(?:把|将)(?:那|这)笔.{0,16}(?:钱|车费|转账|款项)(?:收进了?账|收下了?|退回了?)|(?:收下了?|退回了?|领取了?)(?:那|这)笔.{0,12}(?:转账|钱|车费)|(?:点击了|点了|按下了)(?:确认)?收款/.test(clause)) {
            event.settlement = clause.includes('退回') ? 'refund' : 'accept';
            break;
        }
    }
    if (split && !event.settlement && !/你(?:发来|转来|转给)/.test(local)) return;
    return { connected, event, inferred: split };
}

// A receipt references an existing payment. It never creates one. With no
// reference in prose, only resolve a unique recent payment for this recipient.
export function receiptInProse(clause, me, narrator, user, speaker) {
    const text = clause.normalize('NFKC').replace(/\s+/g, '').replace(/[。!;]+$/, '');
    const m = /^(.{0,20}?)(收下了?|收了|领取了?|点了收款|确认收款|点击了收款|退回了?|退还了?)(?:你发来的|你转来的|你的|我发来的|我转来的|我的)?(?:这|那|这笔|那笔|这个|那个|一笔)?(?:¥?([\d.零一二两三四五六七八九十百]{1,11})(?:元|块钱?)的?)?(?:微信)?(红包|转账|钱)?$/u.exec(text);
    if (!m || (!m[4] && !m[2].includes('收款'))) return;
    const cents = m[3] ? amountInCents(m[3]) : 0;
    if (m[3] && !cents) return;
    const from = user ? (playerSubject(m[1], me, true) ? me : '') : speaker(m[1].replace(wechat, ''), me, narrator, false);
    if (!from || (!user && from === me)) return;
    return {
        kind: 'receipt', owner: me, from, time: '', cents,
        format: m[4] === '红包' ? 'red' : m[4] === '转账' ? 'transfer' : '',
        op: m[2].startsWith('退') ? 'refund' : 'accept',
    };
}
export function resolveReceipt(e, payments, me) {
    const eligible = (p) => p && p.owner === me && cash(p) && p.to === e.from && !p.receipt &&
        (!e.cents || e.cents === p.cents) && (!e.format || e.format === p.format);
    let target;
    if (e.target) {
        target = payments.get(e.target);
        if (!eligible(target) || e.from === me) return;
    } else {
        for (const p of payments.values()) {
            if (e.ix - p.ix > 3 || !eligible(p)) continue;
            if (target) return;
            target = p;
        }
    }
    if (target) return { ...e, kind: 'action', to: target.from, target: target.id };
}
export function pendingPayments(timeline, me, who) {
    if (!timeline?.payments) return [];
    return [...timeline.payments.values()].filter((e) =>
        e.from === me && !timeline.relations?.has(e.to) && (!who || e.to === who) && !e.receipt && !e.recalled &&
        timeline.floors.length - e.ix <= 4 && timeline.messages.has(e.id),
    ).slice(-5);
}
export function receiptPrompt(pending, online = false) {
    if (!pending.length) return '';
    const rows = pending.map((e) => [e.id, e.to, e.format === 'red' ? '红包' : '转账', dollars(e.cents)]);
    return '玩家已发出，勿重复发送。待处理的[编号,收款人,类型,元]为' + JSON.stringify(rows) +
        '。仅收款人确实领取或退回时' + (online
            ? '在 messages 单列 "[领取] 编号" 或 "[退回] 编号"，照抄完整编号。'
            : '紧跟收款动作的段落写 <!--JJPHONE {"type":"receipt","from":"收款人","target":"完整编号","op":"accept"}-->，退回用 refund。');
}
