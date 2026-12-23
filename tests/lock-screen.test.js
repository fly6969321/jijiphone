import test from 'node:test';
import assert from 'node:assert/strict';
import { Phone } from '../phone.js';
import { Interface } from '../ui.js';
import { view, lockNotices } from '../views.js';

function fixture() {
    const ctx = {
        name1: '小迟',
        name2: '沈砚',
        chatId: 'here',
        extensionSettings: {},
        chatMetadata: {},
        chat: [],
    };
    const p = new Phone(() => ctx);
    const add = (...events) => {
        const index = ctx.chat.length;
        ctx.chat.push({
            name: '沈砚',
            send_date: 't' + index,
            mes: '他抬起头。<!--JJPHONE ' + JSON.stringify(events) + '-->',
        });
        p.sync(index, true);
    };
    const render = (route, other = {}) => view({ p, route, ...other });
    return { p, add, render };
}
const sms = (from, text, options = {}) => ({ type: 'sms', from, text, ...options });
const badgeFor = (html, key) =>
    html
        .split('data-act="' + key + '"')[1]
        .split('</button>')[0]
        .match(/class="badge">([^<]+)/)?.[1];

test('短信常驻桌面且不重复，朋友圈保留在微信，解锁和查看收件箱不会把短信标为已读', () => {
    const { p, add, render } = fixture();
    assert.match(render('home'), /data-act="sms"/);
    assert.match(render('sms'), /暂无短信/);
    assert.doesNotMatch(render('home'), /data-act="moments"/);
    assert.match(render('discover'), /data-act="moments"/);
    add(sms('小鱼', '等你过来'), sms('阿宁', '带上围巾'), { type: 'msg', from: '角色', text: '我到啦' });
    assert.equal(lockNotices(p).length, 3);
    const lock = render('lock');
    assert.match(lock, /data-act="unlock"/);
    assert.match(lock, /上滑解锁/);
    assert.doesNotMatch(lock, /左滑|右滑/);
    assert.doesNotMatch(lock, /openEvent|等你过来|带上围巾|我到啦/);
    const home = render('home');
    assert.doesNotMatch(home, /data-arg="短信"|openEvent|data-act="lock"/);
    assert.equal(badgeFor(home, 'sms'), '2');
    assert.equal(badgeFor(home, 'list'), '1');
    assert.match(render('sms'), /等你过来/);
    assert.equal(p.unbox().length, 3);
    const dialog = render('smsThread', { smsWho: '小鱼' });
    assert.match(dialog, /等你过来/);
    assert.doesNotMatch(dialog, /带上围巾/);
    assert.equal(badgeFor(render('home'), 'sms'), '1');
    assert.equal(badgeFor(render('home'), 'list'), '1');
    render('smsThread', { smsWho: '阿宁' });
    assert.equal(badgeFor(render('home'), 'sms'), undefined);
    assert.deepEqual(
        lockNotices(p).map(({ e }) => e.kind),
        ['msg'],
    );
});

test('通知按渠道和联系人合并，显示最近内容，尊重免打扰、隐私和静默设置', () => {
    const { p, add, render } = fixture();
    p.prefs.showText = true;
    p.profile('小鱼', true).muted = true;
    add(sms('小鱼', '别响'), sms('阿宁', '只存档', { notify: false }), sms('沈砚', '第一条'));
    add({ type: 'msg', from: '角色', text: '微信内容' }, sms('沈砚', '第二条<b>'));
    const groups = lockNotices(p);
    assert.equal(groups.length, 2);
    assert.equal(groups[0].count, 1);
    const lock = render('lock');
    assert.match(lock, /第二条&lt;b&gt;/);
    assert.match(lock, /微信内容/);
    assert.doesNotMatch(lock, /第一条|只存档|别响/);
    p.prefs.auto = false;
    assert.deepEqual(lockNotices(p), []);
    assert.equal(badgeFor(render('home'), 'sms'), '2');
});

test('发出去的剧情短信按收件人归入原对话，不弹通知或增加角标，只展示当前机主的内容', () => {
    const { p, add, render } = fixture();
    add(sms('小鱼', '旧内容'));
    add(sms('小鱼', '门口见'), sms('小迟', '好的', { to: '小鱼' }), sms('小陈', '其他机主的消息', { owner: '小鱼' }));
    assert.equal(p.unbox().length, 1);
    assert.equal(render('sms').match(/data-act="smsThread"/g).length, 1);
    const html = render('smsThread', { smsWho: '小鱼' });
    assert.match(html, /门口见.*sms-bubble outgoing.*好的/s);
    assert.doesNotMatch(html, /其他机主的消息|旧内容/);
    assert.equal(p.unbox().length, 0);
});

test('朋友圈通知归到微信角标，查看朋友圈不影响聊天未读', () => {
    const { add, render } = fixture();
    add({ type: 'msg', from: '角色', text: '我到了' }, { type: 'moment', from: '小鱼', text: '今天有太阳' });
    assert.equal(badgeFor(render('home'), 'list'), '2');
    render('moments');
    assert.equal(badgeFor(render('home'), 'list'), '1');
});

