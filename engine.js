import { nextVoiceState, voiceEvent } from './calls.js';
import { relationChange, relationshipOps, relationText } from './relations.js';
import { appendDeviceChat, characterScreen, isDeviceChat, updateScreenOrder } from './device-screen.js';
import { isStoryExample } from './story-formats.js';
import { restoreSticker } from './sticker-match.js';
import { stripScreenBlocks } from './story-screens.js';
import { characterBackground, inboxName, isSceneScreen, projectGroup } from './inbox.js';
import { readMoment, momentThread, replyMoment, acknowledged, momentKind, momentRef, interactionEvents } from './moments.js';
import { storyApps, storyReaction, appRecord, visibleAppText, eventKey } from './story-apps.js';
import { amountInCents, resolveReceipt } from './story-payments.js';
import { statusClock, variableClock, mergeClocks, storyDate } from './scene-clock.js';
import { parseApp, appLine, canUpdateOrder } from './world.js';
import { linkDelivery } from './delivery.js';
import { appShare } from './shares.js';
import { card, decode, actionText, asMessage, applyAction, messageText, cash, reactionIcons } from './messages.js';
// The source of truth is the current branch of the story plus committed phone turns.
// Generated events are derived from the actual message, never from rendered DOM.
export function hash(value) {
    let a = 2166136261,
        b = 5381;
    for (const char of String(value)) {
        const n = char.codePointAt(0);
        a = Math.imul(a ^ n, 16777619);
        b = Math.imul(b, 33) ^ n;
    }
    return (a >>> 0).toString(36) + '-' + (b >>> 0).toString(36);
}
export const uid = () => globalThis.crypto?.randomUUID?.() || hash(Date.now() + ':' + Math.random());
export const clean = (s, n = 1200) => (typeof s === 'string' ? s.trim().slice(0, n) : '');
export const actor = (s) => clean(s, 40).replace(/[\r\n<>]/g, '');
export const stamp = () => new Date().toTimeString().slice(0, 5);
export const hhmm = (s) => (/^([01]\d|2[0-3]):[0-5]\d$/.test(s) ? s : '');
const tags = /<!--\s*(?:JJPHONE|咕叽Phone|[叽咕]叽手机)\s*((?:(?!<!--\s*(?:JJPHONE|咕叽Phone|[叽咕]叽手机))[\s\S])*?)-->/gi;
// Consume an entire phone comment as one token so a JSON fence inside it
// stays valid. A surrounding example or thought consumes the comment instead.
const nonStory = /<(think|thinking|analysis|reasoning|script|style|pre|code|draw)\b[^>]*>[\s\S]*?(?:<\/\1\s*>|$)|\x60{3}[\s\S]*?(?:\x60{3}|$)|~{3}[\s\S]*?(?:~{3}|$)|\x60[^\x60\r\n]+\x60/gi;
export const stripNonStory = (s) => s.replace(nonStory, '');
const storySections = new RegExp(nonStory.source + '|' + tags.source, 'gi');
export const stripTags = (s) => stripScreenBlocks(String(s || '').replace(tags, '')).trim();
export function fresh() {
    return { v: 1, turns: [], read: [], contacts: [], drafts: [], on: true };
}
// Drawgen appends or rewrites its image marker after MESSAGE_RECEIVED. A
// marker-only edit is still the same story branch. Keep actual story edits distinct.
export function storyText(m) {
    let text = String(m.mes ?? '');
    const tag = m.extra?.sdg_tag,
        env = m.extra?.sdg_env;
    if (typeof tag === 'string' && tag) text = text.replaceAll(tag, '');
    if (typeof env === 'string' && /^[\w-]+$/.test(env))
        text = text.replace(new RegExp('<' + env + '\\s*>[\\s\\S]*?</' + env + '>', 'gi'), '');
    return text.replace(/image([#＃]{2,})(?![#＃])[\s\S]*?\1|<draw\s*>[\s\S]*?<\/draw>/gi, '').trimEnd();
}
const rawKey = (m, text) => hash(JSON.stringify([m.name, m.is_user, m.send_date, text]));
export function keyOf(m) {
    return m ? rawKey(m, storyText(m)) : 'start';
}
// The host also marks past replies hidden from generation as is_system.
// Recover the participants' original floors only, never system notices or tools.
function hiddenReply(m, partner, me) {
    if (!m.is_system || m.extra?.type || m.extra?.isSmallSys || m.extra?.tool_invocations?.length) return false;
    const name = actor(m.name);
    if (!name) return false;
    if (m.is_user) return name === me;
    return partner ? name === partner : !!m.original_avatar;
}
// A reset must not edit the host transcript. Remember only the old floor
// fingerprints, including the alternatives already present at reset time.
export function restarted(chat, db, partner, me) {
    const skipped = new Set(Array.isArray(db.clearedFloors) ? db.clearedFloors : []);
    for (const m of chat) {
        if (!m || (m.is_system && !hiddenReply(m, partner, me))) continue;
        skipped.add(keyOf(m));
        if (!Array.isArray(m.swipes)) continue;
        for (const [i, mes] of m.swipes.entries()) {
            if (typeof mes !== 'string') continue;
            const info = m.swipe_info?.[i];
            const variant = { ...m, mes, extra: info?.extra ?? m.extra };
            skipped.add(keyOf(variant));
            if (info?.send_date != null) skipped.add(keyOf({ ...variant, send_date: info.send_date }));
        }
    }
    const next = { ...fresh(), clearedFloors: [...skipped] };
    // Keep user-authored settings and reusable assets, never message bindings.
    for (const name of ['onlineRules', 'stickers', 'hiddenStickers', 'stickerNames', 'stickerNotes'])
        if (Object.hasOwn(db, name)) next[name] = db[name];
    return next;
}
// Convert known v0.2 anchors, including receipts, favourites, staged quotes and
// the current conversation. Do not guess an ID from another swipe or contact.
export function migrateAnchors(db, aliases) {
    if (!aliases.size) return false;
    let changed = false;
    function update(obj, key) {
        const old = obj?.[key];
        if (typeof old !== 'string') return;
        const parts = /^([a-z0-9]+-[a-z0-9]+)(-\d+)?$/.exec(old);
        const base = parts && aliases.get(parts[1]);
        if (base) {
            obj[key] = base + (parts[2] || '');
            changed = true;
        }
    }
    for (const turn of db.turns) {
        update(turn, 'at');
        update(turn, 'base');
        for (const post of turn.momentPhotos || []) {
            update(post, 'id');
            update(post, 'photoId');
        }
        for (const m of turn.items) for (const k of ['target', 'post', 'quote']) update(m, k);
    }
    for (const d of db.drafts) {
        update(d, 'quote');
        for (const item of d.queue) update(item, 'quote');
    }
    for (const list of [db.stars, db.read]) for (let i = 0; i < list.length; i++) update(list, i);
    for (const image of db.drawn || []) update(image, 'id');
    for (const entry of db.stickerLinks || []) update(entry, 'id');
    for (const m of db.deletedMessages || []) {
        update(m, 'id');
        for (let i = 0; i < m.momentIds?.length; i++) update(m.momentIds, i);
    }
    return changed;
}
// Use the same whitelisted fields for narration, live chat and music.
// A fallback is strictly a text bubble. It cannot become a command or attachment.
function stickerRequest(data) {
    const intent = clean(data.intent).replace(/\s+/g, ' ');
    if (!intent || /[<>]|https?:\/\/|data:image|\/user\/files\//i.test(intent)) return;
    const text = clean(data.fallback);
    const fallback = text && !/^[【\[]|[<>]|https?:\/\/|data:image|\/user\/files\//i.test(text) ? text : '🙂';
    return { ...card('sticker', intent), intent, fallback };
}
export const storyLetters = (s = '') => s.replace(/[\s*_\x60“”「」]/gu, '');
// Pair a rendered comment with its source even when other comments were
// stripped, or two consecutive notifications contain the same JSON.
export function storyMarker(comment, counts) {
    const text = comment.trim().replace(/\r\n?/g, '\n');
    if (!/^(?:JJPHONE|咕叽Phone|[叽咕]叽手机)\s*[\[{\x60]/i.test(text)) return;
    const key = hash(text);
    const n = counts.get(key) || 0;
    counts.set(key, n + 1);
    return key + ':' + n;
}
export function parseEvents(m, me, partner, preserveSlots = false, markers) {
    if (!m || m.is_system) return [];
    const blocks = [];
    const text = storyText(m).replace(storySections, (block) => block.startsWith('<!--') ? block : '');
    const visible = visibleAppText(stripScreenBlocks(text.replace(tags, ''), (data) => blocks.push(data)).trim());
    const narrator = partner || actor(m.name);
    if (m.is_user) return storyApps(visible, me, partner, true);
    const out = [];
    const normalize = (s) =>
        ['我', '用户', '玩家', '{{user}}'].includes(s) ? me : ['{{char}}', '角色'].includes(s) ? narrator : actor(s);
    let invalid = false;
    const comments = [...text.matchAll(tags)];
    // Direct neighbours give a fallback when HTML comments are stripped.
    // A legacy batch at the end still uses the original heuristics.
    const parts = comments.map((m, i) => visibleAppText(text.slice(
        i ? comments[i - 1].index + comments[i - 1][0].length : 0, m.index)).trim());
    const last = comments.at(-1);
    const inline = last && (parts.slice(1).some(Boolean) ||
        visibleAppText(text.slice(last.index + last[0].length)).trim());
    const observed = new Set(), counts = new Map();
    let nearby = '', firstAnchor = '', offset = 0, tail = '';
    for (const [index, match] of comments.entries()) {
        const start = out.length;
        const key = markers && storyMarker(match[0].slice(4, -3), counts);
        // Some hosts sanitize all comment nodes. Track a short fingerprint
        // of the preceding prose at the same offset, without touching mes.
        if (markers && inline && parts[index]) {
            const part = storyLetters(parts[index]);
            offset += part.length;
            tail = (tail + part).slice(-36);
        }
        const marker = key && { key, offset, tail };
        if (parts[index]) {
            nearby = parts[index].split(/\r?\n/).at(-1).trim().slice(-36);
            firstAnchor = '';
        }
        let inputs;
        try {
            const value = match[1].trim().replace(/^\x60{3}(?:json)?\s*|\s*\x60{3}$/gi, '');
            try {
                inputs = JSON.parse(value);
            } catch {
                inputs = JSON.parse(value.replace(/,\s*(?=[}\]]\s*$)/, '').replace(/,\s*}\s*]$/, '}]'));
            }
        } catch {
            invalid = true;
            continue;
        }
        for (const data of Array.isArray(inputs) ? inputs : [inputs]) {
            if (isStoryExample(data, me, narrator)) continue;
            const d = data && typeof data === 'object' ? { ...data, type: data.type || data.app || 'msg' } : data;
            if (
                d?.type === 'app' &&
                ['微信', 'wechat', '朋友圈', 'moment', '音乐', '网易云', 'music', '电话', '短信'].includes(d.app)
            )
                d.type = d.app;
            if (!d || typeof d !== 'object') {
                invalid = true;
                continue;
            }
            if (['msg', 'message', 'wechat', '微信'].includes(d.type) && inboxName(d.app)) d.type = 'app';
            if (['信息', 'iMessage'].includes(d.type) || (d.type === 'app' && ['信息', 'iMessage'].includes(d.app)))
                d.type = 'sms';
            const time = hhmm(d.time);
            const silent =
                d.notify === false ||
                ['browse', 'view', '浏览', '查看'].includes(d.action) ||
                ['hot', 'trend', '微博热搜', '热搜'].includes(d.type);
            const flags = silent ? { silent: true } : {};
            const from = normalize(d.from || d.author) || narrator;
            if (
                ['发信人姓名', '发布者姓名', '发信人', '发布者', '互动者姓名'].includes(from) ||
                d.owner === '机主姓名'
            )
                continue;
            if (
                (d.type === 'msg' && d.text === '微信原文' && time === '19:30') ||
                (d.type === 'moment' && d.text === '公开文案' && d.image === '画面描述')
            )
                continue;
            const owner = normalize(d.owner) || me;
            // Old phone switches and other owners' records are inert. Keep
            // their floor offsets so later messages retain IDs, receipts and read state.
            if (owner !== me || d.type === 'borrow' || d.type === 'return') {
                if (preserveSlots) out.push({ kind: 'retired' });
                continue;
            }
            const to = normalize(d.to) || owner;
            const viewing = ['browse', 'view', '浏览', '查看'].includes(d.action);
            const anchor = clean(d.anchor, 48) || (inline ? firstAnchor || nearby : '');
            if (anchor) firstAnchor = anchor;
            const position = anchor ? { anchor } : {};
            // A narrator may describe sending the user's WeChat from the other
            // phone. Require an explicit pair before treating it as a chat.
            // Never promote browsing, third-party conversations or transactions.
            const requestPrefix = /^(?:\[好友申请\]|【好友申请】)\s*/;
            const characterDevice = d.device != null && ['char', '角色', '{{char}}', narrator].includes(d.device);
            // Only an explicit character action can change their side. Prose,
            // quoted chat text, other devices and player aliases are passive.
            if (relationshipOps.has(d.type)) {
                if (!viewing && d.notify !== false && typeof d.from === 'string' && normalize(d.from) &&
                    from !== me && !['你', '对方', '操作者姓名'].includes(from) && to === me &&
                    (d.device == null || characterDevice || ['user', '用户', me].includes(d.device)))
                    out.push({ kind: 'relationship', op: relationshipOps.get(d.type), from, to, owner, time,
                        silent: true, ...position });
                continue;
            }
            const wechatScreen = ['screen', 'app', '微信', 'wechat'].includes(d.type) &&
                ['微信', 'wechat', '微信私聊'].includes(d.app);
            const direct = !!narrator && narrator !== me && !!(d.from || d.author) && (
                (from === narrator && (d.to ? to === me : wechatScreen && normalize(d.title) === me)) ||
                (from === me && !!d.to && to === narrator));
            if (direct && !viewing && (characterDevice || (d.device == null && (wechatScreen || d.type === '微信私聊'))) &&
                (wechatScreen || ['msg', 'message', 'wechat', '微信', '微信私聊', 'voice', 'photo', 'image',
                    'sticker', 'location', 'contact'].includes(d.type)) &&
                !cash(decode(clean(d.text || d.content))) && !requestPrefix.test(clean(d.text || d.content))) {
                if (wechatScreen || d.type === '微信私聊') d.type = 'msg';
                if (characterDevice) delete d.device;
            }
            if (d.device != null && !['user', '用户', me].includes(d.device)) {
                if (anchor || nearby) observed.add(anchor || nearby);
                const screen = characterDevice &&
                    characterScreen(d, me, narrator, from, to, time, anchor);
                if (screen) {
                    if (screen.recipient) screen.recipient = normalize(screen.recipient);
                    out.push(screen);
                } else if (preserveSlots) out.push({ kind: 'retired' });
                continue;
            }
            const paymentType = ['transfer', '转账', '微信转账', 'red', 'redpacket', '红包', '微信红包'].includes(d.type);
            if (d.type === 'screen' || (viewing && (paymentType || ['msg', 'wechat', '微信', 'message', 'receipt',
                'friendRequest', 'friendAccepted', '好友申请', '好友通过', 'voice', '语音', 'photo', 'image', 'sticker'].includes(d.type)))) {
                const title = clean(d.title) || (paymentType ? '微信' + (/红包|^red/.test(d.type) ? '红包' : '转账') : '');
                const screen = appRecord({ type: 'app', app: '屏幕记录', title: [clean(d.app), title].filter(Boolean).join(' · '),
                    text: d.text || d.content || (paymentType && amountInCents(d.amount) ? '¥' + (amountInCents(d.amount) / 100).toFixed(2) : ''),
                    notify: false }, owner, from, time);
                if (screen) out.push({ ...screen, background: true, ...(anchor && { anchor }) });
                continue;
            }
            if (d.type === 'friendAccepted' || d.type === '好友通过') {
                if (from && from !== me && to === me && !viewing)
                    out.push({ kind: 'friendAccept', from: me, to: from, owner, time, silent: true, confirmed: true, ...position });
                continue;
            }
            if (d.type === 'receipt') {
                const target = clean(d.target, 100);
                if (target && from !== me && to === me && ['accept', 'refund'].includes(d.op))
                    out.push({ kind: 'receipt', from, to, owner, target, op: d.op, time, silent: true, ...position });
                continue;
            }
            if (d.type === 'recall' || d.type === 'react') {
                const targetText = typeof d.targetText === 'string' && d.targetText.trim();
                if (!viewing && from !== me && to === me && targetText &&
                    (d.type === 'recall' || reactionIcons.includes(d.icon)))
                    out.push({ kind: 'action', op: d.type, from, to, owner, targetText, time, silent: true,
                        ...(d.type === 'react' && { icon: d.icon }), ...position });
                continue;
            }
            const request = ['friendRequest', 'friend_request', '好友申请', '微信好友申请'].includes(d.type);
            if (request || (d.type === 'msg' && requestPrefix.test(d.text))) {
                if (d.text === '验证附言') continue;
                if (from && from !== me && !['你', '玩家'].includes(from) && owner === me && to === me) {
                    const note = clean(d.text || d.greeting || d.message, 160).replace(requestPrefix, '');
                    out.push({ kind: 'friendRequest', from, to, owner, text: note, time, ...flags, ...position });
                }
                continue;
            }
            const photo = ['photo', 'image', '图片', '照片'].includes(d.type);
            const voice = ['voice', '语音'].includes(d.type);
            if (['music', 'song', '网易云', '音乐'].includes(d.type)) {
                const title = clean(d.title || d.song || d.text, 100);
                const artist = clean(d.artist, 60);
                if (title && !/https?:|data:|[<>]/i.test(title + artist))
                    out.push({
                        kind: 'song',
                        from,
                        owner,
                        title,
                        artist,
                        ...position,
                        time,
                        silent: true,
                        text: [title, artist].filter(Boolean).join(' · '),
                    });
                continue;
            }
            const formats = {
                transfer: '转账',
                red: '红包',
                redpacket: '红包',
                sticker: '表情包',
                location: '位置',
                contact: '名片',
                红包: '红包',
                转账: '转账',
                微信转账: '转账',
                微信红包: '红包',
                位置: '位置',
                表情包: '表情包',
                表情: '表情包',
            };
            const label = Object.hasOwn(formats, d.type) ? formats[d.type] : '';
            const stickerCard = label === '表情包' && stickerRequest(d);
            const kind =
                photo || voice || label || ['微信', 'wechat', 'message', '消息'].includes(d.type)
                    ? 'msg'
                    : d.type || 'msg';
            const rawBody =
                d.text ||
                d.content ||
                (label === '表情包' && (d.name || d.label)) ||
                (photo && (d.description || d.desc));
            let body = kind === 'msg' && typeof rawBody === 'string' ? rawBody.trim() : clean(rawBody);
            if (stickerCard) body = stickerCard.text;
            else if (label === '表情包' && !body && !clean(d.note)) continue;
            if (paymentType && d.amount != null) {
                const cents = amountInCents(d.amount);
                if (!cents) continue;
                const note = clean(d.note || (/^[【\[]/.test(body) ? decode(body)?.note : body));
                body = '[' + label + '] ' + cents / 100 + (note ? ' ' + note : '');
            } else if (label && !body.startsWith('[' + label + ']'))
                body = '[' + label + '] ' + [d.amount, body || clean(d.note)].filter(Boolean).join(' ');
            if (voice && body && !/^[【\[]语音/.test(body)) body = '[语音] ' + body;
            if (photo && body && !/^[【\[](图片|照片)[】\]]/.test(body)) body = '[图片] ' + body;
            // A P reference is authoritative, even if the model mixed the two formats.
            // A stale reference must never silently fall through to the newest post.
            const byNumber =
                kind === 'interaction' &&
                (!d.app || ['moment', '朋友圈'].includes(d.app)) &&
                (d.post || d.postId || /^P[a-z0-9]+$/.test(d.postText || ''));
            if (kind === 'momentInteraction' || byNumber) {
                const post = d.post || d.postId || d.postText;
                if (owner === me)
                    for (const action of interactionEvents({ ...d, from, post }, me, narrator))
                        out.push({ ...action, time, ...flags, ...position });
                continue;
            }
            if (kind === 'interaction' && owner === me) {
                for (const item of storyReaction(d, me, from, time)) out.push({ ...item, ...flags, ...position });
                continue;
            }
            const app = parseApp(d, owner, from, time);
            const record = !app && appRecord(d, owner, from, time);
            if (record) {
                if (anchor) record.anchor = anchor;
                if (silent) record.silent = true;
                if (record.channel === '邮件' && record.recipient) {
                    record.recipient = normalize(record.recipient);
                    if (record.recipient !== owner) record.silent = true;
                }
                if (record.channel === '微信群') {
                    if (record.members) record.members = record.members.map(normalize).filter(Boolean);
                    if (from === me) continue;
                }
                if (record.channel === '短信' && from === owner && to !== owner) record.to = to;
                if (record.channel === '电话' && to !== owner) record.browsing = true;
                out.push(record);
            } else if (app && (app.from !== me || app.kind === 'product' || (app.kind === 'order' && app.orderKey))) {
                if (anchor) app.anchor = anchor;
                if (app.kind === 'order') {
                    const memory = clean(d.memory, 120).replace(/[<>\r\n]/g, '');
                    if (memory) app.memory = memory;
                    if (d.recipient) app.recipient = normalize(d.recipient);
                }
                const sender = normalize(d.sender) || from;
                const shared =
                    d.share === true &&
                    !silent &&
                    app.kind !== 'trend' &&
                    sender &&
                    sender !== me &&
                    sender !== owner &&
                    to === owner;
                out.push({ ...app, ...flags, ...(shared ? { sharedBy: sender, silent: true } : {}) });
            } else if (kind === 'msg' && from === me && to && to !== me && d.to && body && !viewing) {
                const decoded = decode(body);
                // A plain text echo must never create a payment. Rich echoes
                // use the same explicit types as received chat bubbles.
                if (paymentType ? !cash(decoded) : cash(decoded)) continue;
                if (decoded.format && !paymentType && !voice && !photo && !label &&
                    !['voice', 'pat'].includes(decoded.format)) continue;
                const settlement = ['accept', 'refund'].includes(d.receipt) && paymentType ? d.receipt : '';
                out.push({ kind, from, to, owner, text: body, time, silent: true, ...decoded, ...stickerCard, ...position,
                    ...(settlement && { settlement }), ...(d.again === true && { another: true }) });
            } else if (kind === 'msg' && body && from && to && from !== to && from !== me && to === owner) {
                const quoteText = typeof d.quoteText === 'string' && d.quoteText.trim();
                out.push({ kind, from, to, owner, text: body, time, ...stickerCard,
                    ...(quoteText && { quoteText }), ...flags, ...position });
            } else if (momentKind(kind) && from && from !== me) {
                const post = readMoment(d);
                if (post) out.push({ ...post, from, owner, time, ...flags, ...position });
            } else invalid = true;
        }
        if (marker) for (let i = start; i < out.length; i++) markers[i] = marker;
    }
    if (invalid || /<!--\s*JJPHONE\b/i.test(stripTags(text))) out.push({ kind: 'invalid', owner: me });
    // Append fallback items after tagged events so existing message IDs stay stable.
    // A spectator screen must never imply a second action by the player.
    // Retain prose recognition for the rest of the same story floor.
    const skip = [...observed].map(storyLetters).filter(Boolean);
    const prose = skip.length ? visible.split('\n').filter((line) =>
        !skip.some((s) => storyLetters(line).includes(s))).join('\n') : visible;
    const events = out.concat(storyApps(prose, me, narrator, false, out.filter((e) => !e.deviceName)));
    for (const data of blocks) {
        const record = appRecord(data, me, normalize(data.from));
        if (!record || events.some((e) =>
            e.channel === record.channel && e.owner === me && e.from === record.from &&
            e.title === record.title && e.text === record.text
        )) continue;
        if (record.recipient) record.recipient = normalize(record.recipient);
        record.silent = true;
        events.push(record);
    }
    // An ETA mentioned on one device must not be inferred on the other.
    return events.some((e) => e.deviceName) ? events : linkDelivery(events, visible, me);
}

function postComments(event, me, partner) {
    const comments = [];
    const authors = new Map();
    for (const [index, raw] of event.discussion.entries()) {
        const name = actor(raw?.from || raw?.author);
        const from = ['博主', '作者', '楼主'].includes(name) ? event.from
            : ['角色', '{{char}}'].includes(name) ? partner : name;
        const text = clean(raw?.text, 400);
        if (
            !from ||
            [me, '我', '用户', '{{user}}', '玩家'].includes(from) ||
            !text ||
            /<!--|<\/?(script|style|iframe)\b|data:image/i.test(text)
        )
            continue;
        const id = event.id + '-c' + index;
        const replyTo = ['博主', '作者', '楼主'].includes(raw.replyTo) ? event.from
            : ['角色', '{{char}}'].includes(raw.replyTo) ? partner : raw.replyTo;
        const parent = authors.get(replyTo);
        comments.push({
            id,
            kind: 'activity',
            op: 'comment',
            app: event.app,
            owner: event.owner,
            post: event.id,
            author: event.from,
            from,
            text,
            time: clean(raw.time, 24) || event.time,
            background: true,
            ...(Number.isSafeInteger(raw.likes) && raw.likes > 0 ? { likes: raw.likes } : {}),
            ...(parent ? { parent, replyTo } : {}),
        });
        authors.set(from, id);
    }
    return comments;
}

// Cache unchanged floors. A swipe or edit changes a key, so old replies are not
// projected onto the new source. Restoring the same swipe restores its history.
const floorCache = new WeakMap();
function cachedFloor(m, me, partner) {
    const f = floorCache.get(m);
    if (f && f.raw === m.mes && f.marker === m.extra?.sdg_tag && f.env === m.extra?.sdg_env &&
        f.date === m.send_date && f.name === m.name && f.user === m.is_user && f.system === m.is_system &&
        f.me === me && f.partner === partner && f.archived === hiddenReply(m, partner, me)) return f;
}
// Loading an old chat may fill in the middle without changing its length
// or first row. Compare the cached sources without parsing unchanged text.
export function floorsChanged(rows, floors, me, partner) {
    return rows.length !== floors.length || rows.some((m, i) => cachedFloor(m, me, partner)?.key !== floors[i]);
}
export function project(chat, db, me, partner) {
    let stickerLinks;
    const cleared = new Set(Array.isArray(db.clearedFloors) ? db.clearedFloors : []);
    const floors = [],
        stream = [],
        active = new Set(['start']),
        byKey = new Map();
    let sceneTime = '',
        sceneDate = '',
        lastActor = -1,
        lastStatus = {};
    // The character card is a shortcut, not evidence of a pre-existing friendship.
    const voiceCalls = new Map();
    let activeCall;
    const closeCall = () => {
        if (!activeCall) return;
        activeCall.callState = activeCall.callState === 'connected' ? 'ended' : 'missed';
        activeCall.silent = true;
        activeCall = undefined;
    };
    const relations = new Map(),
        friends = new Map(),
        verified = new Set();
    const known = new Set((db.contacts || []).filter((x) => x.owner === me).map((x) => x.name));
    const pending = new Map();
    const appItems = new Map(),
        latestOrders = new Map(),
        moments = new Map(),
        lastPhotos = new Map(),
        publishedPhotos = new Map();
    const momentRefs = new Map(),
        reactionKeys = new Set(),
        participants = new Map();
    // This index is for the chat UI only. Generation and notifications still use stream/byKey.
    const dialogues = new Map(),
        messages = new Map(),
        aliases = new Map();
    const deleted = new Map((db.deletedMessages || []).filter((e) => e.owner === me).map((e) => [e.id, e]));
    const hidden = new Set(),
        payments = new Map();
    const groups = new Map(), conversationIndex = new Map();
    const latestScreen = new Map(), screens = [];
    // Reader-only snapshots stay separate from the live inbox, read state and prompt.
    // Build them before a newer floor replaces a spectator thread or a post.
    const scenes = [], currentPages = new Map();
    // A model may point at visible words, never an arbitrary message ID.
    // Resolve only unambiguous matches in this thread and direction.
    function originalMessage(event, text) {
        const recall = event.op === 'recall';
        let match;
        for (const item of messages.values()) {
            if (item.owner !== me || item.from !== (recall ? event.from : me) ||
                item.to !== (recall ? me : event.from) || item.recalled ||
                (item.text !== text && !(item.format === 'sticker' && item.note === text))) continue;
            if (match) return;
            match = item;
        }
        if (match && !hidden.has(match.id)) return match.id;
    }
    const characterPages = new Map(), characterOrders = new Map();
    function capture(e, at, ix) {
        if (!e.source) return;
        if (['moment', 'comment', 'like', 'friendRequest', 'song'].includes(e.kind)) {
            const post = e.kind === 'moment' ? e : moments.get(e.post);
            if (e.kind === 'song') {
                scenes.push({ id: e.id, ix, at, event: { ...e, channel: '音乐' }, items: [e] });
            } else if (e.kind === 'friendRequest') {
                scenes.push({ id: e.id, ix, at, route: 'newFriends', event: { ...e, channel: '好友申请' }, items: [e] });
            } else if (post) {
                const prior = scenes.at(-1);
                if (prior?.ix === ix && prior.post === post.id && (!e.anchor || prior.event.anchor === e.anchor)) {
                    prior.items.push(e);
                } else scenes.push({ id: e.id, ix, at, route: 'moments', post: post.id,
                    event: { ...e, channel: '朋友圈' }, items: [e] });
            }
            return;
        }
        const deviceChat = isDeviceChat(e);
        const group = e.channel === '微信群' || deviceChat;
        const text = e.channel === '短信';
        const app = e.kind === 'trend' ? 'hot' : e.app;
        if (e.kind !== 'record' && !['post', 'product', 'order', 'trend'].includes(e.kind)) return;
        const who = group ? e.title : text ? (e.from === (e.deviceName || me) ? e.to : e.from) : '';
        const key = deviceChat ? appendDeviceChat(characterPages, e)
            : e.deviceName ? JSON.stringify([e.deviceName, app || e.channel, who])
            : app || JSON.stringify([e.channel, who]);
        const last = scenes.at(-1);
        const same = group || text ? last?.key === key :
            e.kind === 'trend' && last?.event.kind === 'trend' && last.key === key;
        if (same && last.at === at && last.ix === ix &&
            (!e.anchor || e.anchor === last.event.anchor)) {
            last.items.push(e);
        } else {
            const page = { id: e.id, at, ix, key, event: e, items: [e] };
            if (e.callState) page.route = 'voiceCall';
            scenes.push(page);
            if (deviceChat) return;
            const pages = e.deviceName ? characterPages : currentPages;
            const batch = pages.get(key);
            if (!batch || batch[0].ix !== ix) pages.set(key, []);
            pages.get(key).push(page);
        }
    }
    // Private scenes point at existing, verified messages. They are never
    // another wallet entry, a read-only app page or an extra unread event.
    function captureChats(rows, at, ix) {
        const threads = new Map(), visible = new Map();
        let notice, laterReceipt;
        function laterNotice() {
            if (notice === undefined) {
                const prose = visibleAppText(stripTags(storyText(chat[ix])));
                // Split only a distinct arrival after the payment paragraph.
                // Two adjacent messages still share one phone and composer.
                laterReceipt = /(?:转账|红包)[^\n]*\n[\s\S]*?(?:收下了?(?:这|那)笔|收进了?账|确认收款|已收款|退回了?(?:这|那)笔)/.test(prose);
                notice = /(?:转账|红包|收款)[^\n]*\n[\s\S]*?((?:发来|收到|跳出|弹出|传来|多了|发给你).{0,16}?(?:消息提示|消息|微信提醒))/.exec(prose)?.[1] || '';
            }
            return notice;
        }
        for (const row of rows) {
            if (row.owner !== me) continue;
            const item = row.kind === 'action' ? messages.get(row.target) : row;
            if (!item || !['msg', 'friendAccept'].includes(item.kind) || hidden.has(item.id)) continue;
            const who = item.from === me ? item.to : item.from;
            let scene = threads.get(who);
            const afterPayment = scene?.event.format && row.kind === 'msg' && !cash(item) && item.from === who;
            const arrival = afterPayment && laterNotice();
            const anchor = row.anchor || item.anchor || arrival;
            if (!scene || (anchor && (afterPayment || scene.event.anchor) && anchor !== scene.event.anchor)) {
                if (scene) {
                    scene.through = new Set(visible.get(who));
                    // A later receipt changes the ledger once, but must not
                    // reveal the outcome in the first view of a pending card.
                    if (afterPayment && laterReceipt) for (const e of scene.items) {
                        if (e.kind !== 'action' || !['accept', 'refund'].includes(e.op) || e.to !== me) continue;
                        scene.through.delete(e.id);
                        (scene.unsettled ??= new Set()).add(e.target);
                    }
                } else visible.set(who, new Set());
                scene = { id: at + '-chat-' + row.id, at, ix, who, items: [],
                    event: { channel: '微信私聊', time: row.time } };
                threads.set(who, scene);
                scenes.push(scene);
            }
            if (anchor) scene.event.anchor = anchor;
            if (cash(item)) scene.event.format = item.format;
            if (item.kind === 'friendAccept') scene.event.friend = true;
            scene.items.push(row);
            visible.get(who).add(row.id);
        }
    }
    const screenKey = (e) => JSON.stringify([e.owner, e.channel]);
    const drawn = new Map((db.drawn || []).map((item) => [item.id, item]));
    for (const t of db.turns) {
        if (!pending.has(t.at)) pending.set(t.at, []);
        pending.get(t.at).push(t);
    }
    function put(e, at, ix, parentMoment = null) {
        if (e.owner !== me || e.kind === 'borrow' || e.kind === 'return') return;
        if (e.deviceName) {
            const item = { ...e, at, ix };
            if (item.kind === 'order' && !updateScreenOrder(characterOrders, item)) return;
            if (item.discussion) {
                item.comments = postComments(item, me, item.deviceName);
                delete item.discussion;
            }
            capture(item, at, ix);
            return;
        }
        if (e.source && e.time && !e.historyOnly) sceneTime = e.time;
        // Old manual batches are not part of the story. Keep the clock and
        // original event numbering even when a screen has been superseded.
        if (isSceneScreen(e) && (!e.source || latestScreen.get(screenKey(e)) !== ix)) {
            capture(e, at, ix);
            return;
        }
        if (e.channel === '微信群' && e.background) return;
        let event = { ...e, at, ix };
        if (event.kind === 'receipt') {
            event = resolveReceipt(event, payments, me);
            if (!event) return;
        }
        // Keep list ordering independent of which messages enter the model history.
        const group = event.kind === 'record' && event.channel === '微信群';
        if (group || event.kind === 'msg' || event.kind === 'friendRequest' || event.kind === 'friendAccept')
            conversationIndex.set(event.id, conversationIndex.size);
        if (group) {
            projectGroup(event, groups);
            capture(event, at, ix);
            if (!event.member) return;
        }
        if (event.app === 'food' && event.kind === 'order') {
            if (sceneDate) event.orderDate = sceneDate;
            if (e.estimate)
                event.estimate = { ...e.estimate, start: e.estimate.start || event.time, date: sceneDate };
        }
        if (event.owner === me) {
            const mine = event.from === me;
            const peer = mine ? event.to : event.from;
            const state = relations.get(peer);
            if (event.kind === 'record' && event.channel === '电话') {
                const kind = voiceEvent(event);
                if (kind === 'incoming') {
                    const request = friends.get(peer);
                    if (state || (request && !request.accepted)) return;
                    closeCall();
                    event.callState = 'ringing';
                    activeCall = event;
                    voiceCalls.set(event.id, event);
                } else if (kind === 'finished' && activeCall?.from === peer) closeCall();
            }
            if (event.kind === 'voiceDecision') {
                if (!mine || !activeCall || event.target !== activeCall.id || activeCall.from !== peer) return;
                const next = nextVoiceState(activeCall.callState, event.op);
                if (!next) return;
                activeCall.callState = next;
                activeCall.silent = true;
                if (next !== 'connected') activeCall = undefined;
            }
            if (event.kind === 'relationship') {
                if (!peer || peer === me || (!mine && event.to !== me) || (event.source && mine)) return;
                const next = relationChange(state, event.op, mine);
                if (!next) return;
                if (event.op === 'request' && event.text) next.note = event.text;
                if (Object.keys(next).length) relations.set(peer, next);
                else relations.delete(peer);
                if (activeCall?.from === peer && ['delete', 'block'].includes(event.op)) closeCall();
                if (event.op === 'delete') {
                    known.delete(peer);
                    friends.delete(peer);
                } else if (event.op === 'restore' && !next.deletedMe) known.add(peer);
                if (event.op === 'block' && !friends.get(peer)?.accepted) friends.delete(peer);
            } else if (state && ['msg', 'music', 'action', 'moment', 'comment', 'like'].includes(event.kind) &&
                !(event.kind === 'action' && event.op === 'listen' && mine)) return;
            else if (event.kind === 'friendRequest') {
                if (state?.blocked || state?.blockedMe || state?.request) return;
                if (!event.source || known.has(event.from) || friends.has(event.from)) return;
                friends.set(event.from, event);
            } else if (event.kind === 'friendAccept') {
                if (state?.blocked || state?.blockedMe) return;
                // A re-add needs a real decision on the receiving side. A
                // narration echo cannot accept an incoming request for me.
                if (state && event.source && (!state.request || event.inferred)) return;
                let request = friends.get(event.to);
                if (event.from !== me || request?.accepted) return;
                if (event.source) {
                    if (!event.confirmed || !event.to || event.to === me) return;
                    // A bare model marker cannot accept a pending request on the player's behalf.
                    if (request && (!event.prose || event.inferred)) return;
                    if (!request) {
                        request = { kind: 'friendRequest', from: event.to, to: me, owner: me, id: event.id + '-friend',
                            text: '已通过好友验证', source: true, at, ix, time: event.time,
                            ...(event.historyOnly && { historyOnly: true }) };
                        friends.set(event.to, request);
                    }
                    event.target = request.id;
                } else if (!request || request.id !== event.target) return;
                if (state?.request) {
                    event.outgoing = true;
                    request.outgoing = true;
                    request.text = state.note || '对方已通过你的好友申请';
                }
                relations.delete(event.to);
                request.accepted = event.id;
                request.silent = true;
                verified.add(event.id);
                known.add(event.to);
            } else if (event.kind === 'msg' || event.kind === 'music') {
                const request = friends.get(peer);
                if (request && !request.accepted) return;
                if (event.kind === 'msg') known.add(peer);
            }
        }
        // A private reply may also write a short scene describing the same post.
        if (event.prose && ['moment', 'post', 'order', 'product', 'song'].includes(event.kind)) {
            const previous = byKey.get(floors[ix - 1] || 'start');
            if (
                previous?.some(
                    (x) =>
                        x.owner === event.owner &&
                        x.kind === event.kind &&
                        x.app === event.app &&
                        x.from === event.from &&
                        (event.activityOnly ||
                            (event.text && x.text === event.text) ||
                            (event.title && x.title === event.title) ||
                            (event.reuse && x.photoId)),
                )
            )
                return;
        }
        if (event.kind === 'msg') {
            if (!event.format && (event.from !== me || event.prose)) Object.assign(event, decode(event.text));
            if (event.format === 'sticker' && !event.media && !event.stickerUrl && !event.builtin && db.stickerLinks?.length) {
                stickerLinks ??= new Map(db.stickerLinks.map(link => [link.id, link]));
                restoreSticker(event, stickerLinks.get(event.id));
            }
            if (event.source && event.quoteText) {
                const quote = originalMessage(event, event.quoteText);
                if (quote) event.quote = quote;
                delete event.quoteText;
            }
            messages.set(event.id, event);
            if (cash(event)) payments.set(event.id, event);
            const removal = deleted.get(event.id);
            // Older versions only stored incoming deletions, without a recipient.
            if (event.owner === me && removal && event.from === removal.from && event.to === (removal.to ?? me))
                hidden.add(event.id);
            if (event.quote && hidden.has(event.quote)) {
                delete event.quote;
                delete event.quotePreview;
            }
            const pair = JSON.stringify([event.owner, event.from === event.owner ? event.to : event.from]);
            if (!event.historyOnly && event.format === 'photo' && event.from !== me && event.to === event.owner) {
                if (hidden.has(event.id)) {
                    // Don't silently substitute another, older private photo for "last".
                    lastPhotos.delete(pair);
                    for (const id of removal.momentIds || []) publishedPhotos.set(id, event);
                } else lastPhotos.set(pair, { message: event, later: 0 });
            } else if (!event.historyOnly && lastPhotos.has(pair)) lastPhotos.get(pair).later++;
        }
        if (event.kind === 'order' && event.orderKey) {
            const origin = appItems.get(event.origin || event.orderKey);
            if (origin?.kind === 'order' && origin.owner === event.owner && origin.app === event.app) {
                event.title = origin.title;
                event.store = origin.store;
                event.cents = origin.cents || event.cents;
                event.recipient = origin.recipient;
                event.from = origin.from;
                event.note ||= origin.note;
                event.media ||= origin.media;
                if (origin.privateOrder) {
                    event.rider ||= origin.rider;
                    event.estimate ||= origin.estimate;
                    event.text ||= origin.text;
                }
                if (origin.payment === 'wallet') event.payment = 'wallet';
            } else if (!event.title || !event.source) return;
        }
        if (event.kind === 'order') {
            // Filter here so the app, notifications, prompts and ledger see the same history.
            const key = JSON.stringify([event.owner, event.app, event.orderKey || event.id]);
            const current = latestOrders.get(key);
            if (current && !canUpdateOrder(current, event)) return;
            latestOrders.set(key, event);
        }
        if (event.source && event.kind === 'order' && event.recipient && event.from !== event.owner &&
            event.recipient !== event.owner && !event.sharedBy) {
            event.privateOrder = true;
            event.silent = true;
        }
        if (event.app && ['post', 'product', 'order', 'trend'].includes(event.kind)) appItems.set(event.id, event);
        if (event.reaction) {
            const post = stream.findLast(
                (p) =>
                    p.owner === me &&
                    p.from === me &&
                    (event.platform === 'moment'
                        ? p.kind === 'moment'
                        : p.kind === 'post' && p.app === event.platform) &&
                    (!event.postText || p.text?.includes(event.postText) || p.title?.includes(event.postText)),
            );
            if (!post) return;
            event.post = post.id;
            if (post.app) {
                const key = JSON.stringify([post.id, event.kind, event.from, event.text]);
                if (reactionKeys.has(key)) return;
                reactionKeys.add(key);
                event.app = post.app;
                if (!currentPages.get(post.app)?.some((page) => page.id === post.id && page.ix === ix))
                    capture({ ...post, source: true, sourceId: event.id, time: event.time, anchor: event.anchor }, at, ix);
                event.op = event.kind === 'like' ? 'postLike' : 'comment';
                event.kind = 'activity';
                if (event.op === 'postLike') post.likes = (post.likes || 0) + 1;
            }
        }
        if (event.kind === 'activity') {
            const target = appItems.get(event.post);
            if (!target || target.app !== event.app || target.owner !== event.owner) return;
        }
        if (event.kind === 'comment' || event.kind === 'like') {
            // Rebuild from the active post, including comments saved before this version.
            if (event.postRef) event.post = momentRefs.get(event.postRef);
            const post = moments.get(event.post);
            if (!post || post.owner !== event.owner || relations.has(post.from) || relations.has(event.replyTo)) return;
            event.author = post.from;
            const names = participants.get(post.id);
            if (event.from !== me && post.from !== me && post !== parentMoment) {
                // An existing non-player thread only accepts actual replies to
                // the player's comment. Inline reactions belong to their parent.
                if (!event.postRef || event.kind !== 'comment' || !names?.has(me)) return;
                if (event.replyTo && event.replyTo !== me) return;
                event.replyTo = me;
            }
            if (event.kind === 'comment') {
                if (event.replyTo === event.from || (event.replyTo !== post.from && !names?.has(event.replyTo)))
                    delete event.replyTo;
                if (!names) participants.set(post.id, new Set([post.from]));
                participants.get(post.id).add(event.from);
                if (event.from === me && event.owner === me) momentRefs.set(momentRef(post), post.id);
            }
            if (event.from !== me) {
                const key = JSON.stringify([post.id, event.kind, event.from, event.text, event.replyTo]);
                if (reactionKeys.has(key)) return;
                reactionKeys.add(key);
            }
            const caption = post.text?.slice(0, 80) || '';
            event.postLabel = [
                post.time,
                caption && JSON.stringify(caption),
                post.note || post.media ? '[照片]' : '',
            ]
                .filter(Boolean)
                .join(' ');
        }
        if (event.kind === 'moment') {
            const saved = publishedPhotos.get(event.id);
            if (event.reuse && saved && saved.owner === event.owner && saved.from === event.from) {
                event.note = saved.note;
                event.media = saved.media;
                // A pending render may still finish for this published photo.
                // Never use the archived ID to select a photo for a new post.
                event.archivedPhotoId = saved.kind === 'msg' ? saved.id : saved.photoId;
            } else if (event.reuse) {
                const ref = messages.get(event.quote);
                const last = lastPhotos.get(JSON.stringify([event.owner, event.from]));
                // For unmarked older replies, only reuse a nearby image. Explicit references
                // can point back to a quoted photo anywhere in the current conversation.
                const nearby =
                    !event.recovered || last?.later <= (event.replyCount || 0) + (event.photoRequest ? 6 : 2);
                const photo = event.quote ? ref : nearby ? last?.message : null;
                if (
                    photo?.format === 'photo' &&
                    !hidden.has(photo.id) &&
                    !photo.recalled &&
                    photo.owner === event.owner &&
                    photo.from === event.from &&
                    photo.to === event.owner &&
                    (photo.note || photo.media)
                ) {
                    event.photoId = photo.id;
                    event.note = photo.note;
                    event.media = photo.media;
                }
            }
            if (event.note || event.media) delete event.activityOnly;
            if (!event.text && !event.note && !event.media && !event.activityOnly) return;
            moments.set(event.id, event);
            if (event.from === me && event.owner === me) momentRefs.set(momentRef(event), event.id);
        }
        if (event.kind === 'msg' || appItems.has(event.id) || event.kind === 'moment') {
            const photo = drawn.get(event.id) || drawn.get(event.archivedPhotoId);
            if (
                (event.format === 'photo' || event.app || event.kind === 'moment') &&
                photo?.owner === event.owner &&
                photo.from === event.from &&
                photo.note === event.note
            )
                event.media = photo.url;
        }
        // A photo that has already been posted still belongs to its moment.
        // Keep it for attachment resolution only, never expose deleted chat entries.
        if (hidden.has(event.id)) return;
        if (event.kind === 'action') {
            if (event.source && event.targetText) {
                event.target = originalMessage(event, event.targetText);
                delete event.targetText;
                if (!event.target) return;
            }
            // Removing a chat bubble must not reverse a settled payment.
            if (hidden.has(event.target)) {
                const payment = payments.get(event.target);
                if (payment && ['accept', 'refund'].includes(event.op)) applyAction(event, payment);
                return;
            }
            const target = messages.get(event.target);
            if (!applyAction(event, target)) return;
            if (target.historyOnly) event.historyOnly = true;
        }
        if (['msg', 'music', 'action', 'friendAccept'].includes(event.kind) && (event.to === me || event.from === me)) {
            const peer = event.from === me ? event.to : event.from;
            if (!dialogues.has(peer)) dialogues.set(peer, []);
            dialogues.get(peer).push(event);
        }
        if (event.historyOnly) return;
        if (!group && !parentMoment) capture(event, at, ix);
        stream.push(event);
        if (isSceneScreen(event)) screens.push(event);
        if (!byKey.has(at)) byKey.set(at, []);
        byKey.get(at).push(event);
        // A story forward is a WeChat message from the sender. The original
        // post keeps its actual author and does not trigger a second alert.
        if (event.sharedBy && event.app) {
            put(
                {
                    kind: 'msg',
                    id: event.id + '-share',
                    anchor: event.anchor,
                    from: event.sharedBy,
                    to: event.owner,
                    owner: event.owner,
                    source: true,
                    time: event.time,
                    ...appShare(event),
                },
                at,
                ix,
            );
        }
        // Initial comments belong to their post. They must not shift other event IDs.
        if (event.kind === 'moment' && event.reactions) {
            for (const reaction of momentThread(event, me, partner)) put(reaction, at, ix, event);
            delete event.reactions;
        }
        if (event.kind === 'post' && event.discussion) {
            for (const comment of postComments(event, me, partner)) put(comment, at, ix);
            delete event.discussion;
        }
    }
    function addTurns(at, ix) {
        for (const t of pending.get(at) || []) {
            if (t.base && !active.has(t.base)) continue;
            if (t.verifiedBy && !verified.has(t.verifiedBy)) continue;
            if (t.owner !== me) continue;
            // Don't carry purchases across a rewrite of their originating listings.
            if (
                t.items.some((e) => e.kind === 'order' && e.lines?.some((item) => item.at && !active.has(item.at)))
            )
                continue;
            for (const post of t.momentPhotos || []) publishedPhotos.set(post.id, post);
            for (const e of linkDelivery(t.items)) put(e, at, ix);
            const recovered = !t.rerolled && acknowledged(t.items, me);
            if (recovered) put(recovered, at, ix);
        }
    }
    addTurns('start', -1);
    const parsed = chat.map((m) => {
        let f = cachedFloor(m, me, partner);
        if (!f) {
            const archived = hiddenReply(m, partner, me);
            const markers = [], history = [];
            const events = archived
                ? parseEvents({ ...m, is_system: false }, me, partner, true)
                : parseEvents(m, me, partner, true, markers);
            // Preserve the original event offsets: saved verifications, quotes and receipts
            // use floor + offset. Do not replay hidden app pages, posts or notifications.
            if (archived) {
                for (const [n, e] of events.entries()) {
                    if (isDeviceChat(e)) history.push({ e, n });
                    const privateChat = ['msg', 'friendRequest', 'friendAccept', 'relationship', 'action', 'receipt'].includes(e.kind);
                    events[n] = !e.deviceName && (privateChat || (e.sharedBy && e.app))
                        ? { ...e, historyOnly: true, silent: true } : { kind: 'retired' };
                }
            }
            f = {
                archived, history, events,
                raw: m.mes,
                marker: m.extra?.sdg_tag,
                env: m.extra?.sdg_env,
                date: m.send_date,
                name: m.name,
                user: m.is_user,
                system: m.is_system,
                me,
                partner,
                key: keyOf(m),
                legacy: rawKey(m, m.mes),
                markers,
                clock: (m.is_system && !archived) || m.is_user ? {} : statusClock(stripTags(storyText(m))),
            };
            for (const e of events)
                if (e.kind === 'relationship') (f.relationships ??= new Set()).add(e.from);
            floorCache.set(m, f);
        }
        return f;
    });
    // One independent batch per phone and app, rebuilt from the selected
    // branch so edits, deletion and swipes need no separate saved history.
    parsed.forEach((floor, ix) => {
        if (floor.archived || cleared.has(floor.key)) return;
        for (const e of floor.events) if (!e.deviceName && isSceneScreen(e)) latestScreen.set(screenKey(e), ix);
    });
    // An older save may already contain a real, confirmed exchange after a
    // line of prose now recognized as an application. Never lock it retroactively.
    // Only trust the player's committed turns on this branch, never model text.
    if (parsed.some((f) => f.events.some((e) => e.kind === 'friendRequest'))) {
        const keys = new Set(['start', ...parsed.map((f) => f.key)]);
        for (const turn of db.turns) {
            if (turn.owner !== me || turn.verifiedBy || !keys.has(turn.at) || (turn.base && !keys.has(turn.base)))
                continue;
            for (const item of turn.items)
                if (item.kind === 'msg' && item.from === me) known.add(item.to);
        }
    }
    for (let i = 0; i < chat.length; i++) {
        const m = chat[i], f = parsed[i];
        const at = f.key;
        if (f.legacy !== at) aliases.set(f.legacy, at);
        floors.push(at);
        active.add(at);
        if (!m.is_system && !m.is_user) {
            // When the story has moved on, old unanswered invitations must
            // not keep telling the narrator that a phone is ringing now.
            if (activeCall?.callState === 'ringing' && m.mes?.trim() && m.mes.trim() !== '...') closeCall();
            lastActor = i;
            lastStatus = mergeClocks(variableClock(m), f.clock);
            if (lastStatus.date) sceneDate = storyDate(lastStatus);
        }
        // Keep clock, branch anchors and NEW phone turns on the same last floor.
        // Only the pre-reset events originating in the host text are skipped.
        if (!cleared.has(at)) {
            for (const { e, n } of f.history)
                appendDeviceChat(characterPages, { ...e, id: at + '-' + n, at, ix: i, source: true });
            // A greeting and a chat message can arrive in either order on one floor.
            // Check verification first without renumbering any event or future anchor.
            // The assistant can narrate the user's preceding action or an
            // already committed phone turn. Consume each matching item once.
            const start = stream.length;
            const firstScene = scenes.length;
            const echoes = [];
            const used = new Set();
            const together = m.is_user && pending.has(at) ? pending.get(at)
                .filter((turn) => turn.owner === me && (!turn.verifiedBy || verified.has(turn.verifiedBy)))
                .flatMap((turn) => turn.items.filter((e) => e.together)) : [];
            const emit = (e, n) => {
                const time = e.time || (e.historyOnly && f.clock.time) || lastStatus.time || sceneTime;
                const id = at + '-' + n;
                if (e.historyOnly && e.sharedBy && e.app) {
                    put({ kind: 'msg', id: id + '-share', owner: me, from: e.sharedBy, to: me, time,
                        source: true, historyOnly: true, silent: true, ...appShare({ ...e, id }) }, at, i);
                    return;
                }
                const outgoing = !e.deviceName && e.from === me && (e.kind === 'msg' || e.channel === '短信');
                if (outgoing && together.length && !e.another) {
                    const matched = together.find((item) => !used.has(item.id) && eventKey(item) === eventKey(e));
                    if (matched) {
                        used.add(matched.id);
                        return;
                    }
                }
                let prior;
                if (!m.is_user && outgoing && !e.another) {
                    const prevKey = floors[i - 1] || 'start';
                    const previous = byKey.get(prevKey) || [];
                    const key = eventKey(e);
                    const same = (x) => !used.has(x.id) && (!x.source || chat[i - 1]?.is_user) &&
                        x.from === me && x.kind === e.kind && eventKey(x) === key;
                    prior = previous.find(same);
                    if (!prior && parsed[i - 1]?.archived && chat[i - 1].is_user)
                        prior = dialogues.get(e.to)?.find((x) => x.at === prevKey && same(x));
                    // Deleting the user's bubble also hides an echo of that
                    // same action in the next reply, even after a reload.
                    if (!prior && hidden.size)
                        for (const old of hidden) {
                            const x = messages.get(old);
                            if (x?.at === prevKey && same(x)) { prior = x; break; }
                        }
                    if (prior) {
                        used.add(prior.id);
                        if (prior.kind === 'msg') echoes.push({ ...prior, anchor: e.anchor, sourceId: id });
                    }
                }
                if (!prior) put({ ...e, time, id, source: true }, at, i);
                if (outgoing && e.settlement) {
                    put({ kind: 'action', op: e.settlement, target: prior?.id || id, id: id + '-receipt',
                        owner: me, from: e.to, to: me, time, source: true,
                        ...(e.historyOnly && { historyOnly: true }) }, at, i);
                }
            };
            // A last message, deletion and later request on a single floor
            // must respect source order. Keep legacy verification ordering
            // for unrelated contacts and stories without these actions.
            const ordered = (e) => f.relationships?.has(e.from === me ? e.to : e.from);
            f.events.forEach((e, n) => {
                if (e.kind === 'friendRequest' && !ordered(e)) emit(e, n);
            });
            for (const phase of [1, 2, 3])
                f.events.forEach((e, n) => {
                    if (ordered(e)) {
                        if (phase === 3) emit(e, n);
                        return;
                    }
                    if (e.kind === 'friendRequest') return;
                    const order = e.kind === 'friendAccept' ? 1 : e.beforeChat ? 2 : 3;
                    if (order === phase) emit(e, n);
                });
            if (!m.is_user && !m.is_system && (stream.length > start || echoes.length))
                captureChats([...echoes, ...stream.slice(start)], at, i);
            const eventIndex = (scene) => {
                const first = scene.items[0];
                const id = (first.sourceId || first.id).replace(/-(share|receipt)$/, '');
                return id.startsWith(at + '-') ? Number(id.slice(at.length + 1)) : -1;
            };
            for (let j = firstScene; j < scenes.length && f.markers.length; j++)
                scenes[j].marker = f.markers[eventIndex(scenes[j])];
            // Private chat cards require settled verification/payment state,
            // so they are built last. Restore source order before placement.
            if (scenes.length > firstScene + 1 && f.events.some((e) => e.anchor) && !f.events.some((e) => e.beforeChat)) {
                const pages = scenes.splice(firstScene);
                pages.sort((a, b) => eventIndex(a) - eventIndex(b));
                for (const page of pages) scenes.push(page);
            }
        }
        if (lastActor === i && lastStatus.time) sceneTime = lastStatus.time;
        addTurns(at, i);
    }
    const lastChat = new Map();
    for (const scene of scenes) if (scene.who) lastChat.set(scene.who, scene);
    for (const scene of lastChat.values()) scene.latest = true;
    for (const id of hidden) {
        messages.delete(id);
        if (!payments.get(id)?.receipt) payments.delete(id);
    }
    for (const e of stream) {
        if (e.kind === 'action') e.text = actionText(e, messages.get(e.target));
        // Keep the link for on-screen quotes without re-injecting hidden text
        // through a reply on a later, still visible floor.
        if (e.kind === 'msg' && e.quote && !messages.get(e.quote)?.historyOnly)
            e.quotedText = asMessage(e.from, e, messages);
    }
    const currentIds = new Set();
    for (const pages of currentPages.values())
        for (const page of pages) for (const item of page.items) currentIds.add(item.id);
    return {
        friends,
        voiceCalls,
        activeCall,
        relations,
        appItems,
        dialogues,
        chatPayments: payments,
        payments: new Map([...payments].filter(([, e]) => !e.historyOnly)),
        moments,
        stream,
        screens,
        scenes: scenes.filter((scene) => {
            if (scene.route === 'newFriends') return friends.get(scene.items[0].from)?.id === scene.id;
            if (scene.route === 'moments')
                return !relations.has(scene.event.from) && !relations.has(moments.get(scene.post)?.from);
            return !relations.get(scene.who)?.deleted;
        }),
        currentPages,
        characterPages,
        characterOrders,
        currentIds,
        conversationIndex,
        groupPages: [...groups.values()].flat().sort((a, b) => conversationIndex.get(a.id) - conversationIndex.get(b.id)),
        ...characterBackground(stream, partner),
        aliases,
        active,
        byKey,
        floors,
        messages,
        sceneTime,
        sceneDate,
        lastActor,
        lastHeader: parsed[lastActor]?.clock,
        last: floors.at(-1) || 'start',
    };
}
export function line(e, me, read, discussion) {
    // Reactions are consumed by socialRound. Keep shared cards in the UI,
    // but never replay a user's social forward as an ordinary older message.
    if (e.privateOrder || (e.kind === 'msg' && e.from === me && ['xhs', 'weibo'].includes(e.share?.app))) return '';
    const tag = e.time ? e.time + ' ' : '';
    if (e.app) {
        const s = appLine(e, read);
        return s ? tag + s : '';
    }
    if (e.kind === 'voiceDecision') {
        const op = { answer: '接听了', decline: '拒接了', end: '挂断了' }[e.op];
        return tag + e.from + op + e.to + '的微信语音通话。';
    }
    if (e.kind === 'relationship') return tag + '微信 ' + relationText(e) + '。';
    if (e.kind === 'friendAccept' && e.outgoing) return tag + e.to + ' 已通过玩家的微信好友申请，现在可以私聊。';
    if (e.kind === 'friendRequest')
        return tag + e.from + ' 向玩家发送了微信好友申请' +
            (e.text ? '，验证消息为 ' + JSON.stringify(e.text) : '') + (e.accepted ? '' : '（尚未通过，不能私聊）');
    if (e.kind === 'friendAccept') return tag + '玩家已通过 ' + e.to + ' 的微信好友申请，现在可以私聊。';
    if (isSceneScreen(e)) return '';
    if (e.kind === 'record' && e.background) return '';
    if (e.kind === 'record' && e.channel === '微信群') {
        if (!e.member || e.owner !== me) return '';
        return tag + '微信群' + JSON.stringify(e.title) + '（仅群成员可见）' + e.from + ' ' +
            JSON.stringify(e.text) + (e.from !== me && !read.has(e.id) ? '（' + me + '未读）' : '');
    }
    if (e.kind === 'record')
        return (
            tag + e.channel + ' ' + e.from + ' ' + JSON.stringify([e.title, e.text].filter(Boolean).join(' '))
        );
    if (e.kind === 'song') return tag + e.from + ' 在音乐里播放 ' + JSON.stringify(e.text);
    if (e.kind === 'music') return tag + e.from + ' 和 ' + e.to + ' ' + e.text;
    if (e.kind === 'action') return e.text ? tag + '微信 ' + e.text : '';
    if (e.recalled) return '';
    if (e.kind === 'msg')
        return (
            tag +
            '微信私聊 ' +
            e.from +
            ' → ' +
            e.to +
            ' ' +
            JSON.stringify(e.quotedText || messageText(e)) +
            (e.to === me && !e.silent && !read.has(e.id) ? '（' + me + '未读）' : '')
        );
    if (e.kind === 'moment' && e.from === e.owner) return '';
    if (e.kind === 'moment' && e.activityOnly) return tag + e.from + ' 更新了朋友圈';
    if (e.kind === 'moment')
        return (
            tag +
            e.from +
            ' 发朋友圈 ' +
            JSON.stringify(e.text) +
            (e.photoId ? ' [附刚才的微信照片]' : e.note || e.media ? ' [配图]' : '') +
            (discussion && discussion.id === e.id ? discussion.text : '')
        );
    return '';
}

export function parseReply(raw, allowScene = true) {
    const text = String(raw || '')
        .replace(/<think>[\s\S]*?<\/think>/gi, '')
        .trim();
    const first = text.indexOf('{'),
        last = text.lastIndexOf('}');
    if (first < 0 || last < first) return null;
    let v;
    try {
        v = JSON.parse(text.slice(first, last + 1));
    } catch {
        return null;
    }
    if (v && typeof v.messages === 'string') v.messages = [v.messages];
    let extraReply = false;
    if (typeof v?.socialReply === 'string' && v.socialReply.trim()) {
        v.messages ??= [];
        if (
            Array.isArray(v.messages) &&
            !v.messages.some((x) => typeof x === 'string' && x.trim() === v.socialReply.trim())
        ) {
            v.messages.unshift(v.socialReply.trim());
            extraReply = true;
        }
    }
    const friendAction = ['block', 'delete'].includes(v?.friendAction) ? v.friendAction : '';
    if (friendAction) v.messages ??= [];
    const moment = v && replyMoment(v);
    const interactions = Array.isArray(v?.momentInteractions) ? v.momentInteractions : [];
    if (interactions.length) v.messages ??= [];
    if (moment) {
        v.messages ??= [];
        if (Array.isArray(v.messages))
            v.messages = v.messages.filter(
                (x) => !momentKind(x?.type) && !(typeof x === 'string' && /^[【\[]朋友圈[】\]]/.test(x)),
            );
    }

    const requests = new Map();
    if (Array.isArray(v?.messages))
        v.messages = v.messages.map((x, index) => {
            const sticker = ['sticker', '表情包', '表情'].includes(x?.type);
            if (sticker && x.intent) {
                const request = stickerRequest(x);
                if (!request || request.text.length + request.fallback.length > 2000) return null;
                requests.set(index, request);
                return request.text;
            }
            return sticker && clean(x.name || x.text || x.label)
                ? '[表情包] ' + clean(x.name || x.text || x.label).replace(/^[【\[](表情包|表情)[】\]]\s*/, '')
                : ['photo', 'image', '图片', '照片'].includes(x?.type) && clean(x.text || x.description || x.image)
                  ? '[图片] ' + clean(x.text || x.description || x.image)
                  : ['voice', '语音'].includes(x?.type) && typeof x.text === 'string' && x.text.trim()
                    ? /^[【\[]语音/.test(x.text)
                        ? x.text
                        : '[语音] ' + x.text
                    : x;
        });
    if (
        !v ||
        !Array.isArray(v.messages) ||
        v.messages.length > (extraReply ? 11 : 10) ||
        v.messages.some((x) => typeof x !== 'string' || x.length > 2000) ||
        (v.scene != null && typeof v.scene !== 'string') ||
        v.scene?.length > 5000
    )
        return null;
    const messages = v.messages.map((s, i) => requests.get(i) || clean(s, 2000)).filter(Boolean);
    const scene = allowScene ? clean(v.scene, 5000) : '';
    const apps = Array.isArray(v.apps) ? v.apps.slice(0, 3) : [];
    if (!messages.length && !scene && !moment && !interactions.length && !friendAction && !apps.some((e) => e?.share === true))
        return null;
    if ([...v.messages, scene].some((s) => /<!--\s*JJPHONE|<\/?(?:script|iframe|form|style)\b/i.test(s))) return null;
    return {
        messages,
        scene,
        ...(moment ? { moment } : {}),
        ...(friendAction ? { friendAction } : {}),
        ...(interactions.length ? { interactions } : {}),
        apps,
    };
}
