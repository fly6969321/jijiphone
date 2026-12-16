import test from 'node:test';
import assert from 'node:assert/strict';
import { Phone } from '../phone.js';
import { view } from '../views.js';
import { aperture } from '../art.js';
import { wallpaperAlbum, applyWallpaper, applyPhoto, removeWallpaper } from '../wallpapers.js';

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

test('相册替换桌面快捷方式，微信保留通讯录和好友提醒，设置里不再出现壁纸', () => {
    const { p, ctx } = open();
    ctx.chat.push({ name: p.main, mes: '<!--JJPHONE {"type":"friendRequest","from":"小乔","text":"加个好友"}-->' });
    p.sync();
    const render = (route) => view({ p, route, who: p.main });
    const desktop = render('home');
    assert.match(desktop, /data-act="list".*?class="badge">1</);
    assert.match(desktop, /data-act="album".*?相册/);
    assert.doesNotMatch(desktop, /data-act="people"/);
    assert.match(render('list'), /通讯录/);
    assert.match(render('people'), /新的朋友/);
    assert.doesNotMatch(render('settings'), /壁纸|customWall|wallset/);
    const album = render('album');
    assert.match(album, /添加照片/);
    for (const name of ['晚霞', '晴海', '月夜']) assert.ok(album.includes(name));
    for (const route of ['discover', 'me', 'details']) assert.ok(render(route).includes(aperture));
});

test('相册照片可重复用作本人和联系人的头像、私聊背景和朋友圈封面，各自独立恢复', () => {
    const { p, ctx } = open();
    p.setup({ wallpapers: [home, beach, snow] });
    assert.ok(applyPhoto(p, 'wall', '', home));
    assert.ok(applyPhoto(p, 'avatar', p.me, snow));
    assert.ok(applyPhoto(p, 'avatar', p.main, beach));
    assert.ok(applyPhoto(p, 'background', p.main, snow));
    assert.ok(applyPhoto(p, 'momentCover', p.me, beach));
    assert.ok(applyPhoto(p, 'momentCover', p.main, snow));
    const other = open(ctx.extensionSettings).p;
    assert.deepEqual(wallpaperAlbum(other), [home, beach, snow]);
    assert.equal(other.prefs.wallpaper, home);
    assert.deepEqual(other.profile(p.me), {});
    assert.deepEqual(other.profile(p.main), {});
    const next = new Phone(() => ctx);
    const cover = (name) => view({ p: next, route: name ? 'profileMoments' : 'moments', momentName: name });
    assert.ok(cover().includes('class="cover-photo" src="' + beach + '"'));
    assert.ok(cover(p.main).includes('class="cover-photo" src="' + snow + '"'));
    assert.ok(applyPhoto(next, 'momentCover', p.me, ''));
    assert.doesNotMatch(cover(), /class="cover-photo"/);
    assert.ok(applyPhoto(next, 'avatar', p.main, ''));
    removeWallpaper(next, snow);
    assert.deepEqual(wallpaperAlbum(next), [home, beach]);
    assert.equal(next.profile(p.main).momentCover, snow);
    assert.equal(next.profile(p.main).background, snow);
    assert.equal(next.profile(p.main).avatar, undefined);
    assert.equal(next.profile(p.me).avatar, snow);
    assert.equal(next.prefs.wallpaper, home);
    assert.deepEqual(next.db.turns, []);
    assert.deepEqual(next.db.drafts, []);
});

test('同名群聊和私聊可用不同背景，旁观群不提供换图入口', () => {
    const { p, ctx } = open();
    p.setup({ wallpapers: [beach, snow] });
    ctx.chat.push({ name: p.main, mes: '<!--JJPHONE ' + JSON.stringify(
        [p.main, '隔壁群'].map((title, i) =>
            ({ type: 'group', title, from: '小乔', text: '来了', member: !i })),
    ) + '-->' });
    p.sync();
    assert.ok(applyPhoto(p, 'background', p.main, beach));
    assert.ok(applyPhoto(p, 'groupBackground', p.main, snow));
    assert.ok(!applyPhoto(p, 'groupBackground', '隔壁群', snow));
    const render = (group) => view({ p, route: 'groupThread', group });
    assert.ok(render(p.main).includes(snow));
    assert.doesNotMatch(render('隔壁群'), /groupBg|has-bg/);
    assert.equal(p.profile(p.main).background, beach);
    assert.ok(applyPhoto(p, 'groupBackground', p.main, ''));
    assert.doesNotMatch(render(p.main), /has-bg/);
    assert.equal(p.profile(p.main).background, beach);
});

test('相册不能写入外链、已移出的照片或任意设置字段，访客和已切卡页面不能查看或更换照片', () => {
    const { p, ctx } = open();
    p.setup({ wallpapers: [home] });
    assert.equal(applyPhoto(p, 'avatar', p.me, 'https://example.org/photo.jpg'), false);
    assert.equal(applyPhoto(p, 'momentCover', p.main, snow), false);
    assert.equal(applyPhoto(p, 'pin', p.main, home), false);
    assert.equal(applyPhoto(p, 'avatar', '', home), false);
    for (const stale of [false, true]) {
        p.sessionOwner = stale ? p.me : p.main;
        if (stale) ctx.chatId = 'changed';
        const html = view({ p, route: 'album' });
        assert.doesNotMatch(html, /album-add|album-photo|album-preset|jjphone-/);
        assert.equal(applyPhoto(p, 'avatar', p.me, home), false);
        assert.equal(applyPhoto(p, 'momentCover', p.main, home), false);
    }
    assert.deepEqual(p.db.profiles, []);
});
