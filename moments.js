// A post is a story event. Attachments are resolved locally, never from arbitrary
// URLs or ids printed by a model, and only from this sender's side of the chat.
const plain = (s, n = 1200) =>
    typeof s === 'string' && !/<!--|<\/?(?:script|iframe|style|form)\b|data:image\//i.test(s)
        ? s.trim().slice(0, n)
        : '';
export const momentKind = (type) => ['moment', 'moments', '朋友圈'].includes(type);
export const momentRule =
    '只有你本轮确实新发了{{user}}可见的朋友圈，才附加顶层字段 "moment":{"text":"公开文案","image":"last"}。文案像本人随手发的近况，别泄露私聊。沿用自己刚发的照片用 last，新图填画面描述，纯文字省略 image。';

export function readMoment(value) {
    if (!value) return;
    if (typeof value === 'string') value = { text: value };
    const text = plain(value.text || value.caption || value.content);
    const image = plain(value.image || value.photo || value.description, 450);
    const reuse =
        (!image && (value.useLastPhoto === true || value.image === true)) ||
        /^(?:last|latest|lastPhoto|last_photo|same|上一张|刚才那张|原图|刚才的自拍)$/i.test(image);
    const note = reuse || /^(https?:|blob:|data:|\/)/i.test(image) ? '' : image;
    if (!text && !note && !reuse) return;
    // Keep only display data. A model cannot choose a target post, sender
    // privileges or a pending user action through a nested reply.
    const reactions = [];
    if (Array.isArray(value.likes))
        for (const like of value.likes) {
            const from = plain(typeof like === 'string' ? like : like?.from, 40);
            if (from) reactions.push({ from, like: true });
        }
    if (Array.isArray(value.comments))
        for (const row of value.comments) {
            const from = plain(row?.from, 40);
            const body = plain(row?.text || row?.comment, 400);
            if (from && body) reactions.push({ from, text: body, replyTo: plain(row.replyTo, 40) });
        }
    return {
        kind: 'moment',
        text,
        ...(note ? { note } : {}),
        ...(reuse ? { reuse: true } : {}),
        ...(reactions.length ? { reactions } : {}),
    };
}

// Resolve after the parent has its stable ID. Never add synthetic floor
// positions or let a comment bind to a different post after a swipe.
export function momentThread(post, me, main) {
    const result = [];
    const person = (name) => {
        if (['作者', '楼主', '博主'].includes(name)) return post.from;
        if (['角色', '{{char}}', 'char'].includes(name)) return main;
        return name;
    };
    for (const [index, row] of post.reactions.entries()) {
        const from = person(row.from);
        if (!from || [me, post.owner, '我', '玩家', '用户', '{{user}}', 'user', 'NPC'].includes(from) ||
            /[<>\r\n]/.test(from) || (row.like && from === post.from)) continue;
        const replyTo = person(row.replyTo?.replace(/^@/, ''));
        result.push({
            id: post.id + '-r' + index,
            post: post.id,
            from,
            owner: post.owner,
            time: post.time,
            silent: true,
            background: true,
            ...(row.like ? { kind: 'like', on: true, text: '' } : { kind: 'comment', text: row.text, replyTo }),
        });
    }
    return result;
}

// Only look up an existing thread when the player brings up replies or likes.
// Attach it to its original post so a hidden floor cannot reappear on its own.
export function askedThread(timeline, me, who, input) {
    if (!input || !/评论|留言|点赞|点.{0,5}赞|谁.{0,6}赞|赞了|朋友圈.{0,12}回/.test(input)) return;
    if (!input.includes('朋友圈') && /微博|热搜|小红书|笔记|豆瓣|论坛|帖子|淘宝|美团/.test(input)) return;
    const own = [...timeline.moments.values()].filter((p) => p.owner === me && p.from === who);
    const post = own.findLast((p) => p.text && input.includes(p.text)) || own.at(-1);
    if (!post) return;
    const rows = [];
    for (const e of timeline.stream) {
        // The player's own actions travel once via socialRound, never via this lookup.
        if (e.post !== post.id || e.owner !== me || !e.background || e.from === me) continue;
        if (e.kind === 'like' && e.on) rows.push(e.from + '点赞');
        if (e.kind === 'comment')
            rows.push(e.from + (e.replyTo ? '回复' + e.replyTo : '') + '：' + e.text);
    }
    if (rows.length) return { id: post.id, text: ' 随帖互动 ' + JSON.stringify(rows) };
}

export function replyMoment(v) {
    const candidates = [
        v.moment,
        ...(Array.isArray(v.moments) ? v.moments : []),
        ...(Array.isArray(v.apps) ? v.apps.filter((x) => momentKind(x?.type)) : []),
    ];
    if (Array.isArray(v.messages))
        for (const msg of v.messages) {
            if (momentKind(msg?.type)) candidates.push(msg);
            if (typeof msg === 'string' && /^[【\[]朋友圈[】\]]/.test(msg)) candidates.push(msg.slice(5));
        }
    return candidates.map(readMoment).find(Boolean);
}

