import test from 'node:test';
import assert from 'node:assert/strict';
import { Phone } from '../phone.js';
import { groups, ruleSections, rule, ruleScope, savedRules } from '../prompt-book.js';
import { onlinePrompt, storyPrompt } from '../online-rules.js';
import { photoSubject, searchUrl, commonsResults, OnlineGallery } from '../gallery.js';
import { localItems, parseApp } from '../world.js';
import { AppUI } from '../world-view.js';

function setup() {
    const calls = [];
    const ctx = {
        chatId: 'card',
        chatMetadata: {},
        characterId: 0,
        name1: '冉冉',
        name2: '方亦楷2.0',
        characters: [{ name: '方亦楷2.0', avatar: 'v2.png', description: '住在雾港' }],
        extensionSettings: {},
        chat: [{ mes: '早晨', send_date: 'now', name: '方亦楷2.0' }],
        generateRaw: async ({ systemPrompt, prompt }) => {
            calls.push(systemPrompt + '\n' + prompt);
            return '[]';
        },
    };
    const p = new Phone(
        () => ctx,
        () => {},
    );
    p.prefs.autoFill = false;
    return { p, ctx, calls };
}
test('每个提示词只有一个入口，正文和小红书忽略旧覆盖', () => {
    const { p } = setup();
    const story = storyPrompt(p, p.me);
    assert.equal(story.split('【咕叽Phone · 手机事件使用规则】').length, 2);
    assert.match(story, /已发生的手机记录/);
    assert.doesNotMatch(story, /\{\{(device|char|user)\}\}/);
    const visible = Object.values(groups).flat();
    assert.equal(new Set(visible).size, visible.length);
    for (const key of visible) assert.ok(Object.hasOwn(ruleSections, key));
    for (const key of ['xhs', 'food', 'shop', 'ranking', 'feedFormat', 'replyFormat', 'apps', 'chatAppThread'])
        assert.ok(!visible.includes(key), key);
    p.prefs.onlineRules = { chat: '保留微信', story: '{{device}}借给了{{user}}', xhs: '全局推荐', unused: '其他' };
    p.db.onlineRules = { story: '旧正文', xhs: '' };
    assert.equal(rule(p, 'story', { device: '{{char}}' }), '{{char}}借给了冉冉');
    assert.equal(rule(p, 'chat'), '保留微信');
    assert.equal(ruleScope(p), '全局自定义');
    assert.equal(savedRules(p.prefs).unused, undefined);
    assert.equal(rule(p, 'xhs'), '全局推荐');
});
test('线上与正文只使用全局值或默认值，旧聊天的空值和内容都不再覆盖', () => {
    const { p } = setup();
    p.db.onlineRules = {};
    p.prefs.onlineRules = {};
    for (const keys of Object.values(groups)) {
        for (const key of keys) {
            p.db.onlineRules[key] = '旧内容';
            assert.equal(rule(p, key), rule({ ...p, db: {} }, key), key);
            p.prefs.onlineRules[key] = '全局新内容';
            assert.equal(rule(p, key), '全局新内容', key);
            p.db.onlineRules[key] = '';
            assert.equal(rule(p, key), '全局新内容', key);
            p.prefs.onlineRules[key] = '';
            assert.equal(rule(p, key), '', key);
        }
    }
    p.db.onlineRules = { ranking: '旧热搜' };
    p.prefs.onlineRules = {};
    assert.equal(ruleScope(p), '默认');
});
test('第一个旧聊天的微信段落迁入全局，切换聊天仍使用迁入后的内容', () => {
    const { p, ctx } = setup();
    p.setup({ onlineRules: { chat: '旧微信规则', xhsStyle: '全局风格' } });
    p.db.onlineRules = { chat: '仅这段微信', xhsStyle: '仅这段剧情', ranking: '' };
    p.save();
    const saved = JSON.stringify(ctx.chatMetadata);
    ctx.chatMetadata = JSON.parse(saved);
    p.attach();
    assert.equal(rule(p, 'xhsStyle'), '全局风格');
    assert.equal(rule(p, 'ranking'), ruleSections.ranking[1]);
    assert.equal(rule(p, 'chat'), '仅这段微信');
    assert.equal(p.db.onlineRules.xhsStyle, '仅这段剧情');
    ctx.chatId = 'new';
    ctx.chatMetadata = {};
    p.attach();
    assert.equal(rule(p, 'xhsStyle'), '全局风格');
    assert.equal(rule(p, 'chat'), '仅这段微信');
    assert.equal(rule(p, 'ranking'), ruleSections.ranking[1]);
});

