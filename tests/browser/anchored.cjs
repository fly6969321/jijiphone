// Run with Playwright and Chromium installed: node tests/browser/anchored.cjs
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
                '<style>body{background:#efece7;padding:0 22px;font:16px/1.7 sans-serif}p+p{margin-top:23px}</style>' +
                '<div id="chat" style="max-height:calc(100dvh - 32px);overflow-y:auto"><div class="mes" mesid="0"><div class="mes_text"></div></div></div>',
        });
        if (!/^\/(music-server\/|icons\/|social\/)?[\w-]+\.(js|css|jpg)$/.test(url.pathname)) return route.abort();
        return route.fulfill({ path: path.join(__dirname, '../..', url.pathname) });
    });
    await page.goto('http://local.test');
    await page.evaluate(async (inlineSize) => {
        const { connect } = await import('/index.js');
        const bus = {};
        const ctx = {
            name1: '小迟', name2: '沈砚', chatId: 'A', chatMetadata: {},
            extensionSettings: inlineSize ? { jijiIPhone: { embeddedPhone: true, compactPhone: true } } : {},
            eventTypes: new Proxy({}, { get: (_, k) => k }), eventSource: { on: (k, fn) => { bus[k] = fn; } },
            chat: [], generateQuietPrompt: async () => JSON.stringify({ messages: ['回复一', '回复二'] }),
        };
        const original = [];
        function layout(el) {
            const box = el.getBoundingClientRect();
            return [el.innerHTML,box.width,box.height,...Array.from(el.children, child => {
                const rect = child.getBoundingClientRect();
                return [rect.top-box.top,rect.height,rect.width];
            })];
        }
        function add(event) {
            const i = ctx.chat.length;
            const mes = '<p>先前的提示</p><p>他低头看了一眼。</p>' +
                (event ? '<!--JJPHONE ' + JSON.stringify({ anchor:'先前的提示', ...event }) + '-->' : '') +
                '<p>他低头看了一眼。</p><div class="status-bar">状态栏</div>';
            ctx.chat.push({ name: ctx.name2, mes, send_date: 'd' + i });
            if (i) document.querySelector('#chat').insertAdjacentHTML('beforeend',
                '<div class="mes" mesid="' + i + '"><div class="mes_text"></div></div>');
            document.querySelector('[mesid="' + i + '"] .mes_text').innerHTML = mes;
            original.push(layout(document.querySelector('.mes:last-child .mes_text')));
            bus.MESSAGE_RECEIVED?.(i);
        }
        add({ type:'msg', from:ctx.name2, text:'上次的消息' });
        const { ui, p } = connect(() => ctx, await (await fetch('/phone.css')).text());
        p.setup({ inlineSize, auto: false });
        Object.assign(window, { ctx, ui, p, add, bus, original, layout });
        p.stage(p.main, '我的旧消息');
        await p.send(p.main);
        add({ type:'msg', from:ctx.name2, to:ctx.name1, device:'char', text:'今天的新消息' });
        p.db.closedScenes = p.timeline.scenes.map(s => s.id);
        bus.CHAT_CHANGED();
    }, size);
    const phone = page.locator('#jiji-iphone-host');
    const last = page.locator('.mes').last();
    const card = last.locator('[data-jiji-scene]');
    const history = /上次的消息[^]*我的旧消息[^]*回复一[^]*回复二[^]*今天的新消息/;
    const tick = () => page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => r()))));
    const aligned = async () => {
        await page.waitForFunction(() => ui.inline.active && ui.inline.slot.isConnected &&
            ui.inline.slot.hasAttribute('data-phone-active'));
        await tick();
        const state = await page.evaluate(() => {
            const slot = ui.inline.slot, box = slot.getBoundingClientRect(), rect = ui.device.getBoundingClientRect();
            return [slot.closest('.mes') === document.querySelector('.mes:last-child'),
                document.querySelectorAll('[data-jjphone-slot]').length, Math.round(rect.y-box.y), Math.round(rect.x-box.x)];
        });
        assert.deepEqual(state, [true, 0, 0, 0]);
    };
    const open = async () => {
        await phone.locator('.launcher').tap();
        await phone.locator('.device').waitFor();
    };
    const close = async () => {
        await phone.locator('.launcher').tap();
        await phone.locator('.device').waitFor({ state:'hidden' });
        assert.equal(await page.locator('[data-phone-active],[data-jjphone-slot]').count(), 0);
    };
    await card.scrollIntoViewIfNeeded();
    await card.locator('#draft').waitFor();
    assert.match(await card.locator('.dialogue').innerText(), history);
    // Even with repeated sentences and an incorrect anchor the real comment wins.
    assert.deepEqual(await card.evaluate(el => [el.previousSibling.nodeType, el.previousElementSibling.textContent,
        el.nextElementSibling.textContent]), [8,'他低头看了一眼。','他低头看了一眼。']);
    await card.locator('#draft').fill('还没发的草稿');
    await open();
    await aligned();
    await page.evaluate(() => ui.go('list'));
    await phone.locator('[data-act="chat"][data-arg="沈砚"]').tap();
    assert.match(await phone.locator('.dialogue').innerText(), history);
    assert.equal(await phone.locator('#draft').inputValue(), '还没发的草稿');
    // The theme strips comments, but the source still points at the second paragraph.
    await page.evaluate(() => {
        document.querySelector('.mes:last-child .mes_text').innerHTML = ctx.chat.at(-1).mes.replace(/<!--.*?-->/g, '');
    });
    await aligned();
    assert.equal(await card.evaluate(el => el.previousElementSibling.textContent), '他低头看了一眼。');
    await close();
    await tick();
    assert.equal(await card.count(), 0);
    await open();
    await tick();
    assert.equal(await page.evaluate(() => ui.inline.slot.previousElementSibling.textContent), '他低头看了一眼。');
    await page.evaluate(() => ui.go('chat',p.main));
    assert.equal(await phone.locator('#draft').inputValue(), '还没发的草稿');
    assert.match(await phone.locator('.dialogue').innerText(), history);
    await phone.locator('.island').tap();
    await tick();
    assert.equal(await last.locator('[data-jiji-scene],[data-jjphone-slot]').count(), 0);
    await page.evaluate(() => add({ type:'app', app:'微信支付', device:'char', from:'收款助手',
        title:'收款到账通知', text:'微信收款 ¥80.00', time:'17:07' }));
    await card.locator('.page').waitFor();
    assert.match(await card.locator('.page').innerText(), /收款到账通知/);
    assert.equal(await card.locator('.device-caption,.scene-resume,textarea').count(), 0);
    const originalLayout = await page.evaluate(() => original.at(-1));
    const checkPlain = async () => {
        await tick();
        assert.equal(await last.locator('[data-jiji-scene],[data-jjphone-slot],.status,.device,.scene-resume').count(), 0);
        assert.deepEqual(await last.locator('.mes_text').evaluate(el => layout(el)), originalLayout);
    };
    await card.locator('.island').tap();
    await checkPlain();
    await page.evaluate(() => {
        document.querySelector('.mes:last-child .mes_text').innerHTML = ctx.chat.at(-1).mes;
        bus.CHARACTER_MESSAGE_RENDERED(2);
        p.sync();
    });
    await checkPlain();
    await open();
    await tick();
    assert.equal(await page.evaluate(() => ui.inline.slot.previousSibling.nodeType), 8);
    assert.equal(await page.evaluate(() => ui.inline.slot.nextElementSibling.textContent), '他低头看了一眼。');
    await page.evaluate(() => {
        document.querySelector('.mes:last-child .mes_text').innerHTML = ctx.chat.at(-1).mes;
    });
    await tick();
    await tick();
    assert.ok(await page.evaluate(() => ui.inline.slot.isConnected &&
        ui.inline.slot.previousSibling.nodeType === 8 && ui.inline.slot.nextElementSibling.textContent === '他低头看了一眼。'));
    await page.evaluate(() => ui.go('home'));
    await phone.locator('[data-act="characterPhone"]').tap();
    assert.match(await phone.locator('.page').innerText(), /收款到账通知/);
    await close();
    await checkPlain();
    await page.evaluate(() => add());
    await tick();
    await open();
    await tick();
    assert.equal(await last.locator('[data-jjphone-slot]').count(), 1);
    assert.ok(await page.evaluate(() => ui.inline.slot.nextElementSibling?.matches('.status-bar')));
    await close();
    // A pending user prompt and a system note do not replace the last reply.
    await page.evaluate(() => {
        add(); ctx.chat.at(-1).is_user = true;
        add(); ctx.chat.at(-1).is_system = true;
        p.sync();
    });
    await tick();
    await open();
    assert.equal(await page.locator('[mesid="3"] [data-jjphone-slot]').count(), 1);
    await close();
    // An unmarked prose fallback may render a chat card. Only real annotations
    // count when opening the phone, even if an old floor is clicked afterwards.
    await page.evaluate(() => {
        add();
        const mes = '沈砚发来一条微信：“周末去山里吗？”\n风停了。';
        ctx.chat.at(-1).mes = mes;
        document.querySelector('.mes:last-child .mes_text').innerText = mes;
        bus.MESSAGE_UPDATED(ctx.chat.length - 1);
    });
    await card.waitFor();
    assert.equal(await last.locator('[data-jiji-marked]').count(), 0);
    await page.locator('[mesid="0"] .island').tap();
    await open();
    assert.equal(await last.locator('[data-jjphone-slot]').count(), 1);
    await close();
    // A host loading earlier rows also needs to rebuild the live conversation.
    await page.evaluate(() => {
        for (const el of document.querySelectorAll('.mes')) el.setAttribute('mesid', Number(el.getAttribute('mesid')) + 1);
        const mes = '前天的微信。<!--JJPHONE {"type":"msg","text":"更早的记录"}-->';
        ctx.chat.unshift({ name:ctx.name2, send_date:'earlier', mes });
        bus.MORE_MESSAGES_LOADED();
    });
    await tick();
    await card.scrollIntoViewIfNeeded();
    await card.locator('#draft').waitFor();
    assert.match(await card.locator('.dialogue').innerText(), /更早的记录[^]*我的旧消息[^]*周末去山里吗/);
    // Two stripped inline events in a single text node must not displace each other.
    await page.evaluate(() => {
        add();
        const mes = '甲乙<!--JJPHONE {"type":"sms","from":"小周","text":"今晚见"}-->丙丁' +
            '<!--JJPHONE {"type":"hot","titles":["海上烟花","南山集市"]}-->戊己';
        ctx.chat.at(-1).mes = mes;
        document.querySelector('.mes:last-child .mes_text').textContent = '甲乙丙丁戊己';
        bus.MESSAGE_UPDATED(ctx.chat.length - 1);
    });
    await tick();
    assert.deepEqual(await card.evaluateAll(nodes => nodes.map(el => el.previousSibling.data)), ['甲乙','丙丁']);
    await open();
    await aligned();
    assert.ok(await card.last().evaluate(el => el.hasAttribute('data-phone-active')));
    await close();
    await tick();
    assert.equal(await card.count(), 1);
    await open();
    await tick();
    assert.equal(await page.evaluate(() => ui.inline.slot.previousSibling.data), '丙丁');
    await close();
    await card.locator('.island').tap();
    await tick();
    assert.equal(await card.count(), 0);
    assert.equal(await last.locator('.mes_text').innerHTML(),'甲乙丙丁戊己');
    await open();
    await tick();
    assert.equal(await page.evaluate(() => ui.inline.slot.previousSibling.data), '甲乙');
    await close();
    await tick();
    assert.equal(await last.locator('.mes_text').innerHTML(),'甲乙丙丁戊己');
    assert.deepEqual(errors, []);
    await page.close();
    console.log('Phone position and history OK, size', size);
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
