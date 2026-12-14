import { rule, joinRules } from './prompt-book.js';
import { voiceProvider } from './voice.js';
import { stickerList } from './sticker-library.js';
export { ruleSections, ruleScope, savedRules } from './prompt-book.js';

export function storyPrompt(p, device, round, live, timeline = p.timeline) {
    const friends = [...(timeline?.friends?.values() || [])];
    const pending = friends.filter((e) => !e.accepted).map((e) => e.from);
    const accepted = friends.filter((e) => e.accepted).map((e) => e.from);
    const render = (key) => rule(p, key, { device, indices: '' });
    const stickers = render('stickerFormat');
    return joinRules(
        ...['story', 'storyTypes', 'storyApps', 'storyOther', 'storyDevice', 'storyHistory'].map(render),
        pending.length && '微信好友申请待验证：' + JSON.stringify(pending) + '。等待玩家操作，不重复申请，不发送私聊或代替玩家通过。',
        accepted.length && '玩家已经通过这些微信好友的验证：' + JSON.stringify(accepted) + '。可以正常私聊，不必重复添加。',
        render('photoDetail'),
        p.prefs.onlinePhotos !== false && render('gallery'),
        stickers,
        stickers && stickerList(p.db),
        round?.text && render('socialContext'),
        round?.ownPost && render('storyMoment'),
        round?.refs.size && render('storyInteraction'),
        round?.refs.size && render('interactionFields'),
        round?.refs.size && render('storyInteractionFormat'),
        round?.active?.size && render('storySocial'),
        round?.active?.size && render('storySocialFormat'),
        live && '【此刻共听】' + live,
    );
}
export function onlinePrompt(
    p,
    who,
    { inputs = [], allowScene = false, live, music, visionIds = [], gifts = [], recent = [], social },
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
            stickers && stickerList(p.db),
            render('music'),
            render('musicFormat'),
        );

    const appTopic =
        /小红书|微博|外卖|下单|订单|购物|淘宝|美团|饿了么|配送|送到了|骑手|到哪了|发货|签收|快递|点餐|(?:点|买|订|叫).{0,8}(?:饭|菜|餐|奶茶|咖啡|蛋糕|花|一份|一杯|一件|一单)/;
    const share = appTopic.test(inputs.join(' ')) || recent.some((e) => !e.recalled && appTopic.test(e.text));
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
        stickers && stickerList(p.db),
        gifts.length && joinRules(render('giftInfo'), render('gift')),
        share && render('apps'),
        share && p.prefs.onlinePhotos !== false && render('gallery'),
        render('moment'),
        social?.refs.size && render('interaction'),
        social?.refs.size && render('interactionFields'),
        social?.refs.size && render('interactionFormat'),
        social?.active?.size && render('socialFormat'),
        render(allowScene ? 'scene' : 'noScene'),
        render('chatFormat'),
    );
}