test('正文、微信的隐藏标记及互动格式均能替换，正文和私聊的表情格式分别生效', () => {
    const { p } = setup();
    p.prefs.onlineRules = Object.fromEntries(Object.keys(ruleSections).map((k) => [k, '!' + k + '!']));
    const social = { refs: new Map([['P', '1']]), active: new Set(['2']), text: '公开互动' };
    const story = storyPrompt(p, p.me, social, '歌名');
    for (const k of [
        'story',
        'storyOther',
        'storyTypes',
        'storyApps',
        'storyInteraction',
        'storyInteractionFormat',
        'storySocial',
        'storySocialFormat',
        'storyHistory',
        'storySticker',
    ])
        assert.ok(story.includes('!' + k + '!'), k);
    assert.doesNotMatch(story, /JJPHONE|照常推进|!stickerFormat!/);
    const wx = onlinePrompt(p, p.main, { inputs: ['淘宝下单 {{char}}'], gifts: [1], visionIds: [1], social });
    for (const k of [
        'chat',
        'chatStart',
        'chatFormat',
        'noScene',
        'gift',
        'giftInfo',
        'vision',
        'social',
        'interaction',
        'interactionFormat',
        'socialFormat',
        'stickerFormat',
        'socialContext',
    ])
        assert.ok(wx.includes('!' + k + '!'), k);
    assert.match(wx, /淘宝下单 \{\{char\}\}/);
    assert.doesNotMatch(wx, /仅输出 JSON|共享表情包|转账不等于|!apps!|!foodDelivery!|!wechatCard!/);
    assert.match(onlinePrompt(p, p.main, { inputs: ['把链接发我'] }), /!wechatCard!/);
    assert.match(onlinePrompt(p, p.main, { music: '歌曲' }), /!music!\n!musicFormat!/);
});
test('实际应用请求使用各自的推荐、搜索、评论、热搜与格式，选题池可完全替换', async () => {
    const { p, calls } = setup();
    p.prefs.onlineRules = Object.fromEntries(Object.keys(ruleSections).map((k) => [k, '!' + k + '!']));
    p.db.onlineRules = { xhsStyle: '失效的局部风格', xhs: '旧推荐' };
    Object.assign(p.prefs.onlineRules, {
        xhsStyle: '{{topics}} {{audience}}',
        interests: '新选题',
        audiences: '新视角',
        xhs: '全局{{count}}条',
    });
    const generate = async (app, query = '', id = '', options = {}) => {
        const len = calls.length;
        await p.world.generate(app, query, id, options);
        assert.equal(calls.length, len + 1);
        return calls.at(-1);
    };
    for (const app of ['xhs', 'weibo', 'food', 'shop']) {
        const prompt = await generate(app);
        assert.ok(prompt.includes('!appSystem!'));
        assert.ok(prompt.includes('!' + app + 'Format!'));
        assert.ok(prompt.includes('!gallery!'));
        if (app === 'xhs') {
            assert.match(prompt, /全局[678]条/);
            assert.match(prompt, /新选题 新视角/);
            assert.doesNotMatch(prompt, /!xhs!|美妆试色|不同的人用|失效的局部风格|旧推荐/);
        } else assert.ok(prompt.includes('!' + app + '!'));
        const filtered = await generate(app, '试试{{char}}');
        assert.ok(filtered.includes('!' + app + 'Search!'));
        assert.match(filtered, /试试\{\{char\}\}/);
        if (app === 'food' || app === 'shop') continue;
        assert.match(filtered, /!appContext!/);
        p.world.publish(app, '今天天晴', '一起赏花');
        const post = p.world.catalog(app)[0];
        const reply = await generate(app, '', post.id);
        assert.ok(reply.includes('!' + app + 'Reply!'));
        assert.match(reply, /一起赏花/);
        assert.doesNotMatch(reply, /!gallery!/);
    }
    assert.match(await generate('weibo', '', '', { ranking: true }), /!ranking!/);
    assert.match(await generate('weibo', '', '', { topic: '港口新船' }), /!weiboTopic![\s\S]+港口新船/);
    p.prefs.socialPhotoSource = 'studio';
    for (const app of ['food', 'shop']) assert.match(await generate(app), /!gallery!/);
    for (const app of ['weibo', 'xhs']) assert.doesNotMatch(await generate(app), /!gallery!/);
});
const card = {
    id: '1',
    app: 'xhs',
    kind: 'post',
    from: '路人',
    photoQuery: 'strawberry cake',
    note: '草莓蛋糕',
    background: true,
};
test('按动态和商品主体取词，跳过纯文字、已有图、自拍和私密内容，不发送原帖或订单', () => {
    const { p } = setup();
    for (const app of ['food', 'shop']) {
        for (const e of localItems(app, p.me)) assert.ok(photoSubject(p, e), e.title);
    }
    const item = parseApp(
        { store: '某某', title: '陶瓷杯', price: 15, photoQuery: 'ceramic mug' },
        p.me,
        '某某',
        '',
        'shop',
    );
    assert.equal(photoSubject(p, item), 'ceramic mug');
    const data = parseApp(
        { title: '春天', text: '春天来了', image: '自行车', photoQuery: 'red bicycle' },
        p.me,
        '网友',
        '',
        'weibo',
    );
    assert.equal(photoSubject(p, data), 'red bicycle');
    for (const special of [
        { media: '/user/files/a.jpg' },
        { note: '手持蛋糕自拍' },
        { text: '微信聊天记录' },
        { from: p.me },
        { coverType: 'text' },
    ])
        assert.equal(photoSubject(p, { ...card, ...special }), '');
    for (const phrase of [
        'https://example.invalid',
        'secret name',
        'alice',
        'A B',
        'some very long private personal title',
    ]) {
        p.contacts = () => ['Alice'];
        assert.equal(photoSubject(p, { ...card, photoQuery: phrase }), 'strawberry cake');
    }
    const e = { ...card, title: '保密的店铺地址', text: '私人备注' };
    const url = new URL(searchUrl(photoSubject(p, e)));
    assert.equal(url.host, 'commons.wikimedia.org');
    assert.equal(url.searchParams.get('gsrsearch'), 'strawberry cake filetype:bitmap');
    assert.equal(url.searchParams.get('origin'), '*');
    p.prefs.socialPhotoSource = 'studio';
    assert.equal(photoSubject(p, e), '');
});
function hit(id) {
    return {
        pageid: id,
        index: id,
        title: 'File:Strawberry cake.jpg',
        imageinfo: [
            {
                mime: 'image/jpeg',
                width: 960,
                height: 640,
                thumburl:
                    'https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/Fruit' +
                    id +
                    '.jpg/500px-Fruit' +
                    id +
                    '.jpg',
                extmetadata: {
                    Artist: { value: '<a href="bad">摄影师</a>' },
                    LicenseShortName: { value: 'CC BY-SA 4.0' },
                    LicenseUrl: { value: 'https://creativecommons.org/licenses/by-sa/4.0/' },
                },
            },
        ],
    };
}
test('仅接受图库缩略图与许可地址，作者标签转为纯文字，过滤不合适的结果', () => {
    const rows = Array.from({ length: 6 }, (_, i) => hit(i + 1));
    rows[0].imageinfo[0].thumburl = 'https://upload.wikimedia.org.example.org/a.jpg';
    rows[1].imageinfo[0].extmetadata.LicenseUrl.value = 'javascript:alert(1)';
    rows[2].imageinfo[0].mime = 'image/svg+xml';
    rows[3].title = 'File:Map logo.jpg';
    delete rows[4].imageinfo[0].extmetadata.Artist;
    const result = commonsResults({ query: { pages: rows } }, 'strawberry cake');
    assert.equal(result.length, 1);
    assert.equal(result[0].artist, '摄影师');
    assert.deepEqual(commonsResults({ error: { code: 'busy' } }, 'food'), []);
});
test('并发搜图复用请求，失败时换候选，列表详情保持同一张，切卡不回写', async () => {
    const { p } = setup();
    const hits = commonsResults({ query: { pages: [hit(1), hit(2), hit(3)] } }, 'strawberry cake');
    let calls = 0;
    const gallery = new OnlineGallery(
        p,
        async () => {
            calls++;
            return hits;
        },
        async (src) => src !== hits[0].src,
    );
    const [first, again] = await Promise.all([gallery.match(card), gallery.match(card)]);
    assert.equal(first.id, 2);
    assert.equal(first, again);
    const next = await gallery.match({ ...card, id: '2' });
    assert.equal(next.id, 3);
    assert.equal(calls, 1);
    const changed = await gallery.match(card, () => true, true);
    assert.notEqual(changed.id, first.id);
    assert.equal(await gallery.match(card), changed);
    const view = new AppUI({ p, route: 'xhs' });
    view.gallery = gallery;
    assert.equal(view.stock(card), changed.src);
    const product = localItems('shop', p.me)[0];
    view.v.route = 'shop';
    await gallery.match(product);
    const newImage = await gallery.match(product, () => true, true);
    assert.ok(view.card(product).includes(newImage.src));
    assert.ok(view.detail(product).includes(newImage.src));
    assert.ok(view.cartList({ items: [{ product, qty: 1 }] }).includes(newImage.src));
    view.v.route = 'xhs';
    const other = { ...card, id: '3' };
    let active = true;
    const interrupted = new OnlineGallery(
        p,
        async () => hits,
        async () => {
            active = false;
            return true;
        },
    );
    await interrupted.match(other, () => active);
    assert.equal(interrupted.get(other), undefined);
    const offline = new OnlineGallery(p, async () => {
        throw Error('offline');
    });
    assert.equal(await offline.match(other), undefined);
    p.prefs.socialPhotoSource = 'studio';
    assert.equal(view.stock(card), '');
});
