// Run with Playwright and Chromium installed: node tests/browser/album.cjs
const assert = require('node:assert/strict');
const path = require('node:path');
const { readFileSync } = require('node:fs');
const { chromium } = require('playwright');

async function exercise(browser, size) {
    const page = await browser.newPage({
        viewport: { width: size ? 390 : 320, height: 800 },
        deviceScaleFactor: 2,
        hasTouch: true,
        isMobile: true,
    });
    page.setDefaultTimeout(8000);
    const files = new Map();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.route('**/*', (route) => {
        const url = new URL(route.request().url());
        if (url.origin !== 'http://local.test') return route.abort();
        const key = url.pathname;
        if (key === '/') return route.fulfill({
            contentType: 'text/html',
            body: '<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1">',
        });
        if (key === '/api/files/upload') {
            const { name, data } = route.request().postDataJSON();
            const path = '/user/files/' + name;
            files.set(path, Buffer.from(data, 'base64'));
            return route.fulfill({ json: { path } });
        }
        if (files.has(key)) return route.fulfill({ body: files.get(key), contentType: 'image/jpeg' });
        if (!/^\/(music-server\/|icons\/|social\/)?[\w-]+\.(js|css|jpg)$/.test(key)) return route.abort();
        return route.fulfill({ path: path.join(__dirname, '../..', key) });
    });
    await page.goto('http://local.test');
    await page.evaluate(async (inlineSize) => {
        const { connect } = await import('/index.js');
        const ctx = {
            name1: '小迟', name2: '沈砚', chatId: 'A', extensionSettings: {}, chatMetadata: {},
            eventTypes: {}, eventSource: { on() {} }, getRequestHeaders: () => ({}),
            chat: [{ name: '沈砚', send_date: 'today', mes:
                '开饭了。<!--JJPHONE {"type":"group","title":"吃饭群","member":true,"from":"角色","text":"来吗？"}-->' }],
        };
        const { ui, p } = connect(() => ctx, await (await fetch('/phone.css')).text());
        Object.assign(window, { ui, p, ctx });
        p.setup({ inlineSize });
        ui.show('home');
        ui.go('home');
    }, size);
    const tap = (selector) => page.locator(selector).first().tap();
    const act = (name) => tap('[data-act="' + name + '"]');
    const profile = () => page.evaluate(() => p.profile(p.main));
    const route = () => page.evaluate(() => ui.route);
    await act('album');
    assert.equal(await page.locator('.album-grid.presets button').count(), 3);
    const chooser = page.waitForEvent('filechooser');
    await act('album-add');
    const picker = await chooser;
    assert.ok(picker.isMultiple());
    await picker.setFiles(['sea', 'dog'].map((name) => path.join(__dirname, '../../social', name + '.jpg')));
    await page.locator('[data-act="album-photo"]').nth(1).waitFor();
    const [sea, dog] = [...files.keys()];
    assert.deepEqual(await page.evaluate(() => p.prefs.wallpapers), [sea, dog]);
    assert.equal(await page.evaluate(() => p.prefs.wall), 0);
    const photo = (n) => page.locator('[data-act="album-photo"]').nth(n).tap();
    await photo(0);
    await tap('[data-use="wall"]');
    assert.equal(await page.evaluate(() => p.prefs.wallpaper), sea);
    await photo(1);
    await tap('[data-use="avatar"]');
    await tap('[data-person="1"]');
    assert.equal((await profile()).avatar, dog);
    await photo(0);
    await tap('[data-use="background"]');
    await tap('[data-person="0"]');
    assert.equal((await profile()).background, sea);
    await photo(1);
    await tap('[data-use="momentCover"]');
    await tap('[data-person="1"]');
    assert.equal((await profile()).momentCover, dog);
    await act('back');
    assert.equal(await route(), 'home');
    await act('list');
    await act('discover');
    assert.equal(await page.locator('.moments-icon svg path').count(), 8);
    await act('moments');
    await act('momentCover');
    await photo(0);
    await tap('.album-apply');
    assert.equal(await route(), 'moments');
    assert.equal(await page.locator('.cover-photo').getAttribute('src'), sea);
    await act('avatar');
    await act('albumAvatar');
    await photo(1);
    await tap('.album-apply');
    assert.equal(await route(), 'moments');
    assert.equal(await page.locator('.cover .av img').getAttribute('src'), dog);
    await act('back');
    await act('people');
    await tap('[data-act="chat"] .lines');
    await act('details');
    await act('bg');
    await act('album-reset');
    assert.equal(await route(), 'details');
    assert.equal((await profile()).background, undefined);
    await act('bg');
    await photo(0);
    await tap('.album-apply');
    await act('back');
    assert.equal(await route(), 'chat');
    assert.ok((await page.locator('.dialogue.has-bg').getAttribute('style')).includes(sea));
    await act('back');
    await act('list');
    await act('groupThread');
    await act('groupBg');
    await photo(1);
    await tap('.album-apply');
    assert.equal(await route(), 'groupThread');
    assert.ok((await page.locator('.group-messages.has-bg').getAttribute('style')).includes(dog));
    await act('home');
    await act('album');
    await photo(1);
    await tap('.album-delete');
    await tap('.album-apply.danger');
    await tap('[data-act="album-preset"][data-arg="2"]');
    assert.equal(await page.evaluate(() => p.prefs.wall), 2);
    await act('album-preset');
    assert.equal(await page.evaluate(() => p.prefs.wall), 0);
    assert.deepEqual(await page.evaluate(() => p.prefs.wallpapers), [sea]);
    assert.equal((await profile()).avatar, dog);
    assert.equal(files.size, 2);
    // A damaged image must not block the next photo or change the wallpaper.
    const upload = page.locator('#choose-file');
    const again = page.waitForEvent('filechooser');
    await act('album-add');
    const picker2 = await again;
    const good = readFileSync(path.join(__dirname, '../../social/night.jpg'));
    await picker2.setFiles([
        { name: 'bad.jpg', mimeType: 'image/jpeg', buffer: Buffer.from('damaged') },
        { name: 'night.jpg', mimeType: 'image/jpeg', buffer: good },
    ]);
    await page.locator('[data-act="album-photo"]').nth(1).waitFor();
    assert.equal(files.size, 3);
    assert.equal(await page.evaluate(() => p.prefs.wall), 0);
    assert.ok((await page.locator('.toast').textContent()).includes('1 张失败'));
    // Switching before the file chooser returns must invalidate the selection.
    const pending = page.waitForEvent('filechooser');
    await act('album-add');
    const picker3 = await pending;
    await page.evaluate(() => {
        ctx.chatId = 'B';
        ctx.chatMetadata = {};
        p.attach();
    });
    await picker3.setFiles(path.join(__dirname, '../../social/dog.jpg'));
    assert.equal(await upload.evaluate((el) => el.value), '');
    assert.equal(await page.evaluate(() => p.prefs.wallpapers.length), 2);
    assert.equal(files.size, 3);
    assert.deepEqual(await profile(), {});
    assert.deepEqual(errors, []);
    await page.close();
    console.log('Album OK, size', size);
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
