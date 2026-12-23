// Run with Playwright and Chromium installed: node tests/browser/chat-window.cjs
const assert = require('node:assert/strict');
const path = require('node:path');
const { chromium } = require('playwright');

async function exercise(browser, size) {
    const page = await browser.newPage({
        viewport: { width: [320, 390, 430][size], height: 820 }, deviceScaleFactor: 1.5,
        hasTouch: true, isMobile: true,
    });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    page.setDefaultTimeout(6500);
    await page.route('**/*', route => {
        const url = new URL(route.request().url());
        if (url.origin !== 'http://local.test') return route.abort();
        if (url.pathname === '/') return route.fulfill({ contentType: 'text/html',
            body: '<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1">' +
                '<style>body{margin:0;font:16px/1.7 sans-serif}#chat{height:800px;overflow:auto}' +
                '.mes{padding:18px}</style><div id="chat"></div>' });
        if (url.pathname.startsWith('/user/files/jjphone-'))
            return route.fulfill({ path: path.join(__dirname, '../../social/dog.jpg') });
        if (!/^\/(music-server\/|icons\/|social\/)?[\w-]+\.(js|css|jpg)$/.test(url.pathname)) return route.abort();
        return route.fulfill({ path: path.join(__dirname, '../..', url.pathname) });
    });
    await page.goto('http://local.test');
    await page.evaluate(async inlineSize => {
        const { connect } = await import('/index.js');
        const chat = document.querySelector('#chat');
        const ctx = {
            name1:'小迟', name2:'沈砚', chatId:'A', chatMetadata:{}, chat:[],
            extensionSettings:{ jijiIPhone:{ inlineSize, compactPhone:true, embeddedPhone:false, auto:false } },
            eventTypes: {}, eventSource: { on() {} },
            generateQuietPrompt: async () => '{"messages":["新回信"]}',
        };
        const add = (items, hidden) => {
            const i = ctx.chat.length;
            const mes = '<p>他低头看了眼微信。</p><!--JJPHONE ' + JSON.stringify(items) + '--><p>他走向街口。</p>';
            ctx.chat.push({ name:ctx.name2, send_date:'t'+i, mes, is_system:hidden });
            if (!hidden) chat.insertAdjacentHTML('beforeend',
                '<div class="mes" mesid="'+i+'"><div class="mes_text">'+mes+'</div></div>');
        };
        for (let i=0;i<1000;i+=5) add(Array.from({length:5},(_,k)=>{
            const n = i+k;
            const type = ({11:'red',39:'location',480:'photo',976:'voice',980:'transfer'})[n] || 'msg';
            return { type, from:ctx.name2, amount:8.88, text: '测试第'+n+'条。'+'路上注意安全。'.repeat(n%6) };
        }),true);
        const {p,ui} = connect(()=>ctx, await (await fetch('/phone.css')).text());
        const history = p.history(p.main), photo = history[480];
        p.db.drawn.push({ id: photo.id, owner:p.me, from:p.main, note:photo.note, url:'/user/files/jjphone-test.jpg' });
        p.record([{kind:'msg', id:'quoted', from:p.me, to:p.main, owner:p.me, quote:history[7].id, text:'给你留着'}]);
        p.toggleStar(p.main,history[2].id);
        ui.show('home');
        ui.go('chat',p.main);
        const frame = () => new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
        const inside = (m,el) => {
            const box=m.getBoundingClientRect(), b=el.getBoundingClientRect();
            return b.bottom>box.top && b.top<box.bottom;
        };
        Object.assign(window, {ctx, p, ui, add, frame, inside, ids:history.map(e=>e.id)});
    },size);
    const host = page.locator('#jiji-iphone-host');
    const count = () => host.locator('.dialogue [data-msg]').count();
    assert.equal(await count(),50);
    assert.equal(await page.evaluate(()=>p.history(p.main).length),1001);
    assert.match(await host.locator('.dialogue').innerText(),/测试第951条[^]*给你留着/);
    const visible = index => page.evaluate(i => {
        const el = ui.$('[data-mid="'+ids[i]+'"]');
        return el && inside(ui.$('.dialogue'),el);
    },index);
    await host.locator('.quote-link').tap();
    assert.ok(await visible(7));
    await page.evaluate(()=>ui.go('stars'));
    await host.locator('[data-act="locate"]').tap();
    assert.ok(await visible(2));
    await page.evaluate(()=>{ ui.go('bills'); ui.act('locate', ids[11]); });
    assert.ok(await visible(11));
    assert.equal(await host.locator('.packet').count(),1);
    await page.evaluate(()=>ui.go('history'));
    assert.equal(await host.locator('[data-act="locate"]').count(),50);
    await host.locator('#filter').fill('测试第483条。');
    assert.equal(await host.locator('[data-act="locate"]').count(),1);
    await host.locator('[data-act="locate"]').tap();
    assert.ok(await visible(483));
    assert.equal(await count(),50);
    await page.evaluate(()=>ui.tools.jump(ids[480]));
    await host.locator('img[data-chat-src][src]').waitFor();
    assert.ok(await visible(480));
    const shifts = await page.evaluate(async()=>{
        const m=ui.$('.dialogue'), input=ui.$('#draft'), records=[];
        input.value = '没写完的消息';
        input.dispatchEvent(new Event('input',{bubbles:true}));
        for (const direction of [-1,-1,1,1]) {
            const before = ui.logWindow.start;
            const spacer = m.querySelector(direction<0?'[data-log-before]':'[data-log-after]');
            m.scrollTop = direction<0 ? spacer.offsetHeight + 300 :
                m.scrollHeight-m.clientHeight-spacer.offsetHeight-300;
            const old = ui.logWindow.position();
            const node = m.querySelector('[data-log-row="'+old.index+'"]');
            const y = node.getBoundingClientRect().top;
            await frame();
            records.push([Math.sign(ui.logWindow.start-before)===direction,
                node.isConnected && Math.abs(node.getBoundingClientRect().top-y)<2,
                input===ui.$('#draft'),m.querySelectorAll('[data-log-row]').length]);
        }
        return records;
    });
    for (const shift of shifts) assert.deepEqual(shift,[true,true,true,50]);
    await page.evaluate(async()=>{
        const m=ui.$('.dialogue');
        m.scrollTop=0;
        await frame();
    });
    assert.ok(await visible(0));
    await host.locator('[data-msg]').first().dispatchEvent('contextmenu');
    await host.locator('.sheet [data-act="star"]').tap();
    assert.equal(await page.evaluate(()=>p.db.stars.includes(ids[0])),true);
    assert.ok(await visible(0));
    await page.evaluate(async()=>{const m=ui.$('.dialogue');m.scrollTop=m.scrollHeight;await frame()});
    assert.match(await host.locator('.dialogue').innerText(),/给你留着/);
    assert.equal(await host.locator('#draft').inputValue(),'没写完的消息');
    await page.evaluate(async()=>{
        p.stage(p.main,'发送新消息');
        await p.send(p.main);
        await frame();
    });
    assert.match(await host.locator('.dialogue').innerText(),/发送新消息[^]*新回信/);
    assert.equal(await count(),50);
    await page.evaluate(async()=>{
        ui.hide();
        for (let i=0;i<8;i++) add({type:'msg',from:p.main,text:'正文消息'+i},false);
        p.sync();
        await frame();
    });
    const cards = page.locator('[data-jiji-scene]');
    const visit = async i => {
        await cards.nth(i).evaluate(async el => {
            el.scrollIntoView({block:'center',behavior:'instant'});
            await frame(); await frame();
        });
        await cards.nth(i).locator('#draft').waitFor();
    };
    await visit(0);
    const first=cards.first();
    assert.doesNotMatch(await first.locator('.dialogue').innerText(),/正文消息[1-7]/);
    await first.locator('#draft').fill('还在输入');
    await first.locator('#draft').blur();
    const saved=await first.evaluate(async card=>{
        const m=card.shadowRoot.querySelector('.dialogue');
        m.scrollTop=Math.round(m.scrollHeight/3);await frame();
        const e=Array.from(m.querySelectorAll('[data-mid]')).find(el=>inside(m,el));
        return [e.dataset.mid,e.getBoundingClientRect().top-m.getBoundingClientRect().top];
    });
    for(let i=1;i<8;i++) await visit(i);
    assert.equal(await first.locator('.dialogue').count(),0);
    assert.ok(await cards.locator('.dialogue [data-msg]').count()<=200);
    await visit(0);
    assert.equal(await first.locator('#draft').inputValue(),'还在输入');
    const delta=await first.evaluate((card,[id,y])=>{
        const m=card.shadowRoot.querySelector('.dialogue');
        return m.querySelector('[data-mid="'+id+'"]').getBoundingClientRect().top-m.getBoundingClientRect().top-y;
    },saved);
    assert.ok(Math.abs(delta)<2,'scroll drift '+delta);
    assert.equal(await page.evaluate(()=>p.history(p.main).length),1011);
    // Reusing the same card and message offsets in a different conversation
    // must not restore the suspended windows, highlighted target or draft.
    await page.evaluate(async()=>{
        ctx.chatId = 'B';
        ctx.chatMetadata = {};
        ctx.chat = [];
        document.querySelector('#chat').replaceChildren();
        add({type:'msg',from:p.main,text:'另一个聊天'},false);
        p.attach();
        await frame();
    });
    await visit(0);
    assert.equal(await cards.count(),1);
    assert.equal(await first.locator('.dialogue [data-msg]').count(),1);
    assert.equal(await first.locator('#draft').inputValue(),'');
    assert.match(await first.locator('.dialogue').innerText(),/另一个聊天/);
    assert.deepEqual(errors,[]);
    await page.close();
    console.log('Long chat, lookup, jumps, drafts, send, offscreen restore OK, size',size);
}
(async()=>{
    const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH});
    try { for (const size of [1,0,2]) await exercise(browser,size); }
    finally { await browser.close(); }
})().catch(e=>{ console.error(e); process.exitCode=1; });
