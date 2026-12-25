// CHROMIUM_PATH=/path/to/chromium node tests/browser/voice-call.cjs
const assert = require('node:assert/strict');
const path = require('node:path');
const { chromium } = require('playwright');

async function exercise(browser, width, size) {
    const page = await browser.newPage({
        viewport: { width, height: 820 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2,
    });
    page.setDefaultTimeout(4500);
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.route('**/*', route => {
        const url = new URL(route.request().url());
        if (url.origin !== 'http://local.test') return route.abort();
        if (url.pathname === '/') return route.fulfill({
            contentType: 'text/html',
            body: '<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1">' +
                '<style>body{margin:0;background:#fbf8f1}#chat{height:790px;overflow:auto}.mes{padding:14px}</style>' +
                '<div id="chat"></div>',
        });
        if (!/^\/(music-server\/|icons\/|social\/)?[\w-]+\.(js|css|jpg|svg)$/.test(url.pathname)) return route.abort();
        return route.fulfill({ path: path.join(__dirname, '../..', url.pathname) });
    });
    await page.goto('http://local.test/');
    await page.evaluate(async size => {
        const { connect } = await import('/index.js');
        const c = {
            name1: '小迟', name2: '沈砚', chatId: 'A', chatMetadata: {}, chat: [],
            eventTypes: {}, eventSource: { on() {} },
            extensionSettings: { jijiIPhone: { auto: false, embeddedPhone: false, inlineSize: size } },
            generateQuietPrompt: async () => { throw Error('Unexpected model request'); },
        };
        const append = (type, text) => {
            const index = c.chat.length;
            const mes = '<p>手机屏幕亮起，是他的微信语音来电。</p><!--JJPHONE ' + JSON.stringify({ type, from: c.name2, text, time:'18:14' }) + '-->';
            c.chat.push({ name: c.name2, send_date: 's' + index, mes });
            document.getElementById('chat').insertAdjacentHTML('beforeend', '<div class="mes" mesid="' + index +
                '"><div class="mes_text">' + mes + '</div></div>');
            window.p?.sync(index, true);
        };
        append('call', '微信语音来电');
        const { p, ui } = connect(() => c, await (await fetch('/phone.css')).text());
        Object.assign(window, { ui, p, append });
    }, size);
    const root = page.locator('#jiji-iphone-host');
    const story = page.locator('[data-jiji-scene]').first();
    const tap = (host, name) => host.locator('[data-act="' + name + '"]').first().tap();
    const take = async (host, label) => {
        if (process.env.PHONE_CALL_PREVIEW)
            await host.locator('.device').screenshot({ animations: 'disabled',
                path: path.join(process.env.PHONE_CALL_PREVIEW, 'phone-call-' + size + '-' + label + '.png') });
    };
    try {
        await story.locator('[data-act="voice-answer"]').waitFor();
        await take(story, 'ring');
        assert.equal(await story.locator('.call-log, .service-head').count(), 0);
        for (const peer of ['voice-answer', 'voice-decline']) {
            const key = story.locator('[data-act="' + peer + '"]');
            assert.ok(await key.isVisible());
            assert.ok(await key.evaluate(el => {
                const a = el.getBoundingClientRect(), b = el.closest('main').getBoundingClientRect();
                return b.top <= a.top && b.bottom >= a.bottom && a.left >= b.left && a.right <= b.right;
            }), 'Call button fits');
        }
        await tap(story, 'voice-answer');
        await story.locator('[data-call="connected"]').waitFor();
        await take(story, 'connected');
        assert.equal(await page.evaluate(() => p.unbox().length), 0);
        await page.evaluate(() => { ui.show('home'); ui.go('records', '电话'); });
        await tap(root, 'voiceCall');
        await root.locator('[data-call="connected"]').waitFor();
        await take(root, 'large');
        await tap(root, 'voice-end');
        await root.locator('[data-call="ended"]').waitFor();
        await page.evaluate(() => ui.hide());
        await story.locator('[data-call="ended"]').waitFor();
        await page.evaluate(() => {
            append('call','微信语音来电');
            ui.show('home');
            ui.act('openEvent', p.timeline.activeCall.id);
        });
        await root.locator('[data-call="ringing"]').waitFor();
        await tap(root, 'voice-decline');
        await root.locator('[data-call="declined"]').waitFor();
        assert.equal(await page.evaluate(() => p.timeline.activeCall), undefined);
        assert.deepEqual(errors, []);
        console.log('Call controls OK', width, size);
    } catch (error) {
        console.error(errors, await page.evaluate(() => [ui.route, ui.page.innerText, p.timeline.scenes.map(s => s.route)]));
        throw error;
    } finally {
        await page.close();
    }
}
(async () => {
    const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
    try {
        for (const [w, size] of [[354, 1], [320, 0], [412, 2]]) await exercise(browser, w, size);
    } finally {
        await browser.close();
    }
})().catch(e => { console.error(e); process.exitCode = 1; });
