import { rule, joinRules } from './prompt-book.js';
import { stickerList } from './sticker-library.js';
export { ruleSections, ruleScope, savedRules } from './prompt-book.js';

export function storyPrompt(p, device, round, live) {
    const render = (key) => rule(p, key, { device, indices: '' });
    return joinRules(
        ...['story', 'storyTypes', 'storyApps', 'storyOther', 'storyDevice', 'storyHistory'].map(render),
        p.prefs.onlinePhotos !== false && render('gallery'),
        render('stickerFormat'),
        stickerList(p.db),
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
    const appTopic = /小红书|微博|外卖|下单|购物|淘宝|美团|饿了么|配送|快递|点餐|点了.{0,7}(饭|菜|奶茶|咖啡)/;
    const share = appTopic.test(inputs.join(' ')) || recent.some((e) => !e.recalled && appTopic.test(e.text));
    return joinRules(
        music
            ? joinRules(render('music'), render('musicFormat'))
            : joinRules(
                  render('chatStart'),
                  JSON.stringify(inputs),
                  render('chat'),
                  render('chatFormat'),
                  render(allowScene ? 'scene' : 'noScene'),
                  render('types'),
                  render('moment'),
              ),
        render('sticker'),
        render('stickerFormat'),
        stickerList(p.db),
        live && '【此刻共听】' + live,
        p.prefs.speech?.provider && p.prefs.speech.provider !== 'local' && render('voice'),
        share && render('apps'),
        share && p.prefs.onlinePhotos !== false && render('gallery'),
        visionIds.length && joinRules(render('vision'), '消息序号 ' + visionIds.join('、') + '。'),
        gifts.length && joinRules(render('giftInfo'), render('gift')),
        social?.refs.size && render('interaction'),
        social?.refs.size && render('interactionFields'),
        social?.refs.size && render('interactionFormat'),
        social?.text && render('socialContext'),
        social?.text,
        social?.active?.size && render('social'),
        social?.active?.size && render('socialFormat'),
    );
}
