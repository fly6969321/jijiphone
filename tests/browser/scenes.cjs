// Run with Playwright and Chromium installed: node tests/browser/scenes.cjs
const assert = require('node:assert/strict');
const path = require('node:path');
const { chromium } = require('playwright');

async function exercise(browser, size) {
    const page = await browser.newPage({
        viewport: { width: size ? 390 : 320, height: 800 },
        deviceScaleFactor: 1.5, hasTouch: true, isMobile: true,
    });
    page.setDefaultTimeout(4500);
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.route('**/*', (route) => {
        const url = new URL(route.request().url());
        if (url.origin !== 'http://local.test') return route.abort();
        if (url.pathname === '/') return route.fulfill({
            contentType: 'text/html',
            body: '<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1">' +
                '<style>body{background:#efece7;padding:0 22px;font:16px/1.7 sans-serif}</style>' +
                '<div id="chat"><div class="mes" mesid="0"><div class="mes_text"></div></div></div>',
        });
        if (!/^\/(music-server\/|icons\/|social\/)?[\w-]+\.(js|css|jpg)$/.test(url.pathname)) return route.abort();
        return route.fulfill({ path: path.join(__dirname, '../..', url.pathname) });
    });
    await page.goto('http://local.test');
    await page.evaluate(async (inlineSize) => {
        const { connect } = await import('/index.js');
        const events = [
            { type: 'hot', titles: ['今晚能看到流星雨', '老街花市开市', '春晚节目单', '南站加开夜班车', '海边日落'], anchor: '点开微博热搜榜', time: '18:30' },
            { type: 'group', title: '夜跑搭子', from: '小舟', text: '今天还跑吗？', member: false, time: '18:31' },
            { type: 'group', title: '夜跑搭子', from: '角色', text: '等我五分钟。', time: '18:31' },
        ];
        const prose = '<details><summary>群聊与热搜</summary>群聊</details>' +
            '<p>她没打算去看热搜。</p><p>他点开<em>微博热搜榜</em>。</p>' +
            '<p>路灯亮了。<br>接着，他翻了翻群聊。<br>他把手机揣回兜里。</p><div class="status-bar">热搜榜</div>';
        const body = document.querySelector('.mes_text');
        body.innerHTML = prose;
        const bus = {};
        const ctx = {
            name1: '小迟', name2: '沈砚', chatId: 'A', extensionSettings: {}, chatMetadata: {},
            eventTypes: new Proxy({}, { get: (_, k) => k }), eventSource: { on: (k, fn) => { bus[k] = fn; } },
            chat: [{ name: '沈砚', send_date: 'today', mes: prose + '<!--JJPHONE ' + JSON.stringify(events) + '-->' }],
        };
        const { ui, p } = connect(() => ctx, await (await fetch('/phone.css')).text());
        Object.assign(window, { ctx, ui, p, bus, prose, body, saved: ctx.chat[0].mes, before: body.textContent });
        p.setup({ inlineSize });
    }, size);
    const cards = page.locator('[data-jiji-scene]');
    const hot = cards.filter({ has: page.locator('.w-ranking') });
    const group = cards.filter({ has: page.locator('.group-messages') });
    await group.waitFor();
    assert.equal(await cards.count(), 2);
    assert.equal(await page.locator('details [data-jiji-scene],.status-bar [data-jiji-scene]').count(), 0);
    assert.equal(await hot.evaluate((el) => el.previousElementSibling.textContent), '他点开微博热搜榜。');
    assert.equal(await group.evaluate((el) => el.nextSibling.textContent), '他把手机揣回兜里。');
    assert.equal(await hot.locator('.w-ranking button').count(), 5);
    assert.match(await group.locator('.page').innerText(), /夜跑搭子[^]*小舟[^]*今天还跑吗[^]*沈砚[^]*等我五分钟/);
    assert.equal(await group.locator('textarea, [data-act="back"]').count(), 0);
    assert.ok(await page.evaluate(() => before === body.textContent && saved === ctx.chat[0].mes && !p.unbox().length));
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    if (process.env.SCENE_PREVIEW) await page.screenshot({ path: process.env.SCENE_PREVIEW + size + '.png', fullPage: true });
    const first = await hot.locator('.device').boundingBox();
    assert.equal(Math.round(first.height), [380, 430, 480][size]);
    await hot.locator('.phone-zoom').tap();
    await hot.locator('dialog:modal').waitFor();
    assert.ok((await hot.locator('.device').boundingBox()).height > first.height);
    await hot.locator('.phone-zoom').tap();
    assert.equal(await hot.locator('dialog:modal').count(), 0);
    const close = (root) => root.locator('.island').tap({ position: { x: 60, y: 12 } });
    await close(hot);
    assert.equal(await cards.count(), 1);
    await group.locator('.phone-zoom').tap();
    await close(group);
    assert.equal(await cards.count(), 0);
    const tick = () => page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    await page.evaluate(() => { body.innerHTML = prose; bus.CHARACTER_MESSAGE_RENDERED(0); p.attach(); });
    await tick();
    assert.equal(await cards.count(), 0);
    assert.ok(await page.evaluate(() => body.textContent === before && !p.db.read.length && !p.unbox().length));
    assert.equal(await page.evaluate(() => p.world.chart().titles[0]), '今晚能看到流星雨');
    await page.evaluate(() => { ui.show('home'); ui.go('groupThread', '夜跑搭子'); });
    assert.match(await page.locator('#jiji-iphone-host .group-messages').innerText(), /今天还跑吗/);
    assert.equal(await page.locator('#groupDraft').count(), 0);
    await page.evaluate(() => {
        ui.hide();
        body.textContent = '他看了看群聊。\n门外传来脚步声。';
        ctx.chat[0].mes = body.textContent + '<!--JJPHONE {"type":"group","title":"夜跑搭子","from":"小舟","text":"明天见。","member":true}-->';
        bus.MESSAGE_SWIPED(0);
    });
    await tick();
    assert.equal(await cards.count(), 1);
    assert.equal(await group.evaluate((el) => el.nextSibling.textContent), '门外传来脚步声。');
    assert.equal(await page.evaluate(() => p.unbox().length), 1);
    await page.evaluate(() => { body.innerHTML = body.innerHTML.replace(/<span data-jiji-scene.*?<\/span>/g, ''); bus.MORE_MESSAGES_LOADED(); });
    await tick();
    assert.equal(await cards.count(), 1);
    await page.evaluate(() => { ctx.chat[0].mes = saved; body.innerHTML = prose; bus.MESSAGE_SWIPED(0); });
    await tick();
    assert.equal(await cards.count(), 0);
    await page.evaluate(() => {
        const scenes = [
            ['她点开小红书，划到了一篇新笔记。', {
                type: 'xhs', from: '西街的阿岚', title: '雨天的第一杯拿铁', text: '窗外雨还没停，刚好再坐一会儿。', image: '一杯咖啡',
                likes: 86, saves: 12, time: '16:08', comments: [
                    { from: '叶子', text: '这家店在哪里呀？', likes: 6 },
                    { from: '作者', text: '老街路口，蓝色雨棚下面。', likes: 2, replyTo: '叶子' },
                ],
            }],
            ['她又点开微博。', { type: 'weibo', from: '小梁', text: '今晚有阵雨', likes: 5 }],
            ['美团外卖的订单已更新。', { type: 'food', from: '小梁', title: '糯米糕', store: '江南小店', price: 26, status: '配送中', rider: '小谢' }],
            ['淘宝页面上出现了那只杯子。', { type: 'shop', store: '花间集', title: '花瓣杯', price: 41 }],
            ['邮箱里多了一封邮件。', { type: 'mail', title: '报名成功', from: '主办方', text: '周六见。' }],
            ['她点开短信。', { type: 'sms', from: '小鲸', text: '到楼下了。' }],
            ['他在豆瓣小组看到新帖子。', { type: 'douban', title: '求助', from: '阿枝', text: '怎么去火车站' }],
            ['她点进校园论坛。', { type: 'forum', title: '求助', from: '海潮', text: '晚会几点开始？' }],
        ];
        body.innerHTML = scenes.map(([line]) => '<p>' + line + '</p>').join('');
        ctx.chat[0].mes = body.innerHTML + '<!--JJPHONE ' + JSON.stringify(scenes.map(([anchor, e]) => ({ ...e, anchor }))) + '-->';
        bus.MESSAGE_EDITED(0);
    });
    await tick();
    assert.equal(await cards.count(), 8);
    const xhs = cards.first();
    assert.equal(await xhs.locator('.reader-comment').count(), 2);
    assert.equal(await xhs.locator('.reader .av').count(), 3);
    const img = xhs.locator('.reader-picture img');
    await img.waitFor();
    const src = await img.getAttribute('src');
    if (process.env.SCENE_PREVIEW && size === 1)
        await page.screenshot({ path: process.env.SCENE_PREVIEW + 'post.png' });
    await img.tap();
    await page.locator('dialog.reader-photo img').tap();
    await close(xhs);
    await page.evaluate(() => { ui.show('home'); ui.go('xhs'); });
    const float = page.locator('#jiji-iphone-host');
    assert.equal(await float.locator('.reader-picture img').getAttribute('src'), src);
    assert.match(await float.locator('main').innerText(), /赞 86[^]*回复 @叶子/);
    for (const app of ['weibo', 'shop', 'food']) {
        await page.evaluate((app) => ui.go(app), app);
        assert.equal(await float.locator('.reader').count(), 1);
        assert.equal(await float.locator('.page [data-act^="w-"], .page textarea, .page input').count(), 0);
    }
    await page.evaluate(() => ui.go('music'));
    assert.equal(await float.locator('[data-act="m-library"]').count(), 1);
    assert.deepEqual(errors, []);
    await page.close();
    console.log('Story screens OK, size', size);
}

(async () => {
    const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
    try {
        for (const size of [0, 1, 2]) await exercise(browser, size);
    } finally {
        await browser.close();
    }
})().catch((e) => {
    console.error(e);
    process.exitCode = 1;
});
