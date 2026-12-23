// Run with Playwright and Chromium installed: node tests/browser/story-reading.cjs
const assert = require('node:assert/strict');
const path = require('node:path');
const { chromium } = require('playwright');

async function exercise(browser, size) {
    const page = await browser.newPage({
        viewport: { width: [320,390,430][size], height: 800 },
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
                '<style>body{margin:0;font:16px/1.7 sans-serif}.mes{padding:14px}.name{height:32px}' +
                '#chat{height:calc(100dvh - 80px);margin-top:25px;overflow:auto;scroll-behavior:smooth}</style>' +
                '<div id="chat"></div>',
        });
        if (!/^\/(music-server\/|icons\/|social\/)?[\w-]+\.(js|css|jpg)$/.test(url.pathname)) return route.abort();
        return route.fulfill({ path: path.join(__dirname, '../..', url.pathname) });
    });
    await page.goto('http://local.test');
    await page.evaluate(async (inlineSize) => {
        const { connect } = await import('/index.js');
        const bus = {}, chat = document.getElementById('chat');
        const tag = (text) => '<!--JJPHONE ' + JSON.stringify({ type: 'msg', from: '沈砚', text }) + '-->';
        const ctx = {
            name1: '小迟', name2: '沈砚', chatId: 'A', chatMetadata: {}, chat: [],
            extensionSettings: { jijiIPhone: { inlineSize, embeddedPhone: inlineSize !== 0, auto: false, scene: true } },
            eventTypes: new Proxy({}, { get: (_, k) => k }), eventSource: { on: (k, fn) => { bus[k] = fn; } },
            generateQuietPrompt: async () => JSON.stringify({
                messages: ['我看见你了。'], scene: '他推开了门。' + '阳光照在斑马线上。'.repeat(130),
            }),
            saveReply: async ({ getMessage }) => {
                const index = add(getMessage);
                if (inlineSize !== 0) {
                    bus.MESSAGE_RECEIVED(index);
                    bus.CHARACTER_MESSAGE_RENDERED(index);
                }
                // The host queues a bottom scroll after saving the new floor.
                requestAnimationFrame(() => { chat.scrollTop = chat.scrollHeight; });
            },
        };
        function add(mes) {
            const i = ctx.chat.length;
            ctx.chat.push({ name: ctx.name2, send_date: 'day' + i, mes });
            const floor = document.createElement('div');
            floor.className = 'mes';
            floor.setAttribute('mesid', i);
            floor.innerHTML = '<div class="name">沈砚</div><div class="mes_text">' + mes + '</div>';
            chat.append(floor);
            return i;
        }
        add('<p>之前的故事。</p>' + tag('昨天的消息') + '<p>路边很安静。</p>'.repeat(35));
        add('<p>他的手机亮起来。</p>' + tag('到了吗？') + '<p>他停在门口。</p>'.repeat(20));
        const { ui, p } = connect(() => ctx, await (await fetch('/phone.css')).text());
        Object.assign(window, { ctx, ui, p, bus, add, tag, chat });
    }, size);
    const tick = () => page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => r()))));
    const phone = page.locator('[mesid="1"] [data-jiji-scene]');
    const draft = phone.locator('#draft'), bar = phone.locator('button.story');
    const top = () => phone.evaluate(el => el.getBoundingClientRect().top);
    await phone.evaluate(el => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
    await draft.waitFor();
    await draft.tap();
    await draft.fill('我到了');
    await phone.locator('.send').tap();
    await phone.locator('.send.confirm').waitFor();
    const start = await top();
    await phone.locator('.send.confirm').tap();
    await page.waitForFunction(() => !p.pending && ctx.chat.length === 3);
    await tick();
    await page.evaluate(() => { chat.scrollTop = chat.scrollHeight; });
    await tick();
    const stable = async () => {
        const delta = (await top()) - start;
        assert.ok(Math.abs(delta) < 2, 'private chat drift ' + delta + 'px, blue bars ' + await bar.count());
    };
    await stable();
    assert.match(await bar.innerText(), /他推开了门/);
    assert.equal(await page.locator('button.story').count(), 1);
    assert.equal(await page.locator('#jiji-iphone-host .device').isVisible(), false);
    assert.match(await phone.locator('.dialogue').innerText(), /我到了[^]*我看见你了/);
    await draft.fill('未发送的草稿');
    await page.evaluate(() => {
        window.input = ui.activeStory.$('#draft');
        bus.GENERATION_STARTED('normal', {}, false);
        const i = add('...');
        bus.MESSAGE_RECEIVED(i);
        chat.scrollTop = chat.scrollHeight;
    });
    await tick();
    await stable();
    assert.match(await bar.innerText(), /他推开了门/);
    await page.evaluate(() => {
        const text = '<p>他绕过花坛。</p>' + tag('在右边');
        ctx.chat[3].mes = text;
        chat.lastElementChild.querySelector('.mes_text').innerHTML = text;
        bus.CHARACTER_MESSAGE_RENDERED(3);
        bus.GENERATION_ENDED();
        bus.MESSAGE_RECEIVED(3);
        chat.scrollTo({ top: chat.scrollHeight, behavior: 'instant' });
        chat.firstElementChild.style.paddingTop = '157px';
    });
    await tick();
    await stable();
    assert.equal(await bar.innerText(), '他绕过花坛。');
    assert.equal(await page.locator('button.story').count(), 1);
    assert.equal(await draft.evaluate(el => el === window.input), true);
    assert.equal(await draft.inputValue(), '未发送的草稿');
    assert.match(await phone.locator('.dialogue').innerText(), /在右边/);
    // A theme can replace the whole paragraph after the host fires its events.
    if (size === 1) {
        await page.evaluate(() => {
            const body = chat.querySelector('[mesid="1"] .mes_text');
            body.innerHTML = ctx.chat[1].mes;
            bus.CHARACTER_MESSAGE_RENDERED(1);
        });
        await tick();
        await draft.waitFor();
        await page.evaluate(() => { chat.scrollTop = chat.scrollHeight; });
        await tick();
        await stable();
        assert.equal(await bar.innerText(), '他绕过花坛。');
        assert.equal(await draft.inputValue(), '未发送的草稿');
    }
    await bar.tap();
    await tick();
    const offset = await page.locator('[mesid="3"]').evaluate(el =>
        el.getBoundingClientRect().top - chat.getBoundingClientRect().top);
    assert.ok(Math.abs(offset - 8) < 2, 'latest story offset ' + offset);
    assert.equal(await page.locator('button.story').count(), 0);
    // The old phone can now release its DOM when we jump to the new story.
    assert.equal(await page.evaluate(() => p.draft(p.main).text), '未发送的草稿');
    assert.equal(await page.evaluate(() => ui.scene), '');
    assert.equal(await phone.count(), 1);
    await page.evaluate(() => {
        chat.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
        chat.scrollTo({ top: 20, behavior: 'instant' });
    });
    await tick();
    assert.ok((await page.evaluate(() => chat.scrollTop)) < 22);
    // A second send can produce a short offline-only reply, including while
    // zoomed. It must not show the previous two notices again.
    await phone.evaluate(el => {
        el.scrollIntoView({ block: 'center', behavior: 'instant' });
        ctx.generateQuietPrompt = async () => JSON.stringify({ messages: [], scene: '门口传来敲门声。' });
    });
    await tick();
    assert.equal(await draft.inputValue(), '未发送的草稿');
    if (size === 2) await phone.locator('.phone-zoom').tap();
    const original = await top();
    await phone.locator('.send').tap();
    await phone.locator('.send.confirm').tap();
    await page.waitForFunction(() => !p.pending && ctx.chat.length === 5);
    await tick();
    assert.ok(Math.abs(await top() - original) < 2);
    assert.equal(await bar.innerText(), '门口传来敲门声。');
    assert.equal(await phone.locator('.device:modal').count(), size === 2 ? 1 : 0);
    await bar.tap();
    await tick();
    assert.equal(await phone.locator('.device:modal').count(), 0);
    assert.ok(Math.abs(await page.locator('[mesid="4"]').evaluate(el =>
        el.getBoundingClientRect().top - chat.getBoundingClientRect().top) - 8) < 2);
    assert.equal(await bar.count(), 0);
    await page.evaluate(() => {
        chat.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
        bus.CHAT_CHANGED();
    });
    await tick();
    assert.equal(await page.evaluate(() => Object.hasOwn(chat, 'scrollTop')), false);
    assert.equal(await page.evaluate(() => getComputedStyle(chat).scrollSnapType), 'none');
    assert.deepEqual(errors, []);
    await page.close();
    console.log('Inline private chat and unread story bar OK, size', size);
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
