// CHROMIUM_PATH=/path/to/chromium node tests/browser/relations.cjs
const assert = require('node:assert/strict');
const path = require('node:path');
const { chromium } = require('playwright');

async function exercise(browser, width) {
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
    await page.evaluate(async () => {
        const { connect } = await import('/index.js');
        const c = {
            name1: '小迟', name2: '沈砚', chatId: 'A', chatMetadata: {}, chat: [],
            eventTypes: {}, eventSource: { on() {} },
            extensionSettings: { jijiIPhone: { auto: false, embeddedPhone: false, inlineSize: 1 } },
            generateQuietPrompt: async () => JSON.stringify({ messages: ['我先走了。'], friendAction: 'delete' }),
        };
        const append = (type, text) => {
            const index = c.chat.length;
            const mes = '<p>他在路口停了一下。</p><!--JJPHONE ' + JSON.stringify({ type, from: c.name2, text }) + '-->';
            c.chat.push({ name: c.name2, send_date: 's' + index, mes });
            document.getElementById('chat').insertAdjacentHTML('beforeend', '<div class="mes" mesid="' + index +
                '"><div class="mes_text">' + mes + '</div></div>');
            window.p?.sync(index, true);
        };
        append('msg', '路边那家书店还开着。');
        const { p, ui } = connect(() => c, await (await fetch('/phone.css')).text());
        p.addContact('小满');
        Object.assign(window, { ui, p, append });
        ui.show('home');
        ui.go('chat', p.main);
    });
    const root = page.locator('#jiji-iphone-host');
    const story = page.locator('[data-jiji-scene]').first();
    const act = (name, host = root) => host.locator('[data-act="' + name + '"]').first().tap();
    const take = async (name) => {
        if (process.env.PHONE_RELATIONS_PREVIEW && width === 390)
            await root.locator('.device').screenshot({ animations: 'disabled', path: path.join(process.env.PHONE_RELATIONS_PREVIEW, name + '.png') });
    };
    const confirm = async (op, host = root) => {
        await act('friend-' + op, host);
        await act('friend-confirm', host);
    };
    try {
        await act('details');
        await root.locator('[data-act="friend-delete"]').scrollIntoViewIfNeeded();
        await take('phone-friend-details');
        await act('friend-delete');
        await act('cancel', root.locator('.sheet'));
        assert.equal(await page.evaluate(() => p.canMessage(p.main)), true);
        await act('friend-block');
        await take('phone-friend-block');
        await act('friend-confirm');
        await root.locator('[data-act="blacklist"]').waitFor();
        assert.equal(await root.locator('[data-act="chat"][data-arg="沈砚"]').count(), 0);
        assert.equal(await root.locator('[data-act="chat"][data-arg="小满"]').count(), 1);
        await act('blacklist');
        await confirm('unblock');
        await root.locator('#draft').waitFor();
        await act('details');
        await confirm('delete');
        await act('removedFriends');
        await confirm('restore');
        await root.locator('#draft').waitFor();
        assert.match(await root.locator('.dialogue').innerText(), /书店还开着/);
        await root.locator('#draft').fill('再见。');
        await act('send');
        await act('send');
        await root.locator('.friend-status').waitFor();
        assert.equal(await root.locator('#draft').count(), 0);
        assert.match(await root.locator('.friend-status').innerText(), /已删除你/);
        await take('phone-friend-removed');
        await act('friend-request');
        await root.locator('#friend-note').fill('我在书店门口，能再聊聊吗？');
        await take('phone-friend-request');
        await act('friend-confirm');
        assert.match(await root.locator('.friend-status').innerText(), /等待对方验证/);
        await page.evaluate(() => append('friendAccepted'));
        await root.locator('#draft').waitFor();
        await page.evaluate(() => append('friendBlock'));
        await root.locator('.friend-status').waitFor();
        assert.match(await root.locator('.friend-status').innerText(), /对方已将你加入黑名单/);
        await page.evaluate(() => { append('msg','送不达'); append('friendUnblock'); ui.hide(); });
        await story.locator('#draft').waitFor();
        await act('details', story);
        await confirm('block', story);
        await story.locator('[data-act="blacklist"]').waitFor();
        await act('blacklist', story);
        await confirm('unblock', story);
        await story.locator('#draft').waitFor();
        assert.deepEqual(await page.evaluate(() => p.history(p.main).map(e => e.text)),
            ['路边那家书店还开着。', '再见。', '我先走了。']);
        assert.deepEqual(errors, []);
        console.log('WeChat contacts OK', width);
    } catch (error) {
        console.error(errors, await page.evaluate(() => [ui.route, ui.page.innerText, ui.sheet.innerText]));
        throw error;
    } finally {
        await page.close();
    }
}

(async () => {
    const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
    try {
        for (const width of [390, 320]) await exercise(browser, width);
    } finally {
        await browser.close();
    }
})().catch(e => { console.error(e); process.exitCode = 1; });
