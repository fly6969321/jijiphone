import test from 'node:test';
import assert from 'node:assert/strict';
import { prepareImage, visionInput } from '../attachments.js';
import { cardHtml } from '../chat-view.js';
import { watchChatImages } from '../photos.js';

function mockCanvas(t, encode) {
    const canvases = [];
    globalThis.Image = class {
        naturalWidth = 2400;
        naturalHeight = 1600;
        width = 2400;
        height = 1600;
        set src(_) {
            this.onload();
        }
    };
    globalThis.document = {
        createElement(type) {
            assert.equal(type, 'canvas');
            const canvas = {
                getContext: () => ({ fillRect() {}, drawImage() {} }),
                toBlob(done, mime, quality) {
                    done(encode(mime, quality, this.width, this.height));
                },
                toDataURL: () => 'data:image/jpeg;base64,QQ==',
            };
            canvases.push(canvas);
            return canvas;
        },
    };
    t.after(() => {
        delete globalThis.Image;
        delete globalThis.document;
    });
    return canvases;
}
const jpeg = new Blob(['input'], { type: 'image/jpeg' });
test('照片维持长边 1440，WebP 至少节省一成时才替换 JPEG，编码完成释放画布', async (t) => {
    let webp = 900;
    const canvases = mockCanvas(t, (type, quality, w, h) => {
        assert.deepEqual([w, h], [1440, 960]);
        assert.ok(quality >= 0.85);
        return { type, size: type === 'image/webp' ? webp : 1000 };
    });
    assert.equal((await prepareImage(jpeg, 'photo')).type, 'image/webp');
    for (webp of [901, 2000, 0]) assert.equal((await prepareImage(jpeg, 'photo')).type, 'image/jpeg');
    assert.ok(canvases.every((c) => !c.width && !c.height));
});

test('头像、壁纸、表情保持原格式和尺寸，动图原样保留', async (t) => {
    const encodes = [];
    mockCanvas(t, (type, _, w, h) => {
        encodes.push([type, w, h]);
        return { type, size: 100 };
    });
    for (const mode of ['avatar', 'wallpaper', 'sticker']) await prepareImage(jpeg, mode);
    const gif = new Blob(['animated'], { type: 'image/gif' });
    assert.equal(await prepareImage(gif, 'sticker'), gif);
    assert.deepEqual(encodes, [
        ['image/jpeg', 360, 360],
        ['image/jpeg', 1920, 1280],
        ['image/png', 480, 320],
    ]);
});

test('WebP 编码失败或浏览器回退到 PNG 时仍能发送 JPEG，多图视觉拼接后释放画布', async (t) => {
    let tries = 0;
    const canvases = mockCanvas(t, (type) => {
        if (type === 'image/jpeg') return { type, size: 1000 };
        if (++tries === 1) throw Error('unsupported');
        if (tries === 2) return null;
        return { type: 'image/png', size: 200 };
    });
    for (let i = 0; i < 4; i++) assert.equal((await prepareImage(jpeg, 'photo')).type, 'image/jpeg');
    assert.equal(tries, 3);
    const items = ['a.webp', 'b.jpg'].map((name) => ({
        format: 'photo',
        vision: true,
        media: '/user/files/jjphone-' + name,
    }));
    assert.equal(await visionInput(items.slice(0, 1)), items[0].media);
    assert.match(await visionInput(items), /^data:image\/jpeg;/);
    assert.ok(canvases.every((c) => !c.width && !c.height));
});

test('微信照片和自定义表情接近视口才加载，远离后保留尺寸，返回时恢复', (t) => {
    for (const format of ['photo', 'sticker']) {
        const html = cardHtml({ format, media: '/user/files/jjphone-a.webp' }, 'i', {});
        assert.match(html, /data-chat-src="\/user\/files\/jjphone-a.webp"/);
        assert.doesNotMatch(html, /\ssrc="/);
    }
    const src = '/user/files/jjphone-a.webp';
    const img = {
        dataset: { chatSrc: src },
        style: {},
        naturalWidth: 800,
        naturalHeight: 1600,
        parentElement: { classList: { contains: () => false } },
        removeAttribute(key) {
            delete this[key];
        },
    };
    let load, notify;
    const main = {
        isConnected: true,
        querySelectorAll: () => [img],
        addEventListener(event, fn) {
            if (event === 'load') load = fn;
        },
    };
    globalThis.IntersectionObserver = class {
        constructor(cb, { root }) {
            assert.equal(root, main);
            notify = (isIntersecting) => cb([{ target: img, isIntersecting }]);
        }
        observe(el) {
            assert.equal(el, img);
        }
    };
    t.after(() => delete globalThis.IntersectionObserver);
    const sizes = new Map();
    watchChatImages(main, sizes);
    assert.equal(img.src, undefined);
    notify(true);
    assert.equal(img.src, src);
    load({ target: img });
    notify(false);
    assert.equal(img.src, undefined);
    assert.equal(img.style.width, '110px');
    assert.deepEqual(sizes.get(src), [800, 1600]);
    notify(true);
    assert.equal(img.src, src);
    notify(false);
    main.isConnected = false;
    notify(true);
    assert.equal(img.src, undefined);
    delete globalThis.IntersectionObserver;
    main.isConnected = true;
    watchChatImages(main, sizes);
    assert.equal(img.loading, 'lazy');
    assert.equal(img.src, src);
});
