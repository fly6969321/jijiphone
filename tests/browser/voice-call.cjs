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
            generateQuietPrompt: async () => { window.requested = true; throw Error('Unexpected model request'); },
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
    const snapshot = () => page.evaluate(() => ({
        turns: p.db.turns.length, chat: p.ctx().chat, stream: p.timeline.stream, requested: !!window.requested,
    }));
    async function checkImage(host) {
        const main = host.locator('.voice-invite');
        await main.waitFor();
        assert.equal(await main.locator('.voice-keys [data-act], .voice-keys button, .voice-keys [role=button]').count(), 0);
        for (const type of ['answer', 'decline']) {
            const image = main.locator('.voice-key.' + type);
            assert.ok(await image.evaluate(el => {
                const a = el.getBoundingClientRect(), b = el.closest('main').getBoundingClientRect();
                return b.top <= a.top && b.bottom >= a.bottom && getComputedStyle(el).cursor !== 'pointer';
            }), 'Decorative icons fit the screen');
            const before = await snapshot();
            await image.tap();
            assert.deepEqual(await snapshot(), before);
            assert.equal(await main.locator('.voice-person span').last().innerText(), '邀请你语音通话');
        }
    }
    try {
        await checkImage(story);
        await take(story, 'ring');
        assert.equal(await story.locator('.call-log, .service-head, .voice-invite [data-act]').count(), 0);
        assert.equal(await page.evaluate(() => p.unbox().length), 1);
        await story.locator('.phone-zoom').tap();
        await checkImage(story);
        await story.locator('.phone-zoom').tap();
        await page.evaluate(() => ui.act('openEvent', p.unbox()[0].id));
        await checkImage(root);
        await take(root, 'large');
        await tap(root, 'back');
        await page.evaluate(() => ui.go('records', '电话'));
        await tap(root, 'voiceCall');
        await checkImage(root);
        await page.evaluate(() => { ui.hide(); append('call', '微信语音来电（已拒接）'); });
        await page.locator('[data-jiji-scene]').last().locator('.call-log').waitFor();
        assert.equal(await story.locator('.voice-invite').count(), 1);
        assert.equal((await snapshot()).turns, 0);
        assert.equal((await snapshot()).requested, false);
        assert.deepEqual(errors, []);
        console.log('Display-only call OK', width, size);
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
