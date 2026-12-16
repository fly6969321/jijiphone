import test from 'node:test';
import assert from 'node:assert/strict';
import { Phone } from '../phone.js';
import { OnlineGallery, photoSubject } from '../gallery.js';
import { socialSource } from '../photo-source.js';

function phone(t) {
    const ctx = {
        chatId: 'A',
        name1: '小迟',
        name2: '沈砚',
        chat: [{ name: '沈砚', mes: '下雨了。', send_date: 't0' }],
        chatMetadata: {},
        extensionSettings: {},
    };
    const p = new Phone(() => ctx);
    const draws = [];
    globalThis.jijiDrawgen = {
        listSites: () => [{ id: 'wechat' }, { id: 'social' }],
        draw: async (desc, site) => {
            draws.push([site, desc]);
            return { image: '/user/files/jjphone-' + draws.length + '.png' };
        },
    };
    t.after(() => delete globalThis.jijiDrawgen);
    p.setup({ photoSite: 'wechat', socialSite: 'social', socialPhotoSource: 'gallery' });
    const story = async (events) => {
        const mes = '他打开了手机。<!--JJPHONE ' + JSON.stringify(events) + '-->';
        const i = ctx.chat.push({ name: p.main, mes, send_date: 't' + ctx.chat.length }) - 1;
        p.sync(i, true);
        await p.studio.chain;
    };
    return { ctx, p, draws, story };
}

test('旧设置沿用原来优先使用的来源，显式选择优先，备用图开关失效', () => {
    assert.equal(socialSource(), 'gallery');
    assert.equal(socialSource({ socialDraw: true, stockPhotos: true }), 'gallery');
    assert.equal(socialSource({ socialDraw: true, onlinePhotos: false }), 'studio');
    assert.equal(
        socialSource({ socialPhotoSource: 'gallery', socialDraw: true, onlinePhotos: false }),
        'gallery',
    );
    assert.equal(
        socialSource({ socialPhotoSource: 'studio', onlinePhotos: true, xhsGallery: true }),
        'studio',
    );
});

test('同一楼的微信、朋友圈和联动帖子使用对应画室，商品只搜免费图库，转发、重开不重复画', async (t) => {
    const { p, draws, story } = phone(t);
    p.setup({ autoDraw: true });
    await story([
        { type: 'photo', from: '角色', text: '机场廊桥' },
        { type: 'moment', from: '角色', text: '刚落地', image: 'last' },
        { type: 'moment', from: '林林', text: '路过', image: '街头的红伞' },
        { type: 'xhs', from: '角色', text: '探店', image: '咖啡馆', photoQuery: 'coffee', share: true },
        { type: 'weibo', from: '林林', text: '出门', image: '红茶', photoQuery: 'black tea' },
        { type: 'xhs', from: '角色', text: '纯文字', image: '误加的图', subject: 'text' },
        { type: 'weibo', from: '角色', text: '没有配图' },
        {
            type: 'food',
            from: '角色',
            title: '午餐',
            image: '饺子',
            photoQuery: 'dumplings',
            status: '已下单',
        },
        { type: 'shop', from: '角色', title: '杯子', image: '白瓷杯', photoQuery: 'mug' },
    ]);
    assert.deepEqual(draws, [
        ['wechat', '机场廊桥'],
        ['wechat', '街头的红伞'],
        ['social', '咖啡馆'],
        ['social', '红茶'],
    ]);
    assert.equal([...p.timeline.moments.values()][0].media, p.history(p.main)[0].media);
    p.sync(1, true);
    p.attach();
    p.setup({ socialPhotoSource: 'studio' });
    p.studio.automatic(p.timeline.stream);
    for (const e of p.timeline.appItems.values()) {
        if (e.kind === 'post') assert.equal(photoSubject(p, { ...e, media: '' }), '');
        else {
            assert.equal(photoSubject(p, e), e.photoQuery);
            await p.studio.draw(e.id);
        }
    }
    await p.studio.chain;
    assert.equal(draws.length, 4);
});

