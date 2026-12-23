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
                '<div id="chat" style="max-height:calc(100dvh - 32px);overflow-y:auto"><div class="mes" mesid="0"><div class="mes_text"></div></div></div>',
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
        p.setup({ inlineSize, compactPhone:true, embeddedPhone:inlineSize === 1 });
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
    assert.equal(await hot.count(), 0);
    assert.equal(await cards.count(), 1);
    await group.locator('.phone-zoom').tap();
    await close(group);
    assert.equal(await cards.count(), 0);
    assert.equal(await page.locator('.mes_text .status,.mes_text .scene-resume').count(), 0);
    assert.ok(await page.evaluate(() => body.innerHTML === prose));
    assert.ok(await page.evaluate(()=>!p.db.closedScenes));
    const tick = () => page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    await page.evaluate(() => { body.innerHTML = prose; bus.CHARACTER_MESSAGE_RENDERED(0); p.attach(); });
    await tick();
    assert.equal(await cards.count(), 2);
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
    assert.equal(await cards.count(), 2);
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
    await page.evaluate(() => {
        ui.hide();
        ctx.chat[0].mes = '...';
        body.textContent = '...';
        bus.GENERATION_STARTED('normal');
        bus.MESSAGE_RECEIVED(0);
        const lines = [
            '你道了谢，关上车门。他低头看向手机屏幕。',
            '两人的对话框刚刚建立，里面躺着一笔橘色转账。五十元整。',
            '他看了两秒，笑了起来。',
            '他没点退回，随手收下了这笔“车费”。',
            '汽车转过街角，他发来了两条消息。',
        ];
        window.lines = lines;
        window.html = '<article>' + lines.map((l) => '<p>' + l.replace('橘色', '<em>橘色</em>') + '</p>').join('') +
            '</article><div class="status-bar">微信转账</div>';
        window.replies = [{ from: '角色', text: '到了吗？' }, { from: '角色', text: '注意安全。' }];
        ctx.chat[0].mes = lines.join('\n\n') + '<!--JJPHONE ' + JSON.stringify(replies) + '-->';
        body.innerHTML = html;
        bus.CHARACTER_MESSAGE_RENDERED(0);
        bus.GENERATION_ENDED();
    });
    const chat = cards.filter({ has: page.locator('.dialogue') }).first();
    const field = chat.locator('#draft');
    await field.waitFor();
    assert.equal(await chat.evaluate((el) => el.previousElementSibling.textContent), await page.evaluate(() => lines[1]));
    assert.equal(await page.evaluate(() => p.unbox().length), 2);
    assert.equal(await page.evaluate(() => p.timeline.payments.size), 1);
    assert.equal(await page.evaluate(() => document.activeElement === document.body), true);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    assert.match(await chat.locator('.dialogue').innerText(), /你已添加了沈砚[^]*50\.00[^]*请收款/);
    assert.equal(await chat.locator('.cash-receipt').count(), 0);
    assert.equal(await cards.count(), 2);
    assert.doesNotMatch(await chat.locator('.dialogue').innerText(), /到了吗|注意安全/);
    assert.equal(await cards.last().evaluate((el) => el.previousElementSibling.textContent), await page.evaluate(() => lines[4]));
    assert.match(await cards.last().locator('.dialogue').innerText(), /已收款[^]*到了吗[^]*注意安全/);
    if (process.env.SCENE_PREVIEW && size === 1) {
        await page.evaluate(() => ui.silence());
        await page.locator('article').screenshot({ path: process.env.SCENE_PREVIEW + 'chat.png' });
    }
    // Themes sometimes replace the whole rendered story after the final event.
    await page.evaluate(() => { body.innerHTML = html; });
    await field.waitFor();
    assert.equal(await page.evaluate(() => p.unbox().length), 2);
    await chat.locator('.brow.out .payment.transfer').tap();
    assert.match(await chat.locator('.cashpanel').innerText(), /转账给 沈砚[^]*50\.00[^]*等待对方领取/);
    await chat.locator('.sheet [data-act="cancel"]').tap();
    assert.equal(await page.evaluate(() => p.unbox().length), 2);
    // Expanding a historical conversation switches to the live WeChat log.
    await chat.locator('.phone-zoom').tap();
    await chat.locator('dialog:modal').waitFor();
    assert.match(await chat.locator('.dialogue').innerText(), /已收款[^]*到了吗[^]*注意安全/);
    assert.equal(await page.evaluate(() => p.unbox().length), 0);
    await chat.locator('.phone-zoom').tap();
    for (const selector of ['.brow.out .payment.transfer', '.cash-receipt']) {
        await cards.last().locator(selector).tap();
        assert.match(await cards.last().locator('.cashpanel').innerText(), /转账给 沈砚[^]*50\.00[^]*对方已收款/);
        await cards.last().locator('.sheet [data-act="cancel"]').tap();
    }
    await chat.locator('[data-act="plus"]').tap();
    await chat.locator('.tray').waitFor();
    await field.tap();
    await field.fill('我到家啦。');
    await page.evaluate(() => { ui.show('home'); ui.go('chat', p.main); });
    assert.equal(await float.locator('#draft').inputValue(), '我到家啦。');
    await float.locator('#draft').fill('我已经到了。');
    assert.equal(await field.inputValue(), '我已经到了。');
    await page.evaluate(() => ui.hide());
    await chat.locator('.send').tap();
    await chat.locator('.send.confirm').waitFor();
    assert.equal(await field.inputValue(), '');
    assert.equal(await page.evaluate(() => p.draft(p.main).queue.length === 1 && !p.pending), true);
    assert.equal(await chat.locator('.island').isEnabled(),true);
    await tick();
    assert.equal(await page.evaluate(() => p.draft(p.main).withStory), true);
    await page.evaluate(() => {
        const field = document.createElement('textarea');
        field.id = 'send_textarea';
        document.body.appendChild(field);
        field.value = '我走进了大厅。';
        bus.GENERATION_STARTED('normal');
        ctx.chat.push({ name: p.me, is_user: true, send_date: 'second', mes: field.value });
        bus.MESSAGE_SENT(1);
        const copy = structuredClone(ctx.chat);
        p.intercept(copy, 8192, 'normal');
        window.sent = copy.at(-1).mes;
        bus.GENERATION_ENDED();
    });
    assert.match(await page.evaluate(() => sent), /走进了大厅[^]*微信私聊 小迟 → 沈砚 "我已经到了。"/);
    assert.equal(await page.evaluate(() => p.draft(p.main).queue.length), 0);
    assert.equal(await page.evaluate(() => p.history(p.main).filter((e) => e.text === '我已经到了。').length), 1);
    await page.evaluate(() => {
        ctx.chat.splice(1);
        ctx.chat[0].mes = '手机响了。\n他继续走着。<!--JJPHONE {"from":"角色","text":"早安。","anchor":"手机响了"}-->';
        body.innerHTML = '<p>手机响了。</p><p>他继续走着。</p>';
        bus.MESSAGE_SWIPED(0);
    });
    await chat.getByText('早安。').waitFor();
    assert.equal(await cards.count(), 1);
    assert.equal(await chat.evaluate((el) => el.previousElementSibling.textContent), '手机响了。');
    assert.equal(await chat.locator('.cash-receipt').count(), 0);
    assert.equal(await page.evaluate(() => p.timeline.payments.size), 0);
    // Exercise the real inline controls, including a trip to the floating
    // phone after accepting an invitation. The other screen stays passive.
    await page.evaluate(() => {
        const rows = [
            ['新的好友申请到了。', {type:'friendRequest', from:'林夕', text:'我们在书展见过。'}],
            ['沈砚更新了朋友圈。', {type:'moment',from:'沈砚',text:'小桥边开花了。',image:'桥边的玉兰',
                comments:[{from:'小雨',text:'这棵树真高。'}]}],
            ['沈砚打开了小齐的对话。', {type:'screen', device:'char',app:'微信',title:'小齐',from:'小齐',text:'取景地定了吗？'},
                {type:'screen',device:'char',app:'微信',title:'小齐',from:'沈砚',text:'就选桥边。'}],
            ['他翻到一条仅好友可见的动态。', {type:'moment',device:'char',from:'小齐',text:'今天又是好天气。',image:'一杯咖啡'}],
            ['沈砚戴上耳机听歌。',{type:'music',device:'char',title:'岸边晚风',artist:'夏末乐队'}],
        ];
        ctx.chat[0].mes = rows.map(([line,...events])=>line + '\n' +
            events.map((e,i)=>'<!--JJPHONE '+JSON.stringify(i ? e : {...e,anchor:line})+'-->').join('\n')).join('\n\n');
        body.innerHTML = rows.map(([line])=>'<p>'+line+'</p>').join('');
        bus.MESSAGE_SWIPED(0);
        ui.silence();
    });
    await tick();
    assert.equal(await cards.count(), 5);
    const request = cards.first(), moment=cards.nth(1);
    await request.scrollIntoViewIfNeeded();
    await tick();
    const original = await request.elementHandle();
    const position = await request.boundingBox();
    await request.locator('[data-act="verifyFriend"]').tap();
    assert.match(await request.locator('.friend-check').innerText(), /我们在书展见过/);
    // Use a real touch at the onscreen position. Locator auto-scroll can
    // move the entire transcript while the sheet's entrance is animating.
    await request.locator('.card-sheet').evaluate(el => Promise.all(el.getAnimations().map(a => a.finished)));
    const accept = await request.locator('[data-act="acceptFriend"]').boundingBox();
    await page.touchscreen.tap(accept.x + accept.width / 2, accept.y + accept.height / 2);
    await request.locator('#draft').waitFor();
    await tick();
    assert.match(await request.locator('.dialogue').innerText(), /你已添加了林夕/);
    assert.equal(await original.evaluate(node => node.isConnected),true);
    assert.equal((await request.boundingBox()).y, position.y);
    assert.ok(await float.locator('.device').isHidden());
    await request.locator('#draft').fill('你好，书展上见过。');
    assert.equal(await request.locator('.island').isEnabled(),true);
    await request.locator('.phone-zoom').tap();
    await request.locator('.phone-zoom').tap();
    assert.ok(await request.locator('.device').isVisible());
    await page.evaluate(()=>{ body.innerHTML = body.innerHTML; });
    await tick();
    await request.locator('#draft').waitFor();
    assert.equal(await request.locator('#draft').inputValue(),'你好，书展上见过。');
    assert.ok(await float.locator('.device').isHidden());
    assert.equal(await request.locator('.scene-resume').count(),0);
    await request.locator('[data-act="back"]').tap();
    await request.locator('.thread[data-arg="林夕"]').tap();
    assert.equal(await request.locator('#draft').inputValue(),'你好，书展上见过。');
    await moment.scrollIntoViewIfNeeded();
    await moment.locator('[data-act="like"]').tap();
    await moment.locator('[data-act="comment"]').tap();
    await moment.locator('#entry').fill('一起去看吧。');
    await moment.locator('[data-act="submit"]').tap();
    assert.match(await moment.locator('.comments').innerText(), /小迟[^]*一起去看吧/);
    assert.equal(await moment.locator('.moment-photo').count(), 1);
    await page.evaluate(()=>{ui.show('home');ui.go('moments');});
    assert.match(await float.locator('article').innerText(),/取消[^]*一起去看吧/);
    assert.doesNotMatch(await float.locator('article').innerText(), /今天又是好天气/);
    await float.locator('[data-act="replyMoment"]').first().tap();
    await float.locator('#entry').fill('树下见。');
    await float.locator('[data-act="submit"]').tap();
    await float.locator('[data-act="characterScreen"]').tap();
    assert.match(await float.locator('article').innerText(), /今天又是好天气/);
    assert.equal(await float.locator('article button').count(),0);
    const momentPhoto = await float.locator('.moment-photo img').getAttribute('src');
    await page.evaluate(()=>ui.hide());
    await cards.nth(2).scrollIntoViewIfNeeded();
    assert.match(await cards.nth(2).locator('.brow.out').innerText(), /就选桥边/);
    assert.equal(await cards.nth(2).locator('.bubble').count(), 2);
    await cards.nth(3).scrollIntoViewIfNeeded();
    await cards.nth(3).locator('article').waitFor();
    assert.equal(await cards.nth(3).locator('article button').count(),0);
    assert.equal(await cards.nth(3).locator('.moment-photo img').getAttribute('src'), momentPhoto);
    await moment.scrollIntoViewIfNeeded();
    await moment.locator(".comments").getByText(/树下见/).waitFor();
    await moment.locator('[data-act="publish"]').tap();
    await moment.locator('#entry').fill('我也来发朋友圈，桥边见。');
    await moment.locator('[data-act="submit"]').tap();
    await moment.getByText('我也来发朋友圈，桥边见。').waitFor();
    assert.equal(await moment.locator('article').count(), 2);
    assert.ok(await float.locator('.device').isHidden());
    await page.evaluate(()=>{ui.show('moments');});
    await float.getByText('我也来发朋友圈，桥边见。').waitFor();
    assert.equal(await float.locator('article').count(), 2);
    await page.evaluate(()=>ui.hide());
    await cards.nth(4).scrollIntoViewIfNeeded();
    const disc = await cards.nth(4).locator('.m-record').boundingBox();
    assert.ok(disc.width > 120 && Math.abs(disc.width - disc.height) < 1);
    assert.match(await cards.nth(4).locator('.m-info').innerText(), /岸边晚风[^]*夏末乐队/);
    for (let n=2;n<5;n++) {
        await cards.nth(n).scrollIntoViewIfNeeded();
        await cards.nth(n).locator('.page > :first-child').waitFor({state:'attached'});
        assert.equal(await cards.nth(n).locator('.page textarea,.page button,.page input').count(),0);
        assert.ok(await cards.nth(n).locator('.page').evaluate(node=>node.scrollWidth<=node.clientWidth+1));
    }
    assert.equal(await page.evaluate(()=>p.history('小齐').length),0);
    if (process.env.SCENE_PREVIEW && size === 1) {
        await page.screenshot({path:process.env.SCENE_PREVIEW+'wechat.png',fullPage:true});
    }
    await page.evaluate(() => {
        const anchor = '他的手机轻轻震动了一下';
        body.innerHTML = '<p>' + anchor + '，发出一声短促的提示音。</p><p>他看见了屏幕上的到账提醒。</p>';
        ctx.chat[0].mes = body.innerHTML + '<!--JJPHONE ' + JSON.stringify({type:'app', app:'微信支付',
            device:'char', from:'收款助手', title:'收款到账通知', text:'微信收款 ¥80.00', time:'17:07', anchor}) + '-->';
        bus.MESSAGE_SWIPED(0);
        ui.silence();
    });
    await cards.first().locator('.pay-total').waitFor();
    assert.equal(await cards.first().locator('.device-caption,.scene-resume').count(),0);
    assert.doesNotMatch(await cards.first().locator('.page').innerText(),/沈砚的手机/);
    const pay = cards.first().locator('.pay-notice');
    assert.match(await pay.innerText(), /微信支付[^]*收款到账通知[^]*80\.00[^]*收款助手/);
    assert.ok(await pay.evaluate(n => n.scrollWidth <= n.clientWidth + 1));
    assert.equal(await cards.first().locator('.page button,.page input').count(), 0);
    if (process.env.SCENE_PREVIEW)
        await cards.first().screenshot({path:process.env.SCENE_PREVIEW+'pay'+size+'.png'});
    await page.evaluate(()=>ui.show('home'));
    await float.locator('.unlock').tap();
    await float.locator('[data-act="characterPhone"]').tap();
    await float.locator('[data-act="characterScreen"]').tap();
    assert.equal(await float.locator('.pay-notice').innerHTML(),await pay.innerHTML());
    assert.equal(await float.locator('.device-caption').count(),0);
    await float.locator('[data-act="back"]').tap();
    await float.locator('[data-act="characterScreen"]').waitFor();
    assert.equal(await page.evaluate(()=>p.timeline.payments.size),0);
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