export function publishingRequest(text) {
    if (
        /(?:我刚|我已|我自己|我来|我要|我想|我在|我也|我发).{0,10}(?:朋友圈|pyq)|(?:朋友圈|pyq)(?:了[吗嘛么没]|了吗|没[？?])|我发的朋友圈/i.test(
            text,
        )
    )
        return false;
    return (
        /(?:发|晒|传|放|po|挂|贴|更).{0,18}(?:朋友圈|pyq)|(?:朋友圈|pyq).{0,12}(?:晒|发|po|放|分享|更新)/i.test(
            text,
        ) &&
        !/(?:别|不许|不要|不用|不准|不能|不想|不让|没有|没让|不可以|没必要|谁让|为什么|怎么还没).{0,10}(?:发|晒|放|朋友圈)|删除|删掉|撤回|取消发布/.test(
            text,
        )
    );
}
// A request for a photo alone does not identify an earlier private image.
export function referencesPhoto(text, quoted, sameTurn) {
    if (/纯文字|不配图|不要配图|重新拍|再拍|新拍|另一张|换一张/.test(text)) return false;
    return (
        !!quoted ||
        /这张|那张|原图|上一?张|刚[拍发]的|刚[才刚].{0,6}(?:照片|图片|自拍|发的|拍的)/.test(text) ||
        (sameTurn && /自拍|照片|图片|也发/.test(text))
    );
}

// Older chat replies sometimes only acknowledged the post. Require a paired
// request and unequivocal completion, plus a real attachment or a quoted caption.
export function acknowledged(items, me) {
    if (items.some((e) => e.kind === 'moment')) return;
    const sent = items.filter((e) => e.kind === 'msg' && e.from === me && e.owner === me);
    const who = sent.at(-1)?.to;
    if (!who || sent.some((e) => e.to !== who)) return;
    const request = sent.map((e) => e.text).join(' ');
    if (!publishingRequest(request)) return;
    const replies = items.filter((e) => e.kind === 'msg' && e.from === who && e.to === me && e.owner === me);
    const reply = replies.at(-1);
    if (!reply) return;
    const text = replies
        .map((e) => e.text)
        .filter((t) => !/^[【\[](?:图片|照片|表情|位置|转账|红包)/.test(t))
        .join(' ');
    if (
        /没.{0,4}发|还没|不(?:想|能|会|打算)?发|别发|不发|发不了|发不出|发失败|发错|删了|已经删|撤回|仅自己|私密|骗你的|假装|如果|(?:准备|打算|等会儿?|待会儿?|一会儿?|稍后|晚点|明天|下次|等下|再想想).{0,6}发|发了[吗没嘛么？?]|发了吗/.test(
            text,
        )
    )
        return;
    if (
        !/(?:已经|刚刚|刚|我|都|早就|给你|这就|[，。！\s]|^)(?:发|晒|传|贴|po)(?:出去了|出去啦|完了|好了|好啦|上去了|上去啦|了|啦|到朋友圈了|到朋友圈啦|过了|了朋友圈)|(?:朋友圈|pyq).{0,5}(?:已发|搞定|更新了|发了|发好)|(?:已发|发完|发好|发出|搞定了|搞定啦|发朋友圈了|发朋友圈啦|朋友圈已经发|朋友圈发出去|发到朋友圈了)/i.test(
            text,
        )
    )
        return;
    const caption =
        text.match(/(?:文案|配文|写的是)[：:是\s]*[「“"]([^」”"\n]+)[」”"]/)?.[1] ||
        request.match(/(?:文案|配文|写上)[：:是\s]*[「“"]([^」”"\n]+)[」”"]/)?.[1];
    const quote = sent.find((e) => e.quote)?.quote;
    const sameTurn = replies.some((e) => /^[【\[](?:图片|照片)/.test(e.text));
    return {
        kind: 'moment',
        from: who,
        owner: me,
        time: reply.time,
        id: reply.id + '-moment',
        source: true,
        text: plain(caption),
        reuse: referencesPhoto(request, quote, sameTurn),
        quote,
        recovered: true,
        photoRequest: /这张|那张|原图|刚才|刚刚|自拍|照片|图片/.test(request),
        replyCount: replies.length,
    };
}

// Short, stable per-post references work across a reload or a swipe; list positions don't.
export const momentRef = (post) => 'P' + post.id.replace(/[^a-z0-9]/gi, '').slice(-10);
export const momentNotice = (e) =>
    e.kind === 'moment' ||
    (!e.background && e.from !== e.owner &&
        ((e.kind === 'comment' && (e.author === e.owner || e.replyTo === e.owner)) ||
            (e.kind === 'like' && e.author === e.owner)));

export const interactionDefault =
    '只有能看到这条朋友圈的熟人才可能互动。按关系和性格决定是否点赞、留言或接话，不必人人都来。{{user}}回复了谁，优先由谁接着聊。别替{{user}}发言。';
export const interactionFields =
    '每次互动写成 {"post":"本轮的P编号","from":"互动者姓名","comment":"评论原话"}。post 照抄对应原帖的完整编号。点赞才加 "like":true，只点赞省略 comment，回复已有留言才加 replyTo 填对方姓名。';

export function interactionEvents(data, me, main, fallback = '') {
    if (!data || typeof data !== 'object') return [];
    const raw = plain(data.from || data.name || main, 40);
    const from = ['角色', '{{char}}', 'char'].includes(raw) ? main : raw;
    if (
        !from ||
        [me, '我', '玩家', '用户', '{{user}}', 'user', 'NPC', '互动者姓名', '角色姓名'].includes(from) ||
        /[<>\r\n]/.test(from)
    )
        return [];
    const postRef = plain(data.post || data.postId, 60) || fallback;
    if (!/^P[a-z0-9]+$/i.test(postRef)) return [];
    const replyTo = plain(data.replyTo, 40).replace(/^@/, '');
    const common = { from, owner: me, author: me, postRef };
    const events = [];
    if (data.like === true || data.op === 'like') events.push({ ...common, kind: 'like', on: true, text: '' });
    const text = plain(data.comment || data.text, 400);
    if (text && text !== '一句自然的评论')
        events.push({
            ...common,
            kind: 'comment',
            text,
            ...(replyTo ? { replyTo: ['玩家', '{{user}}'].includes(replyTo) ? me : replyTo } : {}),
        });
    return events;
}
