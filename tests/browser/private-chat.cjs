// Run with Playwright and Chromium installed: node tests/browser/private-chat.cjs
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
        if (url.origin === "https://stickers.invalid" || url.pathname.startsWith("/user/files/jjphone-"))
            return route.fulfill({path: path.join(__dirname, "../../social/dog.jpg")});
        if (url.origin !== 'http://local.test') return route.abort();
        if (url.pathname === '/api/files/upload') {
            const { name, data } = route.request().postDataJSON();
            assert.ok(name.startsWith('jjphone-') && data.length > 0);
            return route.fulfill({json:{path:'/user/files/'+name}});
        }
        if (url.pathname === '/') return route.fulfill({
            contentType: 'text/html',
            body: '<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1">' +
                '<style>body{background:#efece7;padding:0 22px;font:16px/1.7 sans-serif}</style>' +
                '<div id="chat" style="max-height:calc(100dvh - 32px);overflow-y:auto"><div class="mes" mesid="0"><div class="mes_text"></div></div></div>',
        });
        if (!/^\/(music-server\/|icons\/|social\/)?[\w-]+\.(js|css|jpg|svg)$/.test(url.pathname)) return route.abort();
        return route.fulfill({ path: path.join(__dirname, '../..', url.pathname) });
    });
    await page.goto('http://local.test');
    await page.evaluate(async (inlineSize) => {
        const { connect } = await import('/index.js');
        const { customSticker } = await import('/sticker-library.js');
        const events = [
            { type: 'msg', text: '要不要一起去海边？' },
            { type: 'sticker', intent: '委屈、撒娇、求抱抱', fallback: '就一小会嘛' },
            { type: 'voice', text: '带上伞哦' },
            { type: 'photo', text: '岸边散步的白狗' },
            { type: 'red', amount: 8.8, note: '好运来' },
            { type: 'transfer', amount: 10.5, note: '买水' },
            { type: 'location', text: '南门' },
            { type: 'contact', text: '小周' },
        ];
        const line = '他连续发来了几条微信。';
        document.querySelector('.mes_text').innerHTML = '<p>' + line + '</p>';
        const bus = {}, requests = [];
        const ctx = {
            name1:'小迟', name2:'沈砚', chatId:'A', extensionSettings:{jijiIPhone:{
                stickers:[customSticker('小狗蹭蹭','撒娇求抱抱','https://stickers.invalid/dog.gif')]}}, chatMetadata:{},
            getRequestHeaders:()=>({'Content-Type':'application/json'}),
            eventTypes:new Proxy({}, { get:(_,k) => k }), eventSource:{ on:(k,fn) => { bus[k] = fn; } },
            chat:[{ name:'沈砚', send_date:'a', mes: line+'\n'+events.map(e=>
                '<!--JJPHONE '+JSON.stringify({...e,from:'沈砚'})+'-->').join('\n') },
                { name:'沈砚',send_date:'b',mes:'雨已经停了。' }],
            generateQuietPrompt:async ({ quietPrompt }) => {
                requests.push(quietPrompt);
                return JSON.stringify({messages:[{type:'sticker',intent:'求抱抱、撒娇',fallback:'抱我一下嘛'},'私聊回复' + requests.length]});
            },
        };
        const { ui,p } = connect(()=>ctx, await (await fetch('/phone.css')).text());
        p.setup({inlineSize, compactPhone:true, embeddedPhone:inlineSize === 1, auto:false});
        p.sync();
        Object.assign(window, { ui,p,ctx,bus,requests });
        Object.defineProperty(window,'speechSynthesis',{ value:{
            getVoices:()=>[], cancel:()=>{}, speak:t=>{ window.heard=t.text; t.onstart(); },
        }});
        window.SpeechSynthesisUtterance = class { constructor(text){ this.text=text; } };
        Object.defineProperty(navigator,'clipboard',{value:{writeText:async text=>{window.copied=text;}}});
        window.draws=0;
        window.jijiDrawgen={listSites:()=>[],draw:async()=>({image:'/user/files/jjphone-draw'+ ++window.draws +'.jpg'})};
    }, size);
    const chat = page.locator('[data-jiji-scene]').first(), float = page.locator('#jiji-iphone-host');
    const button = (act,arg,root=chat) => root.locator('[data-act="'+act+'"]'+(arg?'[data-arg="'+arg+'"]':''));
    const tap = (act,arg,root) => button(act,arg,root).tap();
    const cancel = () => chat.locator('.sheet [data-act="cancel"]').tap();
    const menu = async (el) => {
        await tick();
        await el.scrollIntoViewIfNeeded();
        await el.dispatchEvent('contextmenu');
        await chat.locator('.optgrid').first().waitFor();
    };
    const show = () => page.evaluate(()=>{ui.show('home');ui.go('chat',p.main);});
    const hide = () => page.evaluate(()=>ui.hide());
    const tick = () => page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
    const msg = chat.locator('[data-msg]').first();
    const sticker = chat.locator('.sticker').first();
    await chat.locator('#draft').waitFor();
    try {
        await tap('details');
        await button('profileMoments').first().tap();
        assert.match(await chat.locator('header').innerText(), /沈砚的朋友圈/);
        await tap('back');
        await tap('bg');
        await chat.locator('[data-route="album"]').waitFor();
        await tap('back');
        await tap('settings');
        await tap('phoneLayout');
        await chat.locator('.layout-sheet').waitFor();
        await cancel();
        await tap('back');
        await tap('history');
        await page.evaluate(() => {
            const body = document.querySelector('.mes_text');
            body.innerHTML = body.innerHTML;
        });
        await tick();
        await chat.locator('[data-route="history"]').waitFor();
        await tap('back');
        await tap('back');
        await chat.locator('#draft').waitFor();
        assert.ok(await float.locator('.device').isHidden());
        assert.equal(await page.locator('[data-jjphone-slot]').count(),0);
        await sticker.tap();
        assert.equal(await chat.locator('.film img').getAttribute('src'),'https://stickers.invalid/dog.gif');
        await cancel();
        await chat.locator('.photo').tap();
        await chat.locator('.film img[src*="draw1"]').waitFor();
        await tap('drawPhoto');
        await chat.locator('.film img[src*="draw2"]').waitFor();
        assert.equal(await chat.locator('.film a[download]').count(),1);
        await cancel();
        await chat.locator('.voice').tap();
        await tick();
        assert.equal(await page.evaluate(()=>window.heard),'带上伞哦');
        assert.equal(await chat.locator('.unplayed').count(),0);
        await menu(chat.locator('.voice'));
        await tap('transcript');
        await chat.locator('.caption').waitFor();
        assert.equal(await chat.locator('.caption').innerText(),'带上伞哦');
        const place = chat.locator('.paper').first();
        await place.scrollIntoViewIfNeeded();
        const plan = place.locator('.place-plan img');
        await plan.evaluate(img => img.decode());
        assert.equal(await plan.getAttribute('src'), 'http://local.test/icons/neighborhood.svg');
        assert.equal(await place.locator('.place-marker').count(), 1);
        await place.tap();
        assert.equal(await chat.locator('.mediaNote').innerText(),'南门');
        assert.equal(await chat.locator('.sheet .place-plan, .film').count(), 0);
        await cancel();
        await chat.locator('.paper').last().tap();
        await tap('addCard');
        assert.ok(await page.evaluate(()=>p.contacts().includes('小周')));
        assert.equal(await chat.locator('.payment.packet .packet-mark').count(), 1);
        assert.equal(await chat.locator('.payment.transfer .transfer-mark').count(), 1);
        await chat.locator('.payment.packet').tap();
        assert.ok(await chat.locator('.open-red').isVisible());
        await tap('accept');
        await cancel();
        await chat.locator('.payment.transfer').tap();
        await tap('refund');
        await cancel();
        await chat.locator('.cash-receipt').waitFor();
        assert.equal(await chat.locator('.payment.packet.received small').innerText(),'已领取');
        assert.equal(await chat.locator('.payment.transfer.received small').innerText(),'已退回');
        assert.equal(await chat.locator('.cash-receipt .packet-mark').count(),1);
        assert.deepEqual(await page.evaluate(()=>[...p.timeline.payments.values()].map(e=>e.receipt)),['accept','refund']);
        // Use the phone's hold timer as well as the desktop context menu.
        await tick();
        await msg.scrollIntoViewIfNeeded();
        await msg.dispatchEvent('pointerdown',{pointerType:'touch',button:0,clientX:86,clientY:130});
        await chat.locator('.optgrid').waitFor();
        await msg.dispatchEvent('pointerup',{pointerType:'touch'});
        await tap('copy');
        assert.equal(await page.evaluate(()=>window.copied),'要不要一起去海边？');
        await menu(msg);
        await tap('star');
        await chat.locator('.starred').waitFor();
        await menu(msg);
        await tap('react','🥺');
        await chat.locator('.reaction').waitFor();
        await menu(msg);
        await tap('quote');
        await chat.locator('.quote-edit').waitFor();
        await show();
        await float.locator('.quote-edit').waitFor();
        await tap('unquote',undefined,float);
        await chat.locator('.quote-edit').waitFor({ state:'detached' });
        await hide();
        await menu(msg);
        await tap('quote');
        await tap('faces');
        await tap('tab','custom');
        if (size === 1) {
            const chooser = page.waitForEvent('filechooser');
            await tap('uploadSticker');
            await (await chooser).setFiles({
                name:'import.json', mimeType:'application/json', buffer:Buffer.from(JSON.stringify([
                    {name:'摇尾巴',meaning:'高兴',url:'https://stickers.invalid/tail.gif'},
                    {name:'转圈',meaning:'激动',url:'https://stickers.invalid/spin.gif'},
                ])),
            });
            await chat.locator('#sticker-link').check();
            await chat.locator('#sticker-import').tap();
            await button('ownSticker','2').waitFor();
            await button('ownSticker','1').dispatchEvent('contextmenu');
            await chat.locator('#sticker-name').fill('小狗摇尾巴');
            await chat.locator('#sticker-meaning').fill('期待见面');
            await chat.locator('#sticker-save').tap();
            assert.equal(await page.evaluate(()=>p.prefs.stickers[1].meaning),'期待见面');
            await button('ownSticker','2').dispatchEvent('contextmenu');
            await chat.locator('#sticker-delete').tap();
            await chat.locator('#sticker-delete').tap();
            assert.equal(await button('ownSticker').count(),2);
        }
        await tap('ownSticker','0');
        await chat.locator('.out .sticker').waitFor();
        assert.equal(await chat.locator('.out .quoted').count(),1);
        await show();
        await float.locator('[data-msg="draft-0"]').dispatchEvent('contextmenu');
        await tap('removeDraft',undefined,float);
        await chat.locator('.out .sticker').waitFor({state:'detached'});
        await hide();
        if (size === 1) {
            for (const source of ['photo','camera']) {
                await tap('plus');
                const chooser = page.waitForEvent('filechooser');
                await tap(source);
                const picker = await chooser;
                assert.equal(await picker.element().getAttribute('capture'),source==='camera'?'environment':null);
                await picker.setFiles(path.join(__dirname,'../../social/dog.jpg'));
                await chat.locator('#desc').fill('一只小狗');
                await tap('storeFile','photo');
                await chat.locator('.out .photo').waitFor();
                const draft = chat.locator('[data-msg="draft-0"]');
                await draft.dispatchEvent('contextmenu');
                await tap('removeDraft');
                await draft.waitFor({state:'detached'});
            }
        }
        await tap('faces');
        await tap('tab','pack');
        await tap('sticker','贴贴');
        await chat.locator('.out .sticker').waitFor();
        await tap('faces');
        await tap('tab','custom');
        await tap('ownSticker','0');
        await tap('audio');
        await chat.locator('#desc').fill('我在南门');
        await tap('storeFile','sound');
        await tap('plus');
        for (const name of ['photo','camera','red','transfer','pat','place','stars','contact','m-chat','reroll'])
            assert.equal(await button(name).count(),1, name);
        await tap('place');
        await chat.locator('#desc').fill('海边南门');
        await tap('sendPlace');
        await tap('plus');
        await tap('contact');
        await tap('share','小周');
        await tap('plus');
        await tap('pat');
        for (const name of ['red','transfer']) {
            await tap('plus');
            await tap(name);
            await chat.locator('#money').fill('5.20');
            await tap('packMoney',name);
        }
        await chat.locator('#draft').fill('收到啦');
        await tap('send');
        await chat.locator('.send.confirm').waitFor();
        assert.deepEqual(await page.evaluate(()=>p.draft(p.main).queue.map(e=>e.format||'msg')),
            ['sticker','sticker','voice','place','contact','pat','red','transfer','msg']);
        await page.evaluate(()=>ctx.onlineStatus='no_connection');
        await tap('send');
        await chat.locator('.toast').filter({hasText:'待发消息已保留'}).waitFor();
        await page.evaluate(()=>ctx.onlineStatus='online');
        await tap('send');
        await chat.getByText('私聊回复1').waitFor();
        assert.equal(await page.evaluate(()=>requests.length),1);
        assert.match(await page.evaluate(()=>requests[0]),/小狗蹭蹭[^]*撒娇求抱抱/);
        assert.match(await page.evaluate(()=>requests[0]),/"type":"sticker","intent"/);
        assert.doesNotMatch(await page.evaluate(()=>requests[0]),/小狗摇尾巴|期待见面|小狗蹭蹭","撒娇求抱抱|就一小会嘛/);
        assert.doesNotMatch(await page.evaluate(()=>requests[0]),/stickers\.invalid|jjphone-draw/);
        assert.equal(await chat.locator('.sticker img[data-chat-src*="dog"]').count(),3);
        assert.equal(await chat.locator('[data-msg^="draft-"]').count(),0);
        await show();
        await float.getByText('私聊回复1').waitFor();
        assert.equal(await float.locator('.sticker img[data-chat-src*="dog"]').count(),3);
        await hide();
        await menu(chat.getByText('私聊回复1'));
        await tap('reroll');
        await chat.getByText('私聊回复2').waitFor();
        assert.equal(await chat.getByText('私聊回复1').count(),0);
        await menu(chat.getByText('收到啦'));
        await tap('recall');
        await tap('doRecall');
        await chat.getByText('你撤回了一条消息').waitFor();
        await menu(sticker);
        await tap('forward');
        await tap('sendTo','小周');
        await chat.locator('.out .sticker').waitFor();
        assert.ok(await float.locator('.device').isHidden());
        assert.match(await chat.locator('header').innerText(),/小周/);
        const fwd = await page.evaluate(()=>p.draft('小周').queue[0]);
        assert.equal(fwd.stickerUrl,'https://stickers.invalid/dog.gif');
        assert.equal(fwd.meaning,'撒娇求抱抱');
        await tap('back');
        assert.match(await chat.locator('header').innerText(),/微信/);
        await tap('chat','沈砚');
        assert.match(await chat.locator('header').innerText(),/沈砚/);
        await menu(sticker);
        await tap('deleteMessage');
        await tap('confirmDeleteMessage');
        await tick();
        assert.equal(await chat.locator('.sticker img[data-chat-src*="dog"]').count(),2);
        await tap('plus');
        await tap('m-chat');
        await chat.locator('.m-top').waitFor();
        assert.ok(await float.locator('.device').isHidden());
        assert.equal(await page.evaluate(()=>ui.music.player.partner),'沈砚');
        await tap('back');
        await chat.locator('.m-banner').waitFor();
        await chat.locator('.phone-zoom').tap();
        await chat.locator('.m-banner').tap();
        await chat.locator('dialog:modal .m-top').waitFor();
        await tap('back');
        await chat.locator('dialog:modal #draft').waitFor();
        await chat.locator('.phone-zoom').tap();
        await page.evaluate(()=>{
            const prose = ['他发来第一条微信。','窗外下起了雨。','他又补了一句。'];
            document.querySelector('.mes_text').innerHTML = prose.map(s=>'<p>'+s+'</p>').join('');
            ctx.chat.splice(0,ctx.chat.length,{name:'沈砚',send_date:'second',mes:
                prose[0]+'\n<!--JJPHONE {"type":"msg","text":"先别走","anchor":"他发来第一条微信"}-->\n'+
                prose[1]+'\n'+prose[2]+'\n<!--JJPHONE {"type":"msg","text":"我来接你","anchor":"他又补了一句"}-->'});
            p.sync();
        });
        const later = page.locator('[data-jiji-scene]').nth(1);
        await later.getByText('我来接你').waitFor();
        assert.equal(await chat.getByText('我来接你').count(),0);
        await chat.locator('#draft').fill('在这儿');
        await tap('send');
        await tap('send');
        for (const card of [chat,later]) {
            await card.getByText('私聊回复3').waitFor();
            assert.equal(await card.getByText('在这儿').count(),1);
        }
        await tap('details');
        await tap('settings');
        await tap('api');
        await chat.locator('.input-details summary').tap();
        assert.match(await chat.locator('.input-details').innerText(),/上次微信输入[^]*字符[^]*表情包库/);
        await cancel();
        await tap('back');
        await tap('back');
        await page.evaluate(()=>{
            const prose='他给你转发了一篇笔记。';
            document.querySelector('.mes_text').innerHTML = '<p>'+prose+'</p>';
            const event={ type:'xhs',from:'阿橙',title:'周末散步攻略',text:'从南岸走到灯塔。',share:true,sender:'沈砚' };
            ctx.chat.splice(0,ctx.chat.length,{name:'沈砚',send_date:'third',
                mes:prose+'<!--JJPHONE '+JSON.stringify(event)+'-->'});
            p.sync();
        });
        const share = page.locator('[data-jiji-scene]').filter({has:page.locator('[data-act="openShare"]')});
        await share.locator('[data-act="openShare"]').waitFor();
        const cardId=await share.getAttribute('data-jiji-scene');
        const same=page.locator('[data-jiji-scene="'+cardId+'"]');
        await share.locator('[data-act="openShare"]').tap();
        await same.locator('.reader-xhs').waitFor();
        assert.match(await same.locator('.reader-xhs').innerText(),/周末散步攻略/);
        await same.locator('[data-act="back"]').tap();
        await same.locator('#draft').waitFor();
        assert.equal(await page.locator('[data-jjphone-slot]').count(),0);
        assert.ok(await float.locator('.device').isHidden());
        assert.deepEqual(errors,[]);
    } catch (err) {
        console.error("Errors:", errors, "Card:", await chat.count() ? (await chat.innerText()).slice(-200) : "missing");
        if (process.env.CHAT_PREVIEW) await page.screenshot({path:process.env.CHAT_PREVIEW,fullPage:true});
        throw err;
    } finally {
        await page.close();
    }
    console.log('Interactive WeChat OK, size',size);
}

(async () => {
    const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
    try {
        for (const size of [0,1,2]) await exercise(browser,size);
    } finally {
        await browser.close();
    }
})().catch((e) => {
    console.error(e);
    process.exitCode=1;
});
