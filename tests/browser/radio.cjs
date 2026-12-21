// Optional joint test. Use a sibling gujivoice checkout or set GUJIVOICE_DIR.
// node tests/browser/radio.cjs (Playwright + Chromium, no external requests)
const { chromium } = require('playwright');
const path = require('node:path');
const assert = require('node:assert/strict');
const phone = path.resolve(__dirname, '../..');
const radio = process.env.GUJIVOICE_DIR || path.resolve(phone, '../gujivoice');

function audio() {
    const samples = 3200;
    const b = Buffer.alloc(44 + samples * 2);
    b.write('RIFF'); b.writeUInt32LE(b.length - 8, 4); b.write('WAVEfmt ', 8);
    b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
    b.writeUInt32LE(8000, 24); b.writeUInt32LE(16000, 28); b.writeUInt16LE(2, 32);
    b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(samples * 2, 40);
    return b;
}

async function run(browser, width) {
    const page = await browser.newPage({ viewport: { width, height: 780 }, hasTouch: true, isMobile: true });
    page.setDefaultTimeout(5000);
    const errors = [], requests = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.route('**/*', (route) => {
        const req = route.request(), url = new URL(req.url());
        if (url.origin !== 'https://local.test') return route.abort();
        if (url.pathname === '/') return route.fulfill({
            contentType: 'text/html;charset=utf-8',
            body: '<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1">' +
                '<div id="extensions_settings2"></div><div id="chat"></div>',
        });
        if (url.pathname.startsWith('/proxy/')) {
            requests.push({ url: decodeURIComponent(url.pathname.slice(7)), body: req.postDataJSON(), headers: req.headers() });
            return route.fulfill({ contentType: 'audio/wav', body: audio() });
        }
        const match = url.pathname.match(/^\/(radio|phone)\/((?:music-server\/)?[\w-]+\.(?:css|js))$/);
        if (!match) return route.abort();
        return route.fulfill({ path: path.join(match[1] === 'radio' ? radio : phone, match[2]) });
    });
    await page.goto('https://local.test/');
    await page.evaluate(async () => {
        const { connect } = await import('/phone/index.js');
        const ctx = {
            name1: '许宁', name2: '林先生', chatId: 'night', characterId: 0,
            characters: [{ name: '林先生', avatar: 'lin.png' }], chatMetadata: {},
            extensionSettings: { gujiGramophone: { scope: 'test', enabled: true } },
            eventTypes: {}, eventSource: { on() {} }, saveSettingsDebounced() {}, getRequestHeaders: () => ({}),
            chat: [{ name: '林先生', mes: '晚上。<!--JJPHONE {"type":"voice","from":"林先生","text":"我在楼下。"}-->' }],
        };
        const getContext = () => ctx;
        const { ui, p } = connect(getContext, await (await fetch('/phone/phone.css')).text());
        Object.assign(window, { ui, p, SillyTavern: { getContext }, starts: 0 });
        const Audio = window.Audio;
        window.Audio = class extends Audio {
            constructor(src) {
                super(src);
                this.addEventListener('playing', () => window.starts++);
            }
        };
        ui.show('settings');
    });
    const locate = (selector) => page.locator('#jiji-iphone-host').locator(selector);
    const tap = (action) => locate('[data-act="' + action + '"]').first().tap();
    await tap('speech');
    assert.equal(await locate('#tts-radio').isChecked(), false);
    await locate('#tts-radio').check();
    assert.match(await locate('#tts-radio-hint').textContent(), /未连接/);
    await tap('tts-save');
    await page.evaluate(async () => {
        const prefix = 'gujiAudio.voice.test.';
        const settings = {
            dialogue: 'mimo', routes: { mimo: 'proxy', doubao: 'proxy', doubao3: 'proxy', fish: 'proxy' },
        };
        localStorage.setItem(prefix + 'settings', JSON.stringify(settings));
        localStorage.setItem(prefix + 'keys', JSON.stringify({ mimo: 'key-mi', doubao: 'key-db', doubao3: 'key-db3', fish: 'key-fish' }));
        const items = [
            { provider: 'mimo', voice: '白桦', name: '白桦', characters: '林舟、林先生' },
            { provider: 'doubao', model: 'doubao-seed-tts-3.0', voice: 'multi_male_taocheng_v3_uranus_bigtts', name: '陶诚', characters: '林先生' },
            { provider: 'fish', voice: 'test-fish-id', name: '风铃', characters: '小雨' },
        ];
        localStorage.setItem(prefix + 'cast.global', JSON.stringify({ enabled: true, items }));
        await import('/radio/index.js');
    });
    await tap('speech');
    assert.equal(await locate('#tts-radio').isChecked(), true);
    assert.match(await locate('#tts-radio-hint').textContent(), /电台音色表/);
    assert.ok(await locate('.sheetbody').evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
    await tap('tts-save');
    await page.evaluate(() => ui.go('chat', p.main));
    await tap('details');
    assert.match(await locate('[data-act="contactSpeech"]').textContent(), /电台 · 小米 MiMo · 白桦/);
    await tap('contactSpeech');
    assert.match(await locate('#tts-fields').textContent(), /白桦/);
    await tap('tts-save');
    await page.evaluate(() => ui.go('chat', p.main));
    assert.equal(requests.length, 0);
    assert.equal(await locate('.voice .unplayed').count(), 1);
    for (const n of [1, 2]) {
        await tap('play');
        await page.waitForFunction((n) => starts === n && !ui.tools.playing, n);
    }
    assert.equal(await locate('.voice .unplayed').count(), 0);
    assert.equal(requests.length, 1);
    assert.equal(requests[0].headers['api-key'], 'key-mi');
    assert.deepEqual(requests[0].body.messages, [{ role: 'assistant', content: '我在楼下。' }]);
    assert.equal(requests[0].body.audio.voice, '白桦');
    await page.evaluate(() => {
        const row = document.querySelector('#guji-gramophone').shadowRoot.querySelector('#castList select');
        row.dispatchEvent(new Event('focus'));
        row.value = 'zh_male_m191_uranus_bigtts';
        row.dispatchEvent(new Event('change'));
    });
    await tap('play');
    await page.waitForFunction(() => starts === 3 && !ui.tools.playing);
    assert.equal(requests.length, 2);
    assert.equal(requests[1].headers['x-api-key'], 'key-db');
    assert.equal(requests[1].body.req_params.speaker, 'zh_male_m191_uranus_bigtts');
    assert.equal(requests[1].body.req_params.text, '我在楼下。');
    await page.evaluate(() => {
        const model = document.querySelector('#guji-gramophone').shadowRoot.querySelector('#doubaoModel');
        model.value = 'doubao-seed-tts-3.0';
        model.dispatchEvent(new Event('change'));
    });
    await tap('play');
    await page.waitForFunction(() => starts === 4 && !ui.tools.playing);
    assert.equal(requests[2].headers['x-api-key'], 'key-db3');
    assert.equal(requests[2].body.model_id, 'doubao-seed-tts-3.0');
    assert.match(requests[2].url, /multi_male_taocheng_v3_uranus_bigtts/);
    await page.evaluate(() => {
        p.ctx().chat.push({ mes: '<!--JJPHONE {"type":"voice","from":"小雨","text":"听到了。"}-->' });
        p.sync();
        ui.go('chat', '小雨');
    });
    await tap('play');
    await page.waitForFunction(() => starts === 5 && !ui.tools.playing);
    assert.equal(requests.length, 4);
    assert.equal(requests[3].headers.authorization, 'Bearer key-fish');
    assert.equal(requests[3].headers.model, 's3-pro-free');
    assert.equal(requests[3].body.reference_id, 'test-fish-id');
    assert.equal(requests[3].body.text, '听到了。');
    assert.equal(await page.evaluate(() => GujiGramophone.getProgress().state), 'idle');
    assert.doesNotMatch(await page.evaluate(() => JSON.stringify([p.prefs, p.db])), /key-mi|key-db|key-fish|白桦|bigtts|test-fish-id/);
    await page.evaluate(() => ui.go('settings'));
    await tap('speech');
    await locate('#tts-radio').uncheck();
    await tap('tts-save');
    assert.equal(await page.evaluate(() => p.prefs.speech.followRadio), false);
    assert.deepEqual(errors, []);
    await page.close();
    console.log('Phone + radio OK', width);
}

(async () => {
    const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
    try {
        for (const width of [320, 390]) await run(browser, width);
    } finally {
        await browser.close();
    }
})().catch((e) => { console.error(e); process.exitCode = 1; });
