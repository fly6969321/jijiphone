// A post is a story event. Attachments are resolved locally, never from arbitrary
// URLs or ids printed by a model, and only from this sender's side of the chat.
const plain = (s, n = 1200) =>
    typeof s === 'string' && !/<!--|<\/?(?:script|iframe|style|form)\b|data:image\//i.test(s)
        ? s.trim().slice(0, n)
        : '';
export const momentKind = (type) => ['moment', 'moments', '朋友圈'].includes(type);
export const momentRule =
    '本轮如果你实际发布朋友圈，必须在同一 JSON 顶层加入 "moment":{"text":"朋友圈公开文案","image":"last"}。转发刚才或本轮自己发给玩家的照片用 last，照片沿用原图。新图的 image 写具体画面描述，纯文字省略 image。未发、拒绝、准备发或只是谈论时不要添加。不要代替玩家发，也不要把私聊、画面描述写成文案。';

export function readMoment(value) {
    if (!value) return;
    if (typeof value === 'string') value = { text: value };
    const text = plain(value.text || value.caption || value.content);
    const image = plain(value.image || value.photo || value.description, 450);
    const reuse =
        value.useLastPhoto === true ||
        value.image === true ||
        /^(?:last|latest|lastPhoto|last_photo|same|上一张|刚才那张|原图|刚才的自拍)$/i.test(image);
    const note = reuse || /^(https?:|blob:|data:|\/)/i.test(image) ? '' : image;
    if (!text && !note && !reuse) return;
    return { kind: 'moment', text, ...(note ? { note } : {}), ...(reuse ? { reuse: true } : {}) };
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
    return {
        kind: 'moment',
        from: who,
        owner: me,
        time: reply.time,
        id: reply.id + '-moment',
        source: true,
        text: plain(caption),
        reuse: !/纯文字|不配图|不要配图|重新拍|再拍|新拍|另一张/.test(request),
        quote: sent.find((e) => e.quote)?.quote,
        recovered: true,
        photoRequest: /这张|那张|原图|刚才|刚刚|自拍|照片|图片/.test(request),
        replyCount: replies.length,
    };
}

// Short, stable per-post references work across a reload or a swipe; list positions don't.
export const momentRef = (post) => 'P' + post.id.replace(/[^a-z0-9]/gi, '').slice(-10);
export const momentNotice = (e) =>
    e.kind === 'moment' || (['like', 'comment'].includes(e.kind) && e.author === e.owner && e.from !== e.owner);

export const interactionDefault =
    '本轮有玩家的朋友圈可互动。根据人设安排当前角色和剧情里能看到此动态的熟人或 NPC 点赞、评论，或相互接话。玩家回复朋友时优先让对方接话。不要替玩家发言，不泄露私聊，不编陌生账号。';
export function interactionRule(story, behavior = interactionDefault) {
    const item =
        '"post":"对应的P编号","from":"互动者姓名","like":true,"comment":"一句自然的评论","replyTo":"可选的被回复者姓名"';
    return (
        '\n' +
        behavior +
        (story
            ? '在文末按每人每条动态一份追加隐藏标记 <!--JJPHONE {"type":"momentInteraction",' + item + '}-->。'
            : '在微信回复 JSON 顶层增加 "momentInteractions":[{' + item + '}]，互动不要放进 messages 或 scene。') +
        '只使用本轮给出的 P 编号。只点赞省略 comment，不点赞省略 like，不是回复他人时省略 replyTo。'
    );
}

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
