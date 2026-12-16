// Run with Playwright and Chromium installed: node tests/browser/receipts.cjs
const assert = require('node:assert/strict');
const path = require('node:path');
const { chromium } = require('playwright');

async function exercise(browser, size) {
    const page = await browser.newPage({
        viewport: { width: size ? 390 : 320, height: 800 },
        deviceScaleFactor: 1.5, hasTouch: true, isMobile: true,
    });
    page.setDefaultTimeout(5000);
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.route('**/*', (route) => {
        const url = new URL(route.request().url());
        if (url.origin !== 'http://local.test') return route.abort();
        if (url.pathname === '/') return route.fulfill({
            contentType: 'text/html',
            body: '<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1">',
        });
        if (!/^\/(music-server\/|icons\/|social\/)?[\w-]+\.(js|css|jpg)$/.test(url.pathname)) return route.abort();
        return route.fulfill({ path: path.join(__dirname, '../..', url.pathname) });
    });
    await page.goto('http://local.test');
    await page.evaluate(async (inlineSize) => {
        const { connect } = await import('/index.js');
        const events = Array.from({ length: 14 }, (_, i) => ({
            type: 'sms', from: '小雨' + i, text: '来信' + i, time: '19:30',
        }));
        events.push({ type: 'transfer', from: '角色', amount: 52, note: '请你喝奶茶', time: '19:32' });
        const ctx = {
            name1: '小迟', name2: '沈砚', chatId: 'A', extensionSettings: {}, chatMetadata: {},
            eventTypes: {}, eventSource: { on() {} }, getRequestHeaders: () => ({}),
            chat: [{ name: '沈砚', send_date: 'today', mes: '晚上。<!--JJPHONE ' + JSON.stringify(events) + '-->' }],
        };
        const { ui, p } = connect(() => ctx, await (await fetch('/phone.css')).text());
        Object.assign(window, { ui, p });
        p.setup({ inlineSize });
        ui.show('lock');
    }, size);
    const tap = (q) => page.locator(q).first().tap();
    const count = size ? 3 : 2;
    const notices = page.locator('.lock-notices .alert');
    const toggle = page.locator('.lock-more');
    await toggle.waitFor();
    assert.equal(await notices.count(), count);
    assert.match(await toggle.innerText(), new RegExp('还有' + (15 - count) + '条通知'));
    const sizes = await page.locator('.lock-notices').evaluate((el) => [el.scrollHeight, el.clientHeight]);
    assert.ok(sizes[0] <= sizes[1] + 1, 'collapsed notices overflow ' + sizes);
    await toggle.tap();
    assert.equal(await notices.count(), 15);
    await toggle.tap();
    assert.equal(await notices.count(), count);
    assert.equal(await page.evaluate(() => p.unbox().length), 15);
    await notices.first().tap();
    assert.equal(await page.evaluate(() => ui.route), 'home');
    await page.evaluate(() => ui.go('chat', p.main));
    await tap('.payment');
    await tap('[data-act="accept"]');
    const receipt = page.locator('.cash-receipt');
    await receipt.waitFor();
    assert.match(await receipt.innerText(), /已收款/);
    assert.equal(await receipt.getAttribute('data-arg'), await page.locator('.payment.transfer').getAttribute('data-arg'));
    await page.evaluate(() => ui.dismiss());
    await receipt.tap();
    assert.match(await page.locator('.cashpanel').innerText(), /52\.00/);
    assert.equal(await page.locator('[data-act="accept"]').count(), 0);
    assert.deepEqual(errors, []);
    await page.close();
    console.log('Receipts and lock OK, size', size);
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
