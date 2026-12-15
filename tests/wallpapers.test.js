import test from 'node:test';
import assert from 'node:assert/strict';
import { Phone } from '../phone.js';
import { wallpaperAlbum, applyWallpaper, removeWallpaper } from '../wallpapers.js';

const home = '/user/files/jjphone-home.jpg';
const beach = '/user/files/jjphone-beach.png';
const snow = '/user/files/jjphone-snow.webp';
function open(extensionSettings = {}) {
    const ctx = {
        name1: '小迟',
        name2: '沈砚',
        chatId: 'first',
        chat: [],
        extensionSettings,
        chatMetadata: {},
    };
    const p = new Phone(() => ctx);
    return { p, ctx };
}

test('旧版的手机壁纸和自己的聊天背景自动收进相册，去重并排除无效路径和其他机主的照片', () => {
    const { p, ctx } = open();
    p.setup({ wallpaper: home, wall: 1 });
    p.profile(p.main, true).background = beach;
    p.profile('小乔', true).background = beach;
    p.db.profiles.push({ owner: '其他机主', name: '别的对话', background: snow });
    p.profile('其他人', true).background = 'https://example.org/chat.jpg';
    p.prefs.wallpapers = [null, 'data:image/png;base64,abc', '/user/files/jjphone-sound.mp3', home, home];
    let saves = 0;
    ctx.saveSettingsDebounced = () => saves++;
    assert.deepEqual(wallpaperAlbum(p), [home, beach]);
    assert.deepEqual(wallpaperAlbum(p), [home, beach]);
    assert.equal(saves, 1);
    assert.equal(p.prefs.wall, 1);
    assert.equal(p.profile(p.main).background, beach);
});

test('所有聊天共用相册，手机壁纸与每个对话可分别设置、单独恢复，重新打开仍能选择', () => {
    const { p, ctx } = open();
    p.setup({ wallpapers: [home, beach, snow] });
    applyWallpaper(p, '', home);
    applyWallpaper(p, p.main, beach);
    applyWallpaper(p, '小乔', snow);
    const { p: other } = open(JSON.parse(JSON.stringify(ctx.extensionSettings)));
    assert.deepEqual(wallpaperAlbum(other), [home, beach, snow]);
    assert.equal(other.prefs.wallpaper, home);
    assert.equal(other.prefs.wall, 'custom');
    assert.equal(other.profile(p.main).background, undefined);
    const next = new Phone(() => ctx);
    assert.equal(next.profile(p.main).background, beach);
    applyWallpaper(next, p.main, '');
    assert.equal(next.profile(p.main).background, undefined);
    assert.equal(next.profile('小乔').background, snow);
    assert.equal(next.prefs.wallpaper, home);
    applyWallpaper(next, '', '');
    assert.equal(next.prefs.wall, 0);
    assert.deepEqual(wallpaperAlbum(next), [home, beach, snow]);
    assert.equal(next.profile('小乔').background, snow);
});

test('移出相册只移除共享选项，不清除正在用的背景，也不会从另一张卡自动加回来', () => {
    const { p, ctx } = open();
    p.setup({ wallpaper: home, wall: 'custom' });
    p.profile(p.main, true).background = beach;
    removeWallpaper(p, beach);
    removeWallpaper(p, home);
    assert.deepEqual(wallpaperAlbum(p), []);
    assert.equal(p.profile(p.main).background, beach);
    assert.equal(p.prefs.wallpaper, home);
    const { p: other } = open(ctx.extensionSettings);
    other.profile('朋友', true).background = beach;
    other.profile('小乔', true).background = snow;
    assert.deepEqual(wallpaperAlbum(other), [snow]);
    assert.deepEqual(wallpaperAlbum(p), [snow]);
});

test('访客、已切换的聊天和相册之外的路径都不能改壁纸', () => {
    const { p, ctx } = open();
    p.setup({ wallpapers: [home], wall: 1 });
    applyWallpaper(p, '', snow);
    applyWallpaper(p, p.main, 'https://example.org/photo.jpg');
    assert.equal(p.prefs.wall, 1);
    assert.equal(p.profile(p.main).background, undefined);
    for (const stale of [false, true]) {
        p.sessionOwner = stale ? p.me : '其他机主';
        if (stale) ctx.chatId = 'changed';
        assert.deepEqual(wallpaperAlbum(p), []);
        applyWallpaper(p, '', home);
        applyWallpaper(p, p.main, home);
        removeWallpaper(p, home);
        assert.equal(p.prefs.wall, 1);
        assert.equal(p.profile(p.main).background, undefined);
        assert.deepEqual(p.prefs.wallpapers, [home]);
    }
});
