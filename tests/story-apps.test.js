import test from 'node:test';
import assert from 'node:assert/strict';
import { Phone } from '../phone.js';
import { parseEvents } from '../engine.js';
import { AppUI } from '../world-view.js';
import { view } from '../views.js';
import { Music } from '../music.js';
import { momentRef } from '../moments.js';
const tag = (items) => '<!--JJPHONE ' + JSON.stringify(items) + '-->';
function setup() {
    const ctx = { name1: '小迟', name2: '沈潜', chatId: 'one', extensionSettings: {}, chatMetadata: {}, chat: [] };
    const alerts = [];
    const p = new Phone(
        () => ctx,
        (type, e) => {
            if (type === 'incoming') alerts.push(e);
        },
    );
    const add = (mes, user = false) => {
        const n = ctx.chat.length;
        ctx.chat.push({ mes, name: user ? p.me : p.main, send_date: 't' + n, is_user: user });
        p.sync(n, !user);
    };
    return { ctx, p, w: p.world, alerts, add };
}
test('同楼多应用分发，通知和静默浏览分开，刷新不重复，改写不残留', () => {
    const { ctx, p, w, alerts, add } = setup();
    const mes =
        '沈潜发了一条朋友圈，配文：“早茶快凉了。”小鱼在微博上发了条动态：“门口的小黄鸭去哪了？”\n你在小红书上刷到了momo的笔记《海边晚霞怎么拍》。\n微博热搜第一：#海上灯塔亮了#。\n他在网易云音乐播放了《海风吹来》。\n沈潜发来一条微信：“在门口呢。”' +
        tag([
            { type: 'food', title: '奶黄包和青团', store: '臻味轩', status: '配送中' },
            { type: 'shop', title: '夜光钥匙扣', price: 13, notify: false },
        ]);
    add(mes);
    assert.equal(p.timeline.moments.size, 1);
    assert.equal(w.catalog('weibo')[0].from, '小鱼');
    assert.equal(w.catalog('xhs')[0].text, '海边晚霞怎么拍');
    assert.equal(w.orders('food')[0].title, '奶黄包和青团');
    assert.equal(w.catalog('shop')[0].cents, 1300);
    assert.equal(w.chart().titles.length, 50);
    assert.equal(w.chart().titles[0], '海上灯塔亮了');
    assert.equal(Music.prototype.storySongs.call({ p })[0].title, '海风吹来');
    assert.equal(p.history(p.main)[0].text, '在门口呢。');
    assert.deepEqual(
        alerts.map((e) => e.kind),
        ['order', 'moment', 'post', 'msg'],
    );
    assert.deepEqual(
        p.unbox().map((e) => e.id),
        alerts.map((e) => e.id),
    );
    p.sync(0, true);
    p.attach();
    assert.equal(alerts.length, 4);
    assert.equal(p.timeline.stream.length, 8);
    ctx.chat[0].mes = '改成在车站见面。';
    p.sync();
    assert.equal(p.timeline.stream.length, 0);
    assert.ok(!w.chart().titles.includes('海上灯塔亮了'));
    ctx.chat[0].mes = mes;
    p.sync();
    assert.equal(p.timeline.stream.length, 8);
});

test('正文互动显示在原帖，帖子内的评论可接着回复，点赞与玩家状态分开', () => {
    const { p, add, w, alerts } = setup();
    add(
        '你打开了小红书。' +
            tag({
                type: 'xhs',
                author: 'momo',
                title: '十一点的早茶',
                content: '还有人吗？',
                likes: 201,
                action: 'browse',
                comments: [
                    { from: '南风', text: '有的' },
                    { from: 'momo', replyTo: '南风', text: '一起呀' },
                    { from: p.me, text: '代替我说话' },
                ],
            }),
    );
    const note = w.catalog('xhs')[0];
    assert.equal(note.likes, 201);
    assert.equal(w.state(note).comments.length, 2);
    assert.equal(w.state(note).comments[1].parent, w.state(note).comments[0].id);
    assert.equal(alerts.length, 0);
    w.publish('weibo', '', '第一杯热茶');
    w.publish('weibo', '', '第二杯热茶');
    const [b, a] = w.catalog('weibo');
    add(
        tag({
            type: 'interaction',
            app: 'weibo',
            postText: '第一杯',
            from: '小鱼',
            like: true,
            comment: '给我也留点。',
        }),
    );
    assert.equal(w.state(a).comments[0].text, '给我也留点。');
    assert.equal(w.state(b).comments.length, 0);
    assert.equal(w.find('weibo', a.id).likes, 1);
    assert.ok(!w.state(a).liked);
    assert.equal(p.unbox().length, 2);
    const ui = new AppUI({ p, route: 'weibo' });
    ui.enter(a.id);
    assert.match(ui.render(), /给我也留点/);
    assert.equal(p.unbox().length, 0);
    add('沈潜给你的微博点了个赞。');
    assert.equal(w.find('weibo', b.id).likes, 1);
});

