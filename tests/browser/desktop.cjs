// Run with Playwright and Chromium installed: node tests/browser/desktop.cjs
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
                '<style>body{margin:0;background:#fffdf9;font:16px/1.7 sans-serif}.mes{margin:0 6px}.mes_text{padding:0 6px 0 20px}.mes_text p{margin:6px 0}.mes_text span{padding-left:4px}</style>' +
                '<div id="chat" style="max-height:calc(100dvh - 32px);overflow-y:auto"><div class="mes" mesid="0"><div class="mes_text"></div></div></div>',
        });
        if (!/^\/(music-server\/|icons\/|social\/)?[\w-]+\.(js|css|jpg)$/.test(url.pathname)) return route.abort();
        return route.fulfill({ path: path.join(__dirname, '../..', url.pathname) });
    });
    await page.goto('http://local.test');
    await page.evaluate(async (inlineSize) => {
        const { connect } = await import('/index.js');
        const bus = {};
        const tag = data => '<!--JJPHONE ' + JSON.stringify(data) + '-->';
        const messages = [
            {type:'transfer',from:'{{user}}',to:'{{char}}',amount:80,receipt:'accept',time:'17:07',note:'晚餐'},
            {type:'app',app:'微信支付',device:'char',from:'收款助手',title:'收款到账通知',text:'微信收款 ¥80.00',time:'17:07'},
            {type:'msg',from:'{{char}}',text:'微信原文',time:'16:33'},
        ];
        const ctx = {
            name1:'小迟',name2:'黎栖庭',chatId:'A',chatMetadata:{},
            extensionSettings:{ jijiIPhone:{inlineSize,embeddedPhone:true,auto:false} },
            eventTypes:new Proxy({},{get:(_, k) => k}),eventSource:{on:(k,fn)=>{bus[k]=fn}},
            chat: messages.map((event, i) => ({name:'黎栖庭',send_date:'d'+i,
                mes:'<p>走到门口时，他低头看了眼屏幕。</p>'+tag(event)+'<p>他停下脚步。</p>'})),
        };
        document.querySelector('#chat').innerHTML = ctx.chat.map((row,i) =>
            '<div class="mes" mesid="'+i+'"><div class="mes_text">'+row.mes+'</div></div>').join('');
        const {ui,p} = connect(()=>ctx,await(await fetch('/phone.css')).text());
        Object.assign(window,{ctx,p,ui,bus});
    }, size);
    const tick = () => page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r()))));
    const root = page.locator('[mesid="2"] [data-jiji-scene]');
    const main = page.locator('#jiji-iphone-host');
    const act = (where,name) => where.locator('[data-act="'+name+'"]').first().tap();
    const center = async (where) => {
        await tick();
        const box = await where.locator('.device').boundingBox();
        const delta = box.x + box.width / 2 - page.viewportSize().width / 2;
        assert.ok(Math.abs(delta) < 0.75,'phone off center by '+delta+'px');
    };
    async function desktop(where) {
        await where.locator('.desk').waitFor();
        await tick();
        assert.deepEqual(await where.locator('.w-icons button').evaluateAll(nodes=>nodes.map(n=>n.getAttribute('aria-label'))),
            ['小红书','微博','美团外卖','淘宝','网易云音乐','论坛','豆瓣小组','邮箱','黎栖庭']);
        const hidden = await where.locator('.w-icons').evaluate(grid=>{
            const rect = grid.getBoundingClientRect();
            return [...grid.children].filter(el=>{
                const b = el.getBoundingClientRect();
                return b.top < rect.top-1 || b.bottom > rect.bottom+1 || b.left < rect.left-1 || b.right > rect.right+1;
            }).map(el=>el.innerText);
        });
        if (process.env.DESK_PREVIEW)
            await where.locator('.device').screenshot({path:process.env.DESK_PREVIEW + (where===root?'inline':'main')+size+'.png'});
        assert.deepEqual(hidden,[]);
        assert.equal(await where.locator('.device.desktop').count(),1);
        assert.notEqual(await where.locator('.screen').evaluate(el=>getComputedStyle(el).backgroundImage),'none');
        assert.equal(await where.locator('.desk [data-arg="微信支付"]').count(),0);
    }
    await root.scrollIntoViewIfNeeded();
    await root.locator('#draft').waitFor();
    await center(root);
    const screen = page.locator('[mesid="1"] [data-jiji-scene]');
    await center(screen);
    assert.equal(await screen.locator('button.indicator').count(),0);
    await page.locator('[mesid="2"] .mes_text').evaluate(el=>el.style.padding='0 20px 0 6px');
    await center(root);
    await page.locator('[mesid="2"] .mes_text').evaluate(el=>el.style.padding='0 26px 0 4px');
    await center(root);
    await page.locator('[mesid="2"] .mes_text').evaluate(el=>el.style.padding='0 6px 0 20px');
    await center(root);
    assert.match(await root.locator('.dialogue').innerText(),/微信原文/);
    await root.locator('#draft').fill('未发送的草稿');
    await act(root,'back');
    assert.equal(await root.locator('header strong').innerText(),'微信');
    await act(root,'back');
    await root.locator('.desk').waitFor();
    await act(root,'list');
    await act(root,'chat');
    assert.equal(await root.locator('#draft').inputValue(),'未发送的草稿');
    await root.locator('.indicator').tap();
    await desktop(root);
    assert.ok(await main.locator('.device').isHidden());
    await act(root,'characterPhone');
    assert.equal(await root.locator('header strong').innerText(),'黎栖庭');
    await act(root,'characterScreen');
    assert.match(await root.locator('.pay-notice').innerText(),/收款到账通知[^]*80.00/);
    await act(root,'back');
    await act(root,'back');
    await act(root,'list');
    assert.equal(await root.locator('main .thread').last().getAttribute('data-act'),'wechatPay');
    await act(root,'wechatPay');
    assert.equal(await root.locator('.pay-notice').count(),1);
    assert.match(await root.locator('.pay-notice').innerText(),/转账成功[^]*80.00[^]*黎栖庭/);
    if (process.env.DESK_PREVIEW)
        await root.locator('.device').screenshot({path:process.env.DESK_PREVIEW+'bill'+size+'.png'});
    await act(root,'payment');
    assert.match(await root.locator('.cashpanel').innerText(),/转账给 黎栖庭[^]*80.00[^]*对方已收款/);
    await root.locator('.sheet [data-act="cancel"]').tap();
    await act(root,'back');
    await act(root,'chat');
    assert.equal(await root.locator('#draft').inputValue(),'未发送的草稿');
    await act(root,'back');
    await act(root,'back');
    await root.locator('.desk').waitFor();
    await act(root,'settings');
    await act(root,'back');
    await root.locator('.desk').waitFor();
    await act(root,'music');
    await root.locator('[data-act="m-library"]').waitFor();
    await root.locator('.indicator').tap();
    await root.locator('.desk').waitFor();
    await root.locator('.island').tap();
    assert.equal(await root.count(),0);
    await main.locator('.launcher').tap();
    await center(main);
    await main.locator('.unlock').tap();
    await desktop(main);
    await act(main,'list');
    await act(main,'wechatPay');
    assert.equal(await main.locator('.pay-notice').count(),1);
    await act(main,'payment');
    await act(main,'locate');
    await main.locator('#draft').waitFor();
    assert.equal(await main.locator('#draft').inputValue(),'未发送的草稿');
    await main.locator('.indicator').tap();
    await main.locator('.desk').waitFor();
    await main.locator('.island').tap();
    assert.equal(await page.locator('[data-jjphone-slot],[data-phone-active]').count(),0);
    assert.equal(await page.evaluate(()=>p.timeline.payments.size),1);
    // A regular story without any device events still has the same icon.
    await page.evaluate((size) => {
        const mes = '<p>门外响起了脚步声。</p>';
        Object.assign(ctx,{chatId:'B',chatMetadata:{},chat:[{name:ctx.name2,send_date:'new',mes}]});
        document.querySelector('#chat').innerHTML = '<div class="mes" mesid="0"><div class="mes_text">'+mes+'</div></div>';
        p.setup({embeddedPhone:size !== 0});
        p.attach();
    },size);
    await tick();
    assert.equal(await page.locator('[data-jiji-scene]').count(),0);
    await main.locator('.launcher').tap();
    await main.locator('.unlock').tap();
    await desktop(main);
    await act(main,'characterPhone');
    assert.equal(await main.locator('header strong').innerText(),'黎栖庭');
    assert.equal(await main.locator('main').innerText(),'暂无手机记录');
    await act(main,'back');
    await main.locator('.island').tap();
    // A private chat in the story is not a spectator record either.
    await page.evaluate(() => {
        const mes = '<p>手机响了一下。</p><!--JJPHONE {"type":"msg","from":"{{char}}","text":"晚安"}-->';
        ctx.chat.push({name:ctx.name2,send_date:'chat',mes});
        document.querySelector('#chat').insertAdjacentHTML('beforeend',
            '<div class="mes" mesid="1"><div class="mes_text">'+mes+'</div></div>');
        p.sync(1,true);
    });
    const ordinary = page.locator('[mesid="1"] [data-jiji-scene]');
    await ordinary.locator('#draft').waitFor();
    await ordinary.locator('.indicator').tap();
    await desktop(ordinary);
    await act(ordinary,'characterPhone');
    assert.equal(await ordinary.locator('main').innerText(),'暂无手机记录');
    assert.equal(await page.evaluate(()=>p.history(p.main).length),1);
    // The user's WeChat list must not repeat the character's chat snapshots.
    await page.evaluate(() => {
        const screens = [
            {type:'app',app:'微信群',device:'char',title:'老地方',from:'阿成',text:'七点见'},
            {type:'screen',app:'微信',device:'char',title:'周明谦',from:'周明谦',text:'车已经到了'},
        ];
        for (const item of screens) {
            const i = ctx.chat.length;
            const mes = '<p>他看了一眼手机。</p><!--JJPHONE '+JSON.stringify(item)+'-->';
            ctx.chat.push({name:ctx.name2,send_date:'screen'+i,mes});
            document.querySelector('#chat').insertAdjacentHTML('beforeend',
                '<div class="mes" mesid="'+i+'"><div class="mes_text">'+mes+'</div></div>');
            p.sync(i,true);
        }
    });
    await tick();
    const checkLists = async (where, reloaded = false) => {
        const records = where.locator('[data-act="characterScreen"]');
        await records.first().waitFor();
        assert.equal(await records.count(),2);
        assert.match(await where.locator('main').innerText(),/周明谦[^]*老地方/);
        await records.filter({hasText:'周明谦'}).tap();
        assert.match(await where.locator('main').innerText(),reloaded ? /车已经到了[^]*我下楼了/ : /车已经到了/);
        assert.equal(await where.locator('#draft, .composer').count(),0);
        await act(where,'back');
        await records.filter({hasText:'老地方'}).tap();
        assert.match(await where.locator('main').innerText(),reloaded ? /七点见[^]*好，门口等/ : /七点见/);
        assert.equal(await where.locator('#draft, .composer').count(),0);
        await where.locator('.indicator').tap();
        await act(where,'list');
        const list = await where.locator('main').innerText();
        assert.doesNotMatch(list,/老地方|周明谦/);
        assert.match(list,/黎栖庭[^]*晚安[^]*微信支付/);
        assert.equal(await records.count(),0);
        await act(where,'people');
        await act(where,'inbox');
        assert.doesNotMatch(await where.locator('main').innerText(),/老地方|周明谦/);
    };
    await checkLists(ordinary);
    await ordinary.locator('.island').tap();
    await main.locator('.launcher').tap();
    await main.locator('.unlock').tap();
    await act(main,'characterPhone');
    await checkLists(main);
    await main.locator('.island').tap();
    // Load a fresh copy of a saved chat. The two original assistant
    // replies have been hidden from generation, then the story continued.
    await page.evaluate(size => {
        ctx.chat = JSON.parse(JSON.stringify(ctx.chat));
        for (const m of ctx.chat.slice(1)) m.is_system = true;
        ctx.chat.push({name:ctx.name2,send_date:'next',mes:'<p>他关掉了屏幕。</p>'});
        document.querySelector('#chat').innerHTML = ctx.chat.map((row,i) =>
            '<div class="mes" mesid="'+i+'"><div class="mes_text">'+row.mes+'</div></div>').join('');
        const old = ctx.chat.slice(2,4);
        if (size) ctx.chat.splice(2,2,...old.map(m=>({...m,mes:'...'})));
        bus.CHAT_CHANGED();
        if (size) ctx.chat.splice(2,2,...old);
        if (size === 1) bus.MORE_MESSAGES_LOADED();
    },size);
    await tick();
    await main.locator('.launcher').tap();
    await main.locator('.unlock').tap();
    await act(main,'characterPhone');
    const rows = main.locator('[data-act="characterScreen"]');
    assert.equal(await rows.count(),2);
    if (process.env.DESK_PREVIEW)
        await main.locator('.device').screenshot({path:process.env.DESK_PREVIEW+'device'+size+'.png'});
    assert.equal(await page.locator('[mesid="1"] [data-jiji-scene], [mesid="2"] [data-jiji-scene], [mesid="3"] [data-jiji-scene]').count(),0);
    await rows.filter({hasText:'周明谦'}).tap();
    assert.match(await main.locator('main').innerText(),/车已经到了/);
    await page.evaluate(() => {
        for (const e of [
            {type:'group',device:'char',title:'老地方',from:'{{char}}',text:'好，门口等'},
            {type:'screen',app:'微信',device:'char',title:'周明谦',from:'{{char}}',text:'我下楼了'},
        ]) {
            ctx.chat.push({name:ctx.name2,send_date:'new'+ctx.chat.length,mes:'他回了消息。\n<!--JJPHONE '+JSON.stringify(e)+'-->'});
        }
        p.sync();
    });
    await tick();
    assert.match(await main.locator('main').innerText(),/车已经到了[^]*我下楼了/);
    await act(main,'back');
    await checkLists(main,true);
    await main.locator('.indicator').tap();
    await act(main,'list');
    await act(main,'chat');
    assert.match(await main.locator('.dialogue').innerText(),/晚安/);
    await main.locator('#draft').fill('明早见');
    await page.evaluate(() => {
        ctx.chat[1].is_system = false;
        p.sync();
    });
    await tick();
    assert.equal((await main.locator('.dialogue').innerText()).match(/晚安/g)?.length,1);
    assert.equal(await main.locator('#draft').inputValue(),'明早见');
    assert.deepEqual(errors,[]);
    await page.close();
    console.log('Home, alignment and WeChat Pay OK, size', size);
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
