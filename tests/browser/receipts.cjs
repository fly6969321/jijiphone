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
            body: '<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><textarea id="send_textarea"></textarea><button id="send_but">发送正文</button>',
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
        const bus = {};
        const ctx = {
            name1: '小迟', name2: '沈砚', chatId: 'A', extensionSettings: {}, chatMetadata: {},
            eventTypes: new Proxy({}, { get: (_, k) => k }), eventSource: { on: (k, fn) => { bus[k] = fn; } }, getRequestHeaders: () => ({}),
            chat: [{ name: '沈砚', send_date: 'today', mes: '晚上。<!--JJPHONE ' + JSON.stringify(events) + '-->' }],
        };
        const { ui, p } = connect(() => ctx, await (await fetch('/phone.css')).text());
        Object.assign(window, { ui, p, calls: [] });
        ctx.generate = async (type) => {
            bus.GENERATION_STARTED(type);
            const field = document.getElementById('send_textarea');
            ctx.chat.push({ name: ctx.name1, is_user: true, mes: field.value, send_date: 'next' });
            field.value = '';
            bus.MESSAGE_SENT(ctx.chat.length - 1);
            const copy = structuredClone(ctx.chat);
            p.intercept(copy, 8192, type);
            calls.push([type, ctx.chat.at(-1).mes, copy.at(-1).mes]);
            ctx.chat.push({ name: ctx.name2, mes: '他收起手机。<!--JJPHONE {"type":"msg","text":"好，早点休息。"}-->', send_date: 'reply' });
            bus.MESSAGE_RECEIVED(ctx.chat.length - 1);
            bus.GENERATION_ENDED();
        };
        document.getElementById('send_but').onclick = () => ctx.generate('normal');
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
    await page.evaluate(() => {
        ui.dismiss();
        const ctx = p.ctx();
        ctx.chat = [{
            name: p.main, send_date: 'later',
            mes: '他的手机弹出好友通过与一笔五十元的转账提示。你走下车。对话框里躺着橙色的转账气泡。' +
                '他没有退还，把那笔车费收进了账。' +
                '<!--JJPHONE [{"type":"msg","from":"角色","text":"到了吗"},{"type":"msg","from":"角色","text":"注意安全"}]-->',
        }];
        p.sync();
        ui.go('chat', p.main);
    });
    assert.match(await page.locator('.dialogue').innerText(), /你已添加了沈砚[^]*50\.00[^]*已收款[^]*到了吗[^]*注意安全/);
    assert.equal(await page.locator('.brow.out .payment.transfer').count(), 1);
    assert.equal(await receipt.count(), 1);
    for (const selector of ['.brow.out .payment.transfer', '.cash-receipt']) {
        await tap(selector);
        assert.match(await page.locator('.cashpanel').innerText(), /转账给 沈砚[^]*50\.00[^]*对方已收款/);
        assert.equal(await page.locator('[data-act="accept"], [data-act="refund"]').count(), 0);
        await page.evaluate(() => ui.dismiss());
    }
    await page.evaluate(() => ui.go('bills'));
    assert.equal(await page.locator('.wallet-bill.out').count(), 1);
    await tap('.wallet-bill.out');
    assert.match(await page.locator('.cashpanel').innerText(), /转账给 沈砚[^]*50\.00/);
    await page.evaluate(() => ui.go('chat', p.main));
    await page.locator('#draft').fill('已经到了。');
    await tap('.send');
    await page.locator('.send.confirm').waitFor();
    assert.equal(await page.evaluate(() => calls.length), 0);
    await page.evaluate(() => ui.hide());
    await page.locator('#send_textarea').fill('我转身走进大堂。');
    await tap('#send_but');
    await page.evaluate(() => { ui.show(); ui.go('chat', p.main); });
    await page.locator('.dialogue').getByText('好，早点休息。').waitFor();
    const sent = await page.evaluate(() => calls);
    assert.equal(sent.length, 1);
    assert.deepEqual(sent[0].slice(0, 2), ['normal', '我转身走进大堂。']);
    assert.match(sent[0][2], /走进大堂[^]*微信私聊 小迟 → 沈砚 "已经到了。"/);
    assert.doesNotMatch(await page.locator('.dialogue').innerText(), /走进大堂/);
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
