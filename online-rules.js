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
    // Saving the whole story page may fold storyApps into the edited body.
    const story = render('story');
    const apps = render('storyApps');
    return joinRules(
        story,
        render('storyTypes'),
        apps,
        /\bfood\b|美团|外卖/.test(apps || story) && render('foodDelivery'),
        ...['storyOther', 'storySms', 'storyInbox', 'storyPosts', 'storyDevice', 'storyHistory'].map(render),
        pending.length && '微信好友申请待验证：' + JSON.stringify(pending) + '。等待玩家操作，不重复申请，不发送私聊或代替玩家通过。',
        accepted.length && '玩家已经通过这些微信好友的验证：' + JSON.stringify(accepted) + '。可以正常私聊，不必重复添加。',
        render('photoDetail'),
        render('gallery'),
        stickers,
        stickers && stickerList(p),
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
    { inputs = [], retry = false, allowScene = false, live, music, visionIds = [], gifts = [], recent = [], social },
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
            stickers && stickerList(p),
            render('music'),
            render('musicFormat'),
        );

    const foodTopic =
        /外卖|美团|饿了么|骑手|点餐|送餐|(?:点|买|订|叫).{0,8}(?:饭|菜|餐|奶茶|咖啡|蛋糕|云吞面|粥|一份|一杯)/;
    const appTopic = /小红书|微博|下单|订单|购物|淘宝|配送|送到了|到哪了|发货|签收|快递|(?:点|买|订|叫).{0,8}(?:花|一件|一单)/;
    const mentions = (pattern) =>
        pattern.test(inputs.join(' ')) || recent.some((e) => !e.recalled && pattern.test(e.text));
    const food = mentions(foodTopic);
    const share = !retry && (food || mentions(appTopic));
    const apps = share && render('apps');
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
        stickers && stickerList(p),
        gifts.length && joinRules(render('giftInfo'), render('gift')),
        apps,
        food && apps && render('foodDelivery'),
        share && render('gallery'),
        apps && mentions(/微博|小红书/) && render('chatAppThread'),
        moment,
        moment && render('chatPostThread'),
        social?.refs.size && render('interaction'),
        social?.refs.size && render('interactionFields'),
        social?.refs.size && render('interactionFormat'),
        social?.active?.size && render('socialFormat'),
        render(allowScene ? 'scene' : 'noScene'),
        render('chatFormat'),
        retry && '请换个自然的说法，重新回复上面这组微信。只在 messages 里写本轮回复，scene 留空。已经发生的收付款、转发和应用动态保持不变，不要重复执行。',
    );
}
