import assert from 'node:assert/strict';
import test from 'node:test';
import { Phone } from '../phone.js';
import { Interface } from '../ui.js';
import { contextParts, recentPhone } from '../context.js';
import { groupDraft, groupThread, inboxItems, publicTopics } from '../inbox.js';
import { groupAction } from '../inbox-view.js';
import { view, lockNotices } from '../views.js';

function fixture() {
    const calls = [],
        notices = [];
    const c = {
        name1: '小迟',
        name2: '沈砚',
        chatId: 'A',
        chat: [],
        extensionSettings: {},
        chatMetadata: {},
        generateRaw: async (args) => {
            calls.push(args);
            return c.raw || '[]';
        },
    };
    const p = new Phone(
        () => c,
        (...args) => notices.push(args),
    );
    function add(...events) {
        const index = c.chat.length;
        c.chat.push({
            name: c.name2,
            send_date: 't' + index,
            mes: '雨停了。<!--JJPHONE ' + JSON.stringify(events) + '-->',
        });
        p.sync(index, true);
    }
    const render = (route, name, id) => view({ p, route, channel: name, group: name, inboxId: id });
    const story = () => {
        const chat = structuredClone(c.chat);
        p.intercept(chat, 16000, 'normal');
        return chat.map((r) => r.mes).join('\n');
    };
    return { p, c, calls, notices, add, render, story };
}
const group = (extra = {}) => ({
    type: 'app',
    app: '微信群',
    title: '夜宵群',
    from: '角色',
    text: '吃面吗',
    ...extra,
});

test('正文顶部横幅在收起时恢复，旧锁屏路由不拦截。已读、免打扰和打开的同一聊天不重复弹窗', () => {
    const { p, add } = fixture();
    const shown = [];
    const ui = {
        p,
        route: 'lock',
        device: { hidden: true },
        noticeGroups: new Map(),
        who: p.main,
        displayNotice: (e) => shown.push(e),
    };
    p.notify = (type, e) => {
        if (type === 'incoming') Interface.prototype.alert.call(ui, e);
    };
    const msg = { type: 'msg', from: '角色', text: '吃饭啦' };
    add(msg);
    assert.equal(shown.length, 1);
    p.seen(shown);
    Interface.prototype.alert.call(ui, shown[0]);
    ui.device.hidden = false;
    add(msg);
    ui.route = 'chat';
    add(msg);
    ui.device.hidden = true;
    add(msg);
    assert.equal(shown.length, 2);
    p.profile(p.main, true).muted = true;
    add(msg);
    p.prefs.auto = false;
    add({ ...msg, from: '阿宁' });
    assert.equal(shown.length, 2);
});

test('微信群默认为旁观，不能建草稿或发消息，不串私聊、联系人、正文或公开推荐', async () => {
    const { p, add, render, calls, story } = fixture();
    add(group({ text: '旁观暗号' }), group({ from: '小鱼', text: '另一条旁观' }));
    assert.match(render('list'), /旁观/);
    assert.match(render('people'), /data-arg="微信群"/);
    const html = render('groupThread', '夜宵群');
    assert.match(html, /旁观暗号/);
    assert.doesNotMatch(html, /textarea|groupSend/);
    assert.equal(groupDraft(p, '夜宵群', true), undefined);
    await p.world.fillInbox('微信群', '夜宵群');
    assert.equal(calls.length, 0);
    assert.deepEqual(p.history(p.main), []);
    assert.ok(!p.contacts().includes('小鱼'));
    assert.deepEqual(lockNotices(p), []);
    assert.doesNotMatch(story(), /旁观暗号|另一条旁观/);
    assert.doesNotMatch(JSON.stringify(recentPhone(p, p.main)), /旁观暗号/);
    assert.equal(publicTopics(p), '');
});

test('入群才可连发和确认，群友一轮回复，知情范围随成员、退群和剧情分支变化', async () => {
    const { p, c, add, render, calls, story } = fixture();
    add(group({ text: '入群前的事' }));
    add(group({ member: true, members: ['角色', '小鱼', '小迟'] }), group({ from: '小鱼', text: '吃' }));
    assert.equal(lockNotices(p)[0].count, 2);
    assert.match(render('groupThread', '夜宵群'), /groupSend/);
    assert.equal(p.unbox().length, 0);
    const v = { p, route: 'groupThread', group: '夜宵群', paint() {} };
    const draft = groupDraft(p, v.group, true);
    for (const text of ['我想吃拌面', '不要辣']) {
        draft.text = text;
        groupAction(v, 'groupSend');
    }
    assert.equal(calls.length, 0);
    c.raw = JSON.stringify([
        { from: '小迟', text: '冒充用户' },
        { from: '路人甲', text: '乱入' },
        { from: '小鱼', text: '行呀' },
        { from: '沈砚', text: '面到了' },
    ]);
    await groupAction(v, 'groupSend');
    assert.equal(calls.length, 1);
    assert.doesNotMatch(JSON.stringify(calls), /入群前的事/);
    assert.deepEqual(draft.queue, []);
    assert.deepEqual(
        groupThread(p, v.group)
            .slice(-4)
            .map((e) => e.text),
        ['我想吃拌面', '不要辣', '行呀', '面到了'],
    );
    assert.match(story(), /我想吃拌面/);
    assert.doesNotMatch(story(), /入群前的事/);
    assert.match(JSON.stringify(recentPhone(p, p.main)), /不要辣/);
    assert.doesNotMatch(JSON.stringify(recentPhone(p, '另一人')), /不要辣/);
    assert.doesNotMatch(JSON.stringify(contextParts(p, p.main, [], [], p.timeline, 'xhs')), /不要辣/);
    assert.equal(p.history(p.main).length, 0);
    add(group({ member: false, text: '退群后' }));
    assert.doesNotMatch(render('groupThread', v.group), /textarea/);
    c.chat.pop();
    p.sync();
    assert.match(render('groupThread', v.group), /textarea/);
    c.chat.pop();
    p.sync();
    assert.doesNotMatch(render('groupThread', v.group), /textarea|不要辣/);
});

