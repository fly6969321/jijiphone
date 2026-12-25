import { relationPrompt, relationshipRule } from './relations.js';
import { hasStoryBook, bookHeader, bookEnd, groups, stickerRule } from './story-book.js';
import { orderFinished } from './world.js';
import { rule, ruleSections, template, joinRules } from './prompt-book.js';
import { voiceProvider } from './voice.js';
import { storyEvents, coreStoryKeys, optionalStoryKeys } from './story-formats.js';
import { storyBackground } from './prompt-topics.js';
import { pendingPayments, receiptPrompt } from './story-payments.js';
export { ruleSections, ruleScope, savedRules } from './prompt-book.js';

// Preview the complete template when called without a topic selection.
export function storyPrompt(p, device, round, live, timeline = p.timeline, topics, existing = '') {
    const need = (key) => {
        if (key === 'momentReply') return round?.refs?.size;
        if (key === 'socialReply' && !topics) return round?.active?.size;
        return !topics || topics.has(key);
    };
    const render = (key) => rule(p, key, { device, indices: '' });
    const section = (key) => {
        const text = render(key);
        return text && '【' + storyEvents[key][0] + '】' + text;
    };
    const book = hasStoryBook(existing);
    const loaded = (...names) => names.some((name) => existing.includes(bookHeader(name)));
    const privateRules = loaded(groups.wechat);
    // The basic schema must be available before the model starts writing.
    // A triggered book entry only adds a worked example.
    const basicSticker = !existing.includes(stickerRule) &&
        !/【微信私聊 · 表情包】[^【]*\bintent\b/.test(existing) &&
        (book || (!need('sticker') && template(p, 'storySticker'))) && stickerRule;
    const opening = book ? '' : joinRules(render('story'), ...coreStoryKeys.map(section));
    const pendingCash = pendingPayments(timeline, p.me);
    const relations = relationPrompt(timeline, p.me);
    const call = timeline?.activeCall;
    if (!call && !relations && topics?.size === 0 && !round?.text && !live && !pendingCash.length && !privateRules) return joinRules(opening, basicSticker);
    const sections = [];
    const included = new Set();
    for (const key of optionalStoryKeys) {
        const topic = storyEvents[key][2];
        if (topic === 'sticker' && book) continue;
        if (!need(topic)) continue;
        const text = section(key);
        if (!text) continue;
        included.add(topic);
        sections.push(text);
    }
    const has = (key) => included.has(key);
    // A permanent example is not evidence that a transaction or a chat
    // occurred. Only real cues can pull in the other shared instructions.
    const special = ['voice', 'red', 'transfer', 'photo'].some(need) || ['location', 'shareMusic'].some(has);
    const wechat = privateRules || need('chat') || special || ['sticker', 'contact', 'pat', 'friend', 'forward'].some(has);
    const friends = wechat ? [...(timeline?.friends?.values() || [])].filter((e) => !e.historyOnly) : [];
    const pending = friends.filter((e) => !e.accepted).map((e) => e.from);
    const accepted = friends.filter((e) => e.accepted && !timeline?.relations?.has(e.from)).map((e) => e.from);
    const types = special && (!topics || template(p, 'storyTypes') !== ruleSections.types[1]) && render('storyTypes');
    const food = need('food') && (render('storyFood') || render('storyApps'));
    const share = need('food') || need('shop') || need('social');
    // The book owns the static instructions. The live IDs are known only to
    // the current branch. An action in the phone may have no keyword in prose.
    const pendingScreens = [...(timeline?.characterOrders?.values() || [])]
        .filter((e) => !orderFinished(e) && e.ix >= timeline.floors.length - 10)
        .slice(-4).map((e) => [e.deviceName, e.app, e.orderKey || e.id, e.title, e.status]);
    const runtime = joinRules(
        basicSticker,
        call && '【微信语音通话】' + JSON.stringify(call.from) +
            (call.callState === 'connected'
                ? '与' + p.me + '已经接通。通话内容由正文承接，不要重复来电，不替' + p.me + '说话。'
                : '正在呼叫' + p.me + '。等待本人决定是否接听，不自动接通，不重复来电。'),
        relations,
        book && (wechat || relations) && !existing.includes('friendBlock') && relationshipRule,
        receiptPrompt(pendingCash),
        topics && storyBackground(timeline, p.me, topics),
        pendingScreens.length && '手机在途订单[机主,类型,编号,商品,状态]，仅在这部手机有新进度时沿用 "device":"char" 和原 order。' + p.me + '未必知情。' + JSON.stringify(pendingScreens),
        pending.length && '微信好友申请待验证：' + JSON.stringify(pending) + '。等待' + p.me + '通过验证，不重复申请，不提前私聊。',
        accepted.length && p.me + '与这些微信好友已经通过验证 ' + JSON.stringify(accepted) + '。可以正常私聊，不必重复添加。',
        live && '【此刻共听】' + live,
    );
    if (book) return joinRules(
        runtime,
        round?.refs?.size && !loaded(groups.wechat, '朋友圈互动') && section('storyInteractionFormat'),
        need('socialReply') && !loaded(groups.weibo, groups.xhs, '微博与小红书互动') && section('storySocialFormat'),
        ...['food', 'shop'].map((app) => need(app) && !loaded(groups.orders, app === 'food' ? '美团外卖' : '淘宝购物') &&
            section(app === 'food' ? 'storyFood' : 'storyShop')),
    );
    return joinRules(
        opening,
        runtime,
        ['group', 'sms', 'mail', 'weibo', 'xhs', 'hot', 'food', 'shop', 'forum', 'douban'].some(has) &&
            '把手机注释写在对应的正文段落下。第一条的 anchor 原样复制该段里的动作短句。同一段内按顺序写出可见内容。已经同步的消息不重复发送。',
        ...sections,
        types,
        food && render('foodDelivery'),
        share && render('storyApps'),
        (need('music') || need('notice') || need('call')) && render('storyOther'),
        need('inbox') && render('storyInbox'),
        (need('moment') || need('social') || need('hot')) && render('storyPosts'),
        (!topics || topics.size) && render('storyHistory'),
        (need('food') || need('shop') || (need('postPhoto') && (has('weibo') || has('xhs')))) && render('gallery'),
        round?.text && render('socialContext'),
        round?.ownPost && render('storyMoment'),
        round?.refs.size && render('storyInteraction'),
        round?.refs.size && template(p, 'interactionFields') !== ruleSections.interactionFields[1] && render('interactionFields'),
        round?.active?.size && render('storySocial'),
    );
}
export function onlinePrompt(
    p,
    who,
    { inputs = [], retry = false, allowScene = false, live, music, visionIds = [], gifts = [], social, pendingCash = [] },
) {
    const vars = { char: who, indices: gifts.join('、') };
    const render = (key) => rule(p, key, vars);
    const stickers = joinRules(render('sticker'), render('stickerFormat'));
    const listening = live && '【此刻共听】' + live;
    const now = [p.clockState?.date || p.timeline?.sceneDate, p.clockState?.time || p.timeline?.sceneTime]
        .filter(Boolean)
        .join(' ');
    // A manual invitation to talk about music is a separate task, even after a shopping chat.
    if (music)
        return joinRules(
            listening,
            stickers,
            render('music'),
            render('musicFormat'),
        );

    // Talking about work, a meal or a post does not start an app task.
    // Keep only an explicit request to forward a card to this private chat.
    const card = !retry && inputs.some((text) =>
        /(?:转发|分享|发给我|发我|给我发).{0,16}(?:链接|卡片|笔记|微博|帖子|商品|小红书)|(?:链接|卡片|笔记|微博|帖子|商品|小红书).{0,16}(?:转发|分享|发给我|发我)/u.test(text));
    const moment = !retry && render('moment');
    return joinRules(
        render('chat'),
        now && '【此刻剧情时间】' + now,
        listening,
        render('chatStart'),
        JSON.stringify(inputs),
        visionIds.length && joinRules(render('vision'), '消息序号 ' + visionIds.join('、') + '。'),
        social?.text && render('socialContext'),
        social?.text,
        social?.active?.size && render('social'),
        render('types'),
        render('photoDetail'),
        voiceProvider(p, who) !== 'local' && render('voice'),
        stickers,
        gifts.length && joinRules(render('giftInfo'), render('gift')),
        receiptPrompt(pendingCash, true),
        card && render('wechatCard'),
        moment,
        moment && render('chatPostThread'),
        social?.refs.size && render('interaction'),
        social?.refs.size && render('interactionFields'),
        social?.refs.size && render('interactionFormat'),
        social?.active?.size && render('socialFormat'),
        render(allowScene ? 'scene' : 'noScene'),
        render('chatFormat'),
        !retry && render('chatFriend'),
        retry && '请换个自然的说法，重新回复上面这组微信。只在 messages 里写本轮回复，scene 留空。已经发生的收付款、转发和应用动态保持不变，不要重复执行。',
    );
}