test('用户亲自写的正文发帖和发微信同步为自己发出，回复关联原帖', () => {
    const { p, ctx, w, add, alerts } = setup();
    add('我给他发了条微信：“晚安。”我发了一条朋友圈，配文：“今晚早点睡。”我在微博上发了一条动态：“好梦。”', true);
    const post = [...p.timeline.moments.values()][0];
    assert.equal(post.from, p.me);
    assert.equal(p.history(p.main)[0].from, p.me);
    assert.equal(w.catalog('weibo')[0].from, p.me);
    assert.equal(alerts.length, 0);
    const copy = structuredClone(ctx.chat);
    p.intercept(copy, 8192, 'normal');
    assert.ok(copy[0].mes.includes(momentRef(post)));
    add('沈潜给你的朋友圈点了赞。小鱼在你的朋友圈下评论：“睡个好觉。”');
    assert.equal(p.unbox().length, 2);
    assert.match(view({ p, route: 'moments' }), /睡个好觉/);
    assert.equal(p.liked(post), undefined);
    assert.equal(p.unbox().length, 0);
});

test('只有确实发生的手机动作才入库，不读思考区、代码、草稿和画室标签', () => {
    const raw = [
        '他想发一条朋友圈。',
        '他打算发了朋友圈再走。',
        '他没发微博。',
        '他发了朋友圈吗？',
        '她在小红书上刷了一会儿。',
        '他没有给你发来一条微信：“你好。”',
        '他在淘宝买了条裤子吗？',
        '<think>沈潜发了一条朋友圈：“错误”</think>',
        '<script>他发了一条微博：“错误”</script>',
        'image###他发了一条朋友圈：“假”###',
        '\x60\x60\x60\n他发了一条朋友圈：“假”\n\x60\x60\x60',
        '他发了朋友圈，仅自己可见。',
        '如果天气放晴，他发了一条微博：“走吧”。',
    ];
    for (const mes of raw) assert.deepEqual(parseEvents({ mes, name: '沈潜' }, '小迟', '沈潜'), [], mes);
    const { add, p, w } = setup();
    add('他发了朋友圈。小鱼发了条微博。');
    assert.match(view({ p, route: 'moments' }), /更新了朋友圈/);
    assert.equal(w.catalog('weibo')[0].activityOnly, true);
    add(
        '沈潜给你转了520元。小鱼给你发了一个66元红包。沈潜在美团上给你点了一份「鲜虾粥」。她在淘宝上推荐了「小夜灯」。',
    );
    assert.equal(p.history('沈潜')[0].format, 'transfer');
    assert.equal(p.history('小鱼')[0].format, 'red');
    assert.equal(w.orders('food')[0].title, '鲜虾粥');
    assert.equal(w.orders('shop').length, 0);
    assert.equal(w.catalog('shop')[0].title, '小夜灯');
});

test('标记优先，微信和紧随的线下剧情不能产生两条相同动态，转用自拍取当前发件人', async () => {
    const { ctx, p, w, add } = setup();
    add(
        '沈潜发了一条朋友圈：“原文。”小鱼发了条微博：“晚安。”' +
            tag([
                { type: 'moment', from: p.main, text: '原文。' },
                { type: '微博', from: '小鱼', text: '晚安。' },
            ]),
    );
    assert.equal(p.timeline.moments.size, 1);
    assert.equal(w.catalog('weibo').length, 1);
    add(tag({ type: 'photo', from: p.main, text: '窗边的自拍' }));
    add('他顺手把刚才那张自拍发到了朋友圈。');
    assert.equal([...p.timeline.moments.values()].at(-1).note, '窗边的自拍');
    ctx.generateQuietPrompt = () =>
        JSON.stringify({
            messages: ['发好了。'],
            moment: { text: '我的早餐' },
            scene: '沈潜发了一条朋友圈，配文：“我的早餐”。',
        });
    ctx.saveReply = ({ getMessage }) => add(getMessage);
    p.stage(p.main, '把早餐发个朋友圈');
    await p.send(p.main);
    assert.equal([...p.timeline.moments.values()].filter((e) => e.text === '我的早餐').length, 1);
});

test('短信、来电及其他应用按名称分组；收到通知才弹窗，浏览记录不会传进无关私聊', () => {
    const { ctx, p, alerts, add } = setup();
    add(
        '小鱼发来了一条短信：“开门，我在楼下。”他打来了电话。' +
            tag([
                { type: 'app', app: '日历', title: '周五 19:00', text: '去听音乐会', from: '小迟', notify: false },
                {
                    type: 'app',
                    app: '邮件',
                    title: '快递取件通知',
                    text: '去服务台取件',
                    from: '前台',
                    notify: true,
                },
                { type: 'app', app: '备忘录', text: '橘子和鲜牛奶', notify: false },
            ]),
    );
    assert.deepEqual(
        alerts.map((e) => e.channel),
        ['邮件', '短信', '电话'],
    );
    assert.equal(p.unbox().length, 3);
    const home = view({ p, music: { home: () => '' }, route: 'home' });
    assert.match(home, /data-arg="日历"/);
    assert.match(home, /data-arg="备忘录"/);
    const sms = view({ p, route: 'records', channel: '短信' });
    assert.match(sms, /开门，我在楼下/);
    assert.doesNotMatch(sms, /橘子和鲜牛奶|服务台/);
    assert.equal(p.unbox().length, 2);
    const rows = structuredClone(ctx.chat);
    p.pending = { who: '南风' };
    p.intercept(rows, 8192, 'quiet');
    assert.doesNotMatch(rows[0].mes, /橘子和鲜牛奶|去听音乐会|去服务台取件/);
});