test('空白页只在手动点击后请求一次，背景不能授予群权限，失败或切卡时不写回', async () => {
    const { p, c, add, calls, render, story } = fixture();
    add({ type: 'msg', from: '角色', text: '私聊暗号' });
    for (const channel of ['论坛', '豆瓣小组', '邮件', '微信群'])
        assert.match(render('inbox', channel), /inboxFill/);
    assert.equal(calls.length, 0);
    c.raw = JSON.stringify([group({ member: true, members: ['小迟'], text: '旁观而已', from: '小鱼' })]);
    await Promise.all([p.world.fillInbox('微信群'), p.world.fillInbox('微信群')]);
    assert.equal(calls.length, 1);
    assert.doesNotMatch(render('groupThread', '夜宵群'), /groupSend/);
    assert.doesNotMatch(story(), /旁观而已/);
    assert.doesNotMatch(JSON.stringify(calls), /私聊暗号/);
    await p.world.fillInbox('微信群');
    assert.equal(calls.length, 1);
    c.raw = 'bad';
    await p.world.fillInbox('邮件');
    assert.match(render('inbox', '邮件'), /inboxFill/);
    let complete;
    c.generateRaw = () => new Promise((r) => (complete = r));
    const job = p.world.fillInbox('论坛');
    assert.equal(p.pending, null);
    p.stage(p.main, '私聊仍可用');
    assert.deepEqual(p.draft(p.main).queue, ['私聊仍可用']);
    c.chatId = 'B';
    c.chatMetadata = {};
    p.attach();
    complete('[{"from":"小鱼","title":"码头","text":"有船"}]');
    await job;
    assert.equal(inboxItems(p, '论坛').length, 0);
});

test('论坛引用、楼主、小组和邮件附件只供查看，未读只清除打开的一条，公开题材能互相呼应', async () => {
    const { p, add, c, calls, render, story } = fixture();
    add(
        {
            type: 'app',
            app: '论坛',
            title: '轮渡检修',
            board: '城事',
            text: '今天停航吗',
            from: '小鱼',
            comments: [
                { from: '阿楠', text: '改西码头' },
                { from: '楼主', replyTo: 2, text: '谢谢' },
            ],
        },
        { type: 'app', app: '邮件', from: '甲', title: '未公开行程', text: '先保密', files: ['行程.pdf'] },
        { type: 'mail', from: '乙', title: '加班', text: '很晚' },
    );
    const home = render('home');
    for (const channel of ['论坛', '邮件', '豆瓣小组'])
        assert.equal(home.split('data-arg="' + channel + '"').length, 2);
    const [post] = inboxItems(p, '论坛');
    const html = render('inboxItem', '论坛', post.id);
    assert.match(html, /楼主.*回复 2 楼.*改西码头/s);
    assert.doesNotMatch(html, /textarea|groupSend|data-act="w-/);
    render('inbox', '邮件');
    assert.equal(p.unbox().length, 2);
    assert.match(render('inboxItem', '邮件', inboxItems(p, '邮件')[0].id), /行程.pdf/);
    assert.equal(p.unbox().length, 1);
    c.raw = '[{"from":"阿楠","board":"轮渡通勤","title":"求拼车","text":"有人顺路吗"}]';
    await p.world.fillInbox('豆瓣小组');
    assert.match(calls[0].systemPrompt, /轮渡检修/);
    assert.doesNotMatch(calls[0].systemPrompt, /未公开行程/);
    assert.match(render('inbox', '豆瓣小组'), /求拼车/);
    assert.doesNotMatch(story(), /求拼车/);
});

test('流式更新先刷新记录再收到通知也只弹一次，加载旧聊天不补弹', () => {
    const { p, c, notices } = fixture();
    c.chat.push({ name: c.name2, send_date: 't', mes: '<!--JJPHONE {"type":"msg","text":"到了"}-->' });
    p.sync();
    p.sync(0, true);
    p.sync(0, true);
    p.attach();
    p.sync(0, true);
    assert.equal(notices.filter(([type]) => type === 'incoming').length, 1);
});

test('群回复失败保留待发队列，生成中退出群后丢弃旧结果，不能再发言', async () => {
    const { p, c, add, calls } = fixture();
    add(group({ member: true }));
    const draft = groupDraft(p, '夜宵群', true);
    draft.queue.push('加一份面');
    await p.world.fillInbox('微信群', '夜宵群');
    assert.equal(calls.length, 1);
    assert.deepEqual(draft.queue, ['加一份面']);
    let finish;
    c.generateRaw = () => new Promise((r) => (finish = r));
    const job = p.world.fillInbox('微信群', '夜宵群');
    add(group({ member: false }));
    finish('[{"from":"沈砚","text":"面好了"}]');
    await job;
    assert.ok(!groupThread(p, '夜宵群').some((e) => e.text === '面好了'));
    assert.equal(groupDraft(p, '夜宵群'), undefined);
    assert.deepEqual(draft.queue, ['加一份面']);
});
