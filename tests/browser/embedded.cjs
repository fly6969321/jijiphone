// Optional mobile regression test. Run with Playwright and Chromium installed:
// node tests/browser/embedded.cjs
const assert = require('node:assert/strict');
const path = require('node:path');
const { chromium } = require('playwright');

async function exercise(browser) {
    const page = await browser.newPage({
        viewport: { width: 390, height: 844 },
        hasTouch: true,
        isMobile: true,
    });
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    // Run the real plugin against a deterministic SillyTavern chat and event bus.
    await page.route('**/*', (route) => {
        const url = new URL(route.request().url());
        if (url.origin !== 'http://local.test') return route.abort();
        if (url.pathname === '/')
            return route.fulfill({
                contentType: 'text/html',
                body: `
        <!doctype html><meta name="viewport" content="width=device-width,initial-scale=1">
        <link rel="stylesheet" href="/entry.css"><style>
          body{margin:0;font:16px/1.8 sans-serif}
          #chat{margin-top:36px;height:calc(100dvh - 116px);overflow:auto;display:flex;
                flex-direction:column;gap:12px;padding:12px 10px;box-sizing:border-box;scroll-behavior:smooth}
          .mes{flex:none;display:flex;gap:8px;padding:16px;align-items:flex-start}
          .avatar{width:36px;height:36px;flex:none}
          .mes_block{min-width:0;flex:1;overflow:hidden}
          #sheld{position:relative;z-index:30}
          #top-settings-holder{position:fixed;top:0;left:0;z-index:3005}
          .drawer-content{display:none}
          .drawer-content.openDrawer{display:block;height:100dvh;width:100vw;background:#fffa}
        </style><div id="top-settings-holder"></div><div id="sheld"><div id="chat"></div></div><textarea id="send_textarea"></textarea>`,
            });
        if (!/^\/(music-server\/)?[\w-]+\.(js|css)$/.test(url.pathname)) return route.abort();
        return route.fulfill({ path: path.join(__dirname, '../..', url.pathname) });
    });
    await page.goto('http://local.test/');
    await page.evaluate(async () => {
        const { connect } = await import('/index.js');
        window.events = {};
        const ctx = (window.ctx = {
            name1: '小迟',
            name2: '沈砚',
            chatId: 'A',
            extensionSettings: {},
            chatMetadata: {},
            chat: [],
            eventTypes: new Proxy({}, { get: (_, key) => key }),
            eventSource: { on: (name, callback) => (events[name] = callback) },
        });
        window.nextFrame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
        window.add = (mes) => {
            const i = ctx.chat.length;
            ctx.chat.push({ name: ctx.name2, mes, send_date: 't' + i });
            const node = document.createElement('div');
            node.className = 'mes';
            node.setAttribute('mesid', i);
            node.innerHTML =
                '<div class="avatar"></div><div class="mes_block"><div class="name">沈砚</div><div class="mes_text"></div></div>';
            node.querySelector('.mes_text').textContent = mes;
            chat.appendChild(node);
            return i;
        };
        add('之前的故事。'.repeat(200));
        add('走出面包店，雨还在下。'.repeat(80));
        chat.lastElementChild
            .querySelector('.mes_text')
            .insertAdjacentHTML('beforeend', '<details><summary>查看图片</summary></details>');
        const { ui, p } = connect(() => ctx, await (await fetch('/phone.css')).text());
        Object.assign(window, { ui, p });
        p.setup({ autoSocial: false, showText: true });
        for (let i = 0; i < 60; i++)
            p.record([
                { id: 'old' + i, kind: 'msg', owner: p.me, to: p.me, from: p.main, text: '以前的微信' + i },
            ]);
        ui.show('settings');
        window.stats = () => {
            const list = ui.$('.dialogue'),
                rect = ui.device.getBoundingClientRect();
            return {
                top: rect.top,
                bottom: rect.bottom,
                height: rect.height,
                width: rect.width,
                y: list?.scrollTop,
                gap: list?.scrollHeight - list?.clientHeight - list?.scrollTop,
                index: ui.inline.index,
                scene: ui.scene,
                draft: ui.$('#draft')?.value,
                who: ui.who,
            };
        };
    });
    const state = () => page.evaluate(() => stats());
    const click = (act) =>
        page
            .locator('[data-act="' + act + '"]')
            .first()
            .tap();
    await click('phoneLayout');
    const dock = page.getByRole('switch', { name: /悬浮标闲置半隐藏/ });
    const saveLayout = page.locator('.layout-sheet .done');
    assert.equal(await dock.getAttribute('aria-checked'), 'true');
    await dock.tap();
    await page.locator('.layout-sheet [data-act="cancel"]').tap();
    await click('phoneLayout');
    assert.equal(await dock.getAttribute('aria-checked'), 'true');
    await page.locator('.layout-options').first().getByText('正文嵌入').tap();
    await saveLayout.tap();
    await page.evaluate(() => ui.go('chat', p.main));
    const start = await state();
    assert.equal(start.width, 335);
    assert.equal(start.height, 430);
    assert.ok(await page.evaluate(() => ui.inline.slot.nextElementSibling?.matches('details')));
    await page.locator('#draft').tap();
    await page.locator('#draft').fill('还没有写完');
    await page.setViewportSize({ width: 390, height: 504 });
    await page.evaluate(() => nextFrame());
    assert.ok((await state()).bottom <= (await page.evaluate(() => chat.getBoundingClientRect().bottom)));
    await page.setViewportSize({ width: 390, height: 844 });
    await page.evaluate(() => nextFrame());
    assert.ok(Math.abs((await state()).top - start.top) < 2);
    await page.locator('.phone-zoom').tap();
    await page.locator('.phone-zoom').tap();

    // Opening even a translucent host drawer must hide the whole device.
    const panels = await page.evaluate(async () => {
        const holder = document.querySelector('#top-settings-holder');
        const field = ui.$('#draft');
        const checks = [];
        for (const id of ['right-nav-panel', 'WorldInfo', 'user-settings-block']) {
            const panel = document.createElement('div');
            panel.id = id;
            panel.className = 'drawer-content openDrawer';
            holder.append(panel);
            await nextFrame();
            const cover = document.elementFromPoint(185, 530) === panel;
            const hidden = getComputedStyle(ui.device).visibility === 'hidden';
            panel.classList.replace('openDrawer', 'closedDrawer');
            await nextFrame();
            checks.push([
                cover,
                hidden,
                getComputedStyle(ui.device).visibility,
                field === ui.$('#draft'),
                stats().draft,
            ]);
            panel.remove();
        }
        return checks;
    });
    for (const check of panels) assert.deepEqual(check, [true, true, 'visible', true, '还没有写完']);
    // A slow scroll listener should not make the device trail its slot.
    // Suppress scroll events on engines that can drive the surface directly.
    const drift = await page.evaluate(async () => {
        await nextFrame();
        chat.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
        const initial = chat.scrollTop;
        const mute = (e) => e.stopImmediatePropagation();
        if (typeof ScrollTimeline === 'function' && CSS.supports('animation-range-end', '1px'))
            chat.addEventListener('scroll', mute, true);
        const delta = [];
        for (const distance of [32, 84, 135, 95, 62, 21, 0]) {
            chat.scrollTo({ top: initial - distance, behavior: 'instant' });
            await nextFrame();
            const slot = ui.inline.slot.getBoundingClientRect();
            delta.push([initial - chat.scrollTop, stats().top - slot.top - 10]);
        }
        chat.removeEventListener('scroll', mute, true);
        return delta;
    });
    assert.ok(drift.some(([distance]) => distance > 120));
    assert.ok(
        drift.every(([, d]) => Math.abs(d) < 1),
        JSON.stringify(drift),
    );

    const offsets = await page.evaluate(async () => {
        window.draft = ui.$('#draft');
        window.focuses = 0;
        document.addEventListener('focusin', () => focuses++);
        ui.$('.dialogue').scrollTop = 475;
        const before = stats().top;
        const offsets = [];
        for (let n = 0; n < 20; n++) {
            events.GENERATION_STARTED('normal', {}, false);
            if (n === 1)
                document.body.dispatchEvent(
                    new KeyboardEvent('keydown', { key: 'Unidentified', bubbles: true }),
                );
            if (n === 2)
                document
                    .querySelector('#send_textarea')
                    .dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
            if (n === 19) {
                // Real touch input releases snap while a server reply is pending.
                chat.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
                chat.scrollTo({ top: chat.scrollTop - 32, behavior: 'instant' });
                await nextFrame();
            }
            const i = add('第' + n + '段。' + '干燥的梧桐叶被风吹起。'.repeat(100));
            events.MESSAGE_RECEIVED(i);
            if (n === 19) {
                chat.lastElementChild.style.paddingTop = '128px';
                chat.lastElementChild.querySelector('.name').style.height = '190px';
            }
            if (n === 3) chat.innerHTML = chat.innerHTML;
            if (n === 5) {
                const old = chat.querySelector('[mesid="1"] .mes_text');
                old.innerHTML = '<p>' + ctx.chat[1].mes + '</p><details><summary>图片</summary></details>';
            }
            if (n === 8) {
                const img = document.createElement('img');
                chat.firstElementChild.querySelector('.mes_text').prepend(img);
                img.src =
                    'data:image/svg+xml,' +
                    encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="80" height="410"/>');
                await img.decode();
            }
            events.CHARACTER_MESSAGE_RENDERED(i);
            events.GENERATION_ENDED(i + 1);
            requestAnimationFrame(() => (chat.scrollTop = chat.scrollHeight));
            await nextFrame();
            offsets.push(stats().top - before - (n === 19 ? 32 : 0));
        }
        await new Promise((r) => setTimeout(r, 950));
        chat.scrollTop = chat.scrollHeight;
        await nextFrame();
        offsets.push(stats().top - before - 32);
        return offsets;
    });
    assert.ok(
        offsets.every((d) => Math.abs(d) < 2),
        JSON.stringify(offsets),
    );
    const before = await state();
    assert.equal(before.index, 1);
    assert.equal(before.scene, ('第19段。' + '干燥的梧桐叶被风吹起。'.repeat(100)).slice(0,100));
    assert.equal(before.y, 475);
    assert.ok(await page.evaluate(() => draft === ui.$('#draft') && focuses === 0));
    await click('story');
    await page.evaluate(async () => {
        chat.firstElementChild.style.height = '500px';
        chat.innerHTML = chat.innerHTML;
        chat.scrollTop = chat.scrollHeight;
        await nextFrame();
    });
    const after = await state();
    assert.equal(after.index, 21);
    assert.equal(after.y, 475);
    assert.equal(after.scene, '');
    assert.equal(after.draft, '还没有写完');
    assert.equal(after.who, '沈砚');
    const avatar = () =>
        page.evaluate(
            () =>
                chat.querySelector('[mesid="21"] .avatar').getBoundingClientRect().top -
                chat.getBoundingClientRect().top,
        );
    assert.ok(Math.abs((await avatar()) - 8) < 2);
    const header = await page.evaluate(() => {
        const floor = chat.querySelector('[mesid="21"]');
        const top = chat.getBoundingClientRect().top;
        return ['.avatar', '.name', '.mes_text'].map((selector) => {
            const rect = floor.querySelector(selector).getBoundingClientRect();
            return [rect.top - top, rect.bottom - top];
        });
    });
    assert.ok(header[0][0] >= 0 && header[0][1] < 60);
    assert.ok(header[1][0] >= 0 && header[1][0] < 20 && header[1][1] <= header[2][0]);
    assert.ok(header[2][0] >= 190);
    const cdp = await page.context().newCDPSession(page);
    for (const [type, y] of [
        ['touchStart', 580],
        ['touchMove', 520],
        ['touchMove', 410],
        ['touchMove', 270],
        ['touchEnd', 0],
    ]) {
        await cdp.send('Input.dispatchTouchEvent', { type, touchPoints: y ? [{ x: 142, y }] : [] });
        await page.waitForTimeout(50);
    }
    assert.ok((await avatar()) < -100);
    await page.evaluate(async () => {
        chat.scrollTo({ top: chat.scrollHeight, behavior: 'instant' });
        await nextFrame();
        ui.$('.dialogue').scrollTop = ui.$('.dialogue').scrollHeight;
        ui.notify('busy', p.main);
        const i = add('雨停了。');
        events.MESSAGE_RECEIVED(i);
        ui.notify('idle', p.main);
    });
    await page.setViewportSize({ width: 390, height: 520 });
    await page.evaluate(() => nextFrame());
    await click('story');
    await page.setViewportSize({ width: 390, height: 844 });
    await page.evaluate(() => nextFrame());
    const last = await state();
    assert.equal(last.index, 22);
    assert.ok(last.gap < 2);
    assert.ok(
        Math.abs(
            (await page.evaluate(
                () => chat.lastElementChild.getBoundingClientRect().top - chat.getBoundingClientRect().top,
            )) - 8,
        ) < 2,
    );
    await page.mouse.move(160, 80);
    await page.mouse.wheel(0, -150);
    await page.waitForTimeout(200);
    assert.ok(
        await page.evaluate(
            () => chat.lastElementChild.getBoundingClientRect().top - chat.getBoundingClientRect().top > 100,
        ),
    );
    // Exercise both orders of the host's DOM removal and data notification.
    const deletion = await page.evaluate(async () => {
        ui.$('.dialogue').scrollTop = 475;
        const snapshots = [];
        for (const order of ['same', 'dom', 'data']) {
            const old = chat.lastElementChild;
            if (order !== 'data') old.remove();
            if (order === 'dom') await nextFrame();
            ctx.chat.pop();
            events.MESSAGE_DELETED(ctx.chat.length);
            if (order === 'data') {
                await nextFrame();
                old.remove();
            }
            await nextFrame();
            await nextFrame();
            snapshots.push({
                ...stats(),
                active: ui.host.hasAttribute('data-embedded'),
                floor: ui.inline.slot.closest('.mes')?.getAttribute('mesid'),
                count: chat.querySelectorAll('[data-jjphone-slot]').length,
                sameDraft: draft === ui.$('#draft'),
            });
        }
        return snapshots;
    });
    for (const [i, snapshot] of deletion.entries()) {
        assert.ok(snapshot.active && snapshot.sameDraft);
        assert.equal(snapshot.floor, String(21 - i));
        assert.equal(snapshot.count, 1);
        assert.equal(snapshot.y, 475);
        assert.equal(snapshot.draft, '还没有写完');
        assert.equal(snapshot.who, '沈砚');
    }

    const recovery = await page.evaluate(async () => {
        ctx.chat.length = 0;
        chat.replaceChildren();
        events.MESSAGE_DELETED(0);
        await nextFrame();
        const saved = p.prefs.embeddedPhone;
        const i = add('新的第一楼。'.repeat(60));
        events.MESSAGE_RECEIVED(i);
        await nextFrame();
        await nextFrame();
        return [
            saved,
            ui.inline.active,
            ui.inline.index,
            chat.querySelectorAll('[data-jjphone-slot]').length,
            stats().draft,
            ui.route,
        ];
    });
    assert.deepEqual(recovery, [true, true, 0, 1, '还没有写完', 'chat']);
    // A status extension may render next to .mes_text, inside it, or in
    // a shared theme wrapper, before or after the host finishes a swipe.
    const placement = await page.evaluate(async () => {
        const body = ui.inline.body;
        const slot = ui.inline.slot;
        const saved = ctx.chat[0].mes;
        const panel = document.createElement('section');
        panel.className = 'status-bar';
        panel.innerHTML = '<main>时间 23:28</main>';
        const checks = [];
        async function check(label) {
            await nextFrame();
            const rect = slot.getBoundingClientRect();
            checks.push([
                label,
                slot.nextElementSibling === panel,
                rect.bottom <= panel.getBoundingClientRect().top + 1,
                Math.abs(stats().top - rect.top - 10) < 1,
                chat.querySelectorAll('[data-jjphone-slot]').length === 1,
            ]);
        }
        body.after(panel);
        await check('late sibling');
        body.append(panel);
        await check('nested main');
        ctx.chat[0].mes = '<content>走吧。</content>\n<StatusPlaceHolderImpl/>';
        body.innerHTML = '<main><p>走吧。</p></main>';
        panel.className = 'moon';
        panel.innerHTML = '<p>浮生若梦</p><p>她心情很好。</p>';
        body.firstElementChild.append(panel);
        events.MESSAGE_SWIPED(0);
        await check('swipe');
        body.innerHTML = '<p>她撑伞走远了。</p>';
        panel.innerHTML = '<p>雨还在下。</p>';
        body.append(panel);
        await nextFrame();
        ctx.chat[0].mes = '<content>她撑伞走远了。</content>';
        events.CHARACTER_MESSAGE_RENDERED(0);
        await check('late source');
        ctx.chat[0].mes = saved;
        body.textContent = saved;
        await nextFrame();
        return checks;
    });
    for (const [label, ...checks] of placement) assert.deepEqual(checks, [true, true, true, true], label);
    assert.equal((await state()).draft, '还没有写完');
    const icon = await page.locator('.launcher').boundingBox();
    assert.deepEqual([icon.width, icon.height], [38, 38]);
    await click('open');
    assert.ok(
        await page.evaluate(
            () =>
                ui.device.hidden &&
                !Object.hasOwn(chat, 'scrollTop') &&
                !chat.querySelector('[data-jjphone-slot]') &&
                getComputedStyle(chat).scrollSnapType === 'none' &&
                getComputedStyle(chat).scrollBehavior === 'smooth' &&
                !chat.querySelector('.mes[style*="scroll-margin"]'),
        ),
    );
    assert.equal(await page.evaluate(() => ui.surface.getAnimations().length), 0);
    // Drag to the bottom right, then restore the saved position on a narrower screen.
    const launcher = page.locator('.launcher');
    const closed = await launcher.boundingBox();
    assert.deepEqual([closed.width, closed.height], [38, 38]);
    await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchStart', touchPoints: [{ x: closed.x + 19, y: closed.y + 19 }],
    });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 389, y: 843 }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await page.evaluate(() => nextFrame());
    assert.deepEqual(await launcher.boundingBox(), { x: 346, y: 796, width: 38, height: 38 });
    await page.setViewportSize({ width: 320, height: 640 });
    await page.evaluate(() => ui.updateLauncher());
    const moved = await launcher.boundingBox();
    assert.ok(moved.x + moved.width <= 315 && moved.y + moved.height <= 631);
    assert.ok(await page.evaluate(() => ui.device.hidden && !!p.prefs.position));
    const savedPosition = await page.evaluate(() => p.prefs.position);
    const waitForDock = () => page.waitForFunction(
        () => ui.launcher.getBoundingClientRect().left === innerWidth - 19,
        null, { timeout: 5000 },
    );
    await waitForDock();
    await page.evaluate(() => ui.updateLauncher());
    const tucked = await launcher.boundingBox();
    assert.equal(tucked.y, moved.y);
    assert.equal(tucked.x, 301);
    assert.deepEqual(await page.evaluate(() => p.prefs.position), savedPosition);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 320);
    await page.touchscreen.tap(310, tucked.y + 19);
    assert.ok(await page.evaluate(() => !ui.device.hidden && ui.inline.active));
    await click('open');
    assert.ok(await page.evaluate(() => ui.device.hidden));
    await waitForDock();
    await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchStart', touchPoints: [{ x: 310, y: tucked.y + 19 }],
    });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 120, y: 275 }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await page.evaluate(() => nextFrame());
    const dragged = await launcher.boundingBox();
    assert.ok(Math.abs(dragged.x - 111) < 1 && Math.abs(dragged.y - 256) < 1, JSON.stringify(dragged));
    assert.ok(await page.evaluate(() => ui.device.hidden));
    // Only the launcher changes. Do not remount on the latest reply.
    await page.evaluate(() => {
        ui.show('settings');
        add('新回复。');
    });
    await waitForDock();
    await click('phoneLayout');
    await dock.tap();
    await saveLayout.tap();
    assert.equal(await page.evaluate(() => ui.inline.index), 0);
    assert.equal(await page.evaluate(() => ctx.extensionSettings.jijiIPhone.autoDockLauncher), false);
    assert.deepEqual(await launcher.boundingBox(), dragged);
    await page.evaluate(() => {
        ui.hide();
        ctx.extensionSettings = structuredClone(ctx.extensionSettings);
        p.attach();
    });
    await page.waitForTimeout(3350);
    assert.deepEqual(await launcher.boundingBox(), dragged);
    await page.evaluate(() => ui.show('settings'));
    await click('phoneLayout');
    assert.equal(await dock.getAttribute('aria-checked'), 'false');
    await dock.tap();
    await saveLayout.tap();
    assert.equal(await page.evaluate(() => p.prefs.autoDockLauncher), true);
    await waitForDock();
    await page.evaluate(() => ui.hide());
    // A legacy screen can be a text node, custom element, or stripped down to a paragraph.
    const screens = await page.evaluate(() => {
        const tag = '<forum>[Title|渡轮检修][OP|旅人][Text|临时改道]</forum>';
        const floor = add('出发。' + tag + '到站。');
        const body = chat.lastElementChild.querySelector('.mes_text');
        events.MESSAGE_RECEIVED(floor);
        const plain = body.innerText;
        body.innerHTML = '出发。' + tag + '到站。';
        events.CHARACTER_MESSAGE_RENDERED(floor);
        const html = body.innerText;
        body.innerHTML = '<p>出发。</p><p>[Title|渡轮检修][OP|旅人][Text|临时改道]</p><p>到站。</p>';
        events.CHARACTER_MESSAGE_RENDERED(floor);
        const formatted = body.innerText.replace(/\s+/g, '');
        const kept = ctx.chat[floor].mes.includes(tag);
        const title = p.timeline.screens[0]?.title;
        p.enable(false);
        const restored = body.innerText.includes('渡轮检修');
        p.enable(true);
        return { plain, html, formatted, kept, title, restored };
    });
    assert.deepEqual(screens, {
        plain: '出发。到站。',
        html: '出发。到站。',
        formatted: '出发。到站。',
        kept: true,
        title: '渡轮检修',
        restored: true,
    });
    assert.deepEqual(errors, []);
    console.log('Embedded phone OK. Maximum drift', Math.max(...offsets.map(Math.abs)), 'px');
}

(async () => {
    const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
    try {
        await exercise(browser);
    } finally {
        await browser.close();
    }
})().catch((error) => {
    console.error(error);
    process.exitCode = 1;
});