test('微信回复附带的笔记和微博即使没有转发卡片也走画室，微信照片开关单独生效', async (t) => {
    const { ctx, p, draws } = phone(t);
    p.setup({ autoDraw: false });
    ctx.generateQuietPrompt = async () =>
        JSON.stringify({
            messages: ['[图片] 刚买的花'],
            apps: [
                { type: 'xhs', title: '阳台', text: '开花了', image: '一盆兰花', photoQuery: 'orchid' },
                { type: 'weibo', text: '晚安', image: '窗外的月亮', photoQuery: 'moon' },
            ],
        });
    p.stage(p.main, '你发了什么？');
    await p.send(p.main);
    await p.studio.chain;
    assert.deepEqual(draws, [
        ['social', '一盆兰花'],
        ['social', '窗外的月亮'],
    ]);
    assert.ok(!p.history(p.main).at(-1).media);
    for (const app of ['xhs', 'weibo']) assert.ok(p.world.catalog(app)[0].media);
});

for (const app of ['xhs', 'weibo']) {
    test(app + ' 推荐里的角色和路人跟随同一来源，切换只为新图自动生图，文字帖不生图', async (t) => {
        const { ctx, p, draws } = phone(t);
        const comments = [
            { from: '路人甲', text: '真美' },
            { from: '路人乙', text: '我也去过' },
        ];
        let batch = 0;
        ctx.generateRaw = async () => {
            batch++;
            return JSON.stringify([
                { from: p.main, text: '散步' + batch, image: '海边的风', photoQuery: 'beach', comments },
                { from: '路人丙', text: '书店' + batch, image: '新书', photoQuery: 'books', comments },
                { from: '路人丁', text: '纯文字' + batch, subject: 'text', image: '忽略', comments },
            ]);
        };
        const generate = async () => {
            const ids = await p.world.generate(app);
            await p.studio.chain;
            assert.equal(ids.length, 3);
            return ids.map((id) => p.world.find(app, id));
        };
        const old = await generate();
        assert.deepEqual(draws, []);
        assert.deepEqual(
            old.map((e) => photoSubject(p, e)),
            ['beach', 'books', ''],
        );
        p.setup({ socialPhotoSource: 'studio' });
        const latest = await generate();
        assert.deepEqual(draws, [
            ['social', '海边的风'],
            ['social', '新书'],
        ]);
        assert.ok(old.every((e) => !p.world.find(app, e.id).media));
        p.setup({ socialPhotoSource: 'gallery' });
        assert.deepEqual(
            latest.map((e) => !!e.media),
            [true, true, false],
        );
        assert.ok(latest.every((e) => !photoSubject(p, e)));
    });
}

test('画室不可用时联动帖不回落到免费图库，推荐的图库查找失败也不调用画室', async (t) => {
    const { p, draws, story } = phone(t);
    const bridge = globalThis.jijiDrawgen;
    delete globalThis.jijiDrawgen;
    await story([{ type: 'weibo', from: '角色', text: '日落', image: '海滩', photoQuery: 'beach' }]);
    globalThis.jijiDrawgen = bridge;
    const post = p.world.catalog('weibo')[0];
    const lookup = t.mock.fn(async () => []);
    const gallery = new OnlineGallery(p, lookup);
    assert.equal(await gallery.match(post), undefined);
    assert.equal(lookup.mock.callCount(), 0);
    assert.equal(await gallery.match({ ...post, background: true, source: false }), undefined);
    assert.equal(lookup.mock.callCount(), 1);
    assert.equal(draws.length, 0);
});

test('论坛和豆瓣只按显式配图匹配通用图库词，正文、身份、截图和链接不出站', async (t) => {
    const { p, story, draws } = phone(t);
    p.setup({ autoDraw: true, socialPhotoSource: 'studio' });
    await story([
        { type: 'forum', from: '角色', text: '秘密地址', pic: '小迟在海边看日落' },
        { type: 'douban', text: '今天的约会', image: '胶片相机' },
        { type: 'douban', text: '下雪了', photoQuery: 'snow' },
        { type: 'forum', text: '晒图', pic: '书店自拍' },
        { type: 'douban', text: '看这里', pic: 'https://example.org/cafe' },
        { type: 'forum', text: '晒图', pic: '不能识别的画面' },
    ]);
    const records = p.timeline.screens;
    assert.deepEqual(records.map((e) => photoSubject(p, e)), ['sunset', 'camera', '', '', '', '']);
    const queries = [];
    const gallery = new OnlineGallery(p, async (q) => { queries.push(q); return []; });
    for (const e of records) await gallery.match(e);
    assert.deepEqual(queries, ['sunset', 'camera']);
    assert.equal(photoSubject({ owner: '其他人' }, records[0]), '');
    assert.equal(photoSubject({ owner: p.owner, guest: true }, records[0]), '');
    assert.deepEqual(draws, []);
});