test('锁屏仅上滑解锁，桌面滑动无动作，应用仍从左边缘返回', () => {
    const events = {};
    const ui = {
        p: { enabled: true },
        device: { addEventListener: (name, action) => (events[name] = action) },
        page: { getBoundingClientRect: () => ({ left: 20, height: 380 }) },
        launcher: {},
        sheet: { hidden: true },
        route: 'lock',
        go(route) {
            this.route = route;
        },
        back() {
            this.route = 'previous';
        },
    };
    Interface.prototype.gestures.call(ui);
    const swipe = (start, end, dy = 0, target) => {
        events.touchstart({ touches: [{ clientX: start, clientY: 300, target }] });
        events.touchend({ changedTouches: [{ clientX: end, clientY: 300 + dy }] });
        return ui.route;
    };
    assert.equal(swipe(260, 70), 'lock');
    assert.equal(swipe(80, 250), 'lock');
    assert.equal(swipe(115, 120, 75), 'lock');
    assert.equal(swipe(115, 120, -12), 'lock');
    assert.equal(swipe(80, 235, -90), 'lock');
    const list = { scrollHeight: 420, clientHeight: 120 };
    const card = { closest: (selector) => (selector === '.lock-notices' ? list : null) };
    assert.equal(swipe(115, 120, -150, card), 'lock');
    list.scrollHeight = list.clientHeight;
    assert.equal(swipe(115, 120, -105, card), 'home');
    assert.equal(swipe(80, 250), 'home');
    assert.equal(swipe(24, 200), 'home');
    assert.equal(swipe(260, 70), 'home');
    ui.route = 'lock';
    const mouse = { pointerType: 'mouse', isPrimary: true, button: 0, clientX: 150 };
    events.pointerdown({ ...mouse, clientY: 300 });
    events.pointerup({ ...mouse, clientY: 170 });
    assert.equal(ui.route, 'home');
    ui.route = 'smsThread';
    assert.equal(swipe(24, 26, -110), 'smsThread');
    assert.equal(swipe(80, 250), 'smsThread');
    assert.equal(swipe(24, 200), 'previous');
    ui.route = 'chat';
    const bottom = { closest: selector => selector === '.indicator' };
    assert.equal(swipe(160, 160, -6, bottom), 'chat');
    assert.equal(swipe(160, 160, -56, bottom), 'home');
});

function phoneWindow(p) {
    return {
        p,
        device: { hidden: true },
        route: 'home',
        show: Interface.prototype.show,
        openDevice() {
            this.device.hidden = false;
        },
        silence() {},
        clock() {},
        apps: { resume() {} },
        paint() {},
        go(route) {
            this.route = route;
        },
    };
}

test('没有任何未读时，从小鸡或扩展入口打开手机都先显示锁屏，收起后再次打开也一样', () => {
    const { p, render } = fixture();
    const ui = phoneWindow(p);
    assert.equal(p.unbox().length, 0);
    ui.show();
    assert.equal(ui.route, 'lock');
    const lock = render(ui.route);
    assert.match(lock, /data-date/);
    assert.match(lock, /data-clock/);
    assert.match(lock, /上滑解锁/);
    assert.doesNotMatch(lock, /class="alert"|class="dock"/);
    for (const previous of ['home', 'chat', 'smsThread', 'music']) {
        ui.go(previous);
        ui.device.hidden = true;
        ui.show(previous === 'home' ? 'home' : undefined);
        assert.equal(ui.route, 'lock');
    }
});

test('关闭通知只隐藏提醒，锁屏和未读数保留，解锁回桌面不触发二次锁屏', () => {
    const { p, add, render } = fixture();
    add(sms('小鱼', '快到啦'));
    const ui = phoneWindow(p);
    p.prefs.auto = false;
    ui.show();
    assert.equal(ui.route, 'lock');
    assert.doesNotMatch(render(ui.route), /class="alert"/);
    ui.go('home');
    ui.show('home');
    assert.equal(ui.route, 'home');
    assert.equal(badgeFor(render('home'), 'sms'), '1');
    p.prefs.auto = true;
    ui.device.hidden = true;
    ui.show();
    assert.equal(ui.route, 'lock');
    assert.match(render(ui.route), /class="alert"/);
    assert.equal(p.unbox().length, 1);
});

test('扩展快捷设置仍能直接打开，停用手机时不会被锁屏挡住', () => {
    const { p } = fixture();
    const ui = phoneWindow(p);
    ui.show('settings');
    assert.equal(ui.route, 'settings');
    ui.device.hidden = true;
    p.db.on = false;
    ui.show('home');
    assert.equal(ui.route, 'home');
    assert.doesNotMatch(view(ui), /class="lock-screen"/);
});
