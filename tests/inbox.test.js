import assert from 'node:assert/strict';
import test from 'node:test';
import { Phone } from '../phone.js';
import { Interface } from '../ui.js';
import { contextParts, recentPhone, scanLore } from '../context.js';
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
    add(group({ from: '亮亮', text: '旁观暗号' }), group({ from: '小鱼', text: '另一条旁观' }));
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
    add(group({ from: '小鱼', text: '入群前的事' }));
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

test('空白页和旁观群都不会单独生成内容', async () => {
    const { p, calls, render } = fixture();
    for (const channel of ['论坛', '豆瓣小组', '邮件', '微信群']) {
        assert.doesNotMatch(render('inbox', channel), /inboxFill/);
        await p.world.fillInbox(channel);
    }
    assert.equal(calls.length, 0);
});

test('确认发送的群回复切卡后不会写回其他聊天', async () => {
    const { p, c, add } = fixture();
    add(group({ member: true }));
    groupDraft(p, '夜宵群', true).queue.push('一起吗');
    let complete;
    c.generateRaw = () => new Promise((r) => (complete = r));
    const job = p.world.fillInbox('微信群', '夜宵群');
    assert.equal(p.pending, null);
    p.stage(p.main, '私聊仍可用');
    assert.deepEqual(p.draft(p.main).queue, ['私聊仍可用']);
    c.chatId = 'B';
    c.chat = [];
    c.chatMetadata = {};
    p.attach();
    complete('[{"from":"小鱼","title":"夜宵群","text":"好呀"}]');
    await job;
    assert.equal(inboxItems(p, '微信群').length, 0);
});

test('论坛引用、楼主、小组和邮件附件只供查看，只清除打开项的未读，不给其他应用提供话题', async () => {
    const { p, add, calls, render, story } = fixture();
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
    add({ type: 'douban', from: '阿楠', board: '轮渡通勤', title: '求拼车', text: '有人顺路吗' });
    assert.equal(calls.length, 0);
    assert.equal(publicTopics(p), '');
    assert.match(render('inbox', '豆瓣小组'), /求拼车/);
    assert.doesNotMatch(story(), /求拼车|轮渡检修|未公开行程/);
    add({ type: 'weibo', from: '博主', text: '今日花讯' });
    assert.match(publicTopics(p), /今日花讯/);
    assert.doesNotMatch(publicTopics(p), /求拼车|轮渡检修|未公开行程/);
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

test('当楼就能看完整小剧场，正文、主角和其他联系人的上下文均不重复带入', () => {
    const { p, c, add, story, render } = fixture();
    add(
        {
            type: 'forum',
            board: '港城交通',
            from: '码头常客',
            title: '检修',
            text: '东码头暂停开放',
            comments: [
                { from: '小鱼', text: '西门还是北门' },
                { from: '楼主', text: '西门集合', replyTo: 2 },
            ],
        },
        {
            type: 'douban',
            from: 'momo',
            board: '通勤日记',
            title: '求拼车',
            text: '今天又多走两站',
            comments: [{ from: '海盐', text: '江边坐车' }],
        },
        { type: 'mail', from: '客运处', title: '班次调整', text: '末班延至十点', files: ['临时路线.pdf'] },
    );
    const quiet = (who) => {
        const rows = structuredClone(c.chat);
        p.pending = { who };
        p.intercept(rows, 8192, 'quiet');
        p.pending = null;
        return rows.map((r) => r.mes).join('\n');
    };
    const details = [
        '港城交通',
        '西门集合',
        '西门还是北门',
        '通勤日记',
        '江边坐车',
        '客运处',
        '末班延至十点',
        '临时路线.pdf',
    ];
    const main = contextParts(p, p.main, [])
        .map((r) => r.text)
        .join('\n');
    assert.equal(p.unbox().length, 1);
    const displayed = p.timeline.screens.map((e) => render('inboxItem', e.channel, e.id)).join('');
    for (const word of details) assert.ok(displayed.includes(word), word);
    for (const context of [
        main,
        quiet(p.main),
        story(),
        quiet('其他人'),
        JSON.stringify(contextParts(p, '其他人', [])),
        JSON.stringify(recentPhone(p, p.main)),
        JSON.stringify(contextParts(p, p.main, [], [], p.timeline, 'xhs')),
    ]) {
        for (const word of details) assert.ok(!context.includes(word), word);
        assert.doesNotMatch(context, /<!--JJPHONE|【小剧场】/);
    }
    assert.equal(p.unbox().length, 0);
});

test('三应用各保留最后联动楼的整批内容，跨楼不串联，替换时旧未读和旧画面退出', () => {
    const { p, c, add, story, render } = fixture();
    const titles = (name) => inboxItems(p, name).map((e) => e.title);
    add(
        { type: 'forum', title: '东门停靠', from: '甲', notify: true },
        { type: 'douban', title: '逛市集', from: '小豆' },
        { type: 'app', app: '论坛', title: '票价微调', from: '乙', notify: true },
        { type: 'mail', title: '旧车票', from: '车站' },
        group({ text: '一起出门' }),
        { type: 'msg', text: '微信保留' },
    );
    const [oldPost] = inboxItems(p, '论坛');
    const original = c.chat[0].mes;
    add();
    assert.deepEqual(titles('论坛'), ['东门停靠', '票价微调']);
    add(
        { type: '邮箱', title: '票据一', from: '车站' },
        { type: 'app', app: '邮件', title: '票据二', from: '车站' },
    );
    assert.deepEqual(titles('邮件'), ['票据一', '票据二']);
    assert.deepEqual(titles('论坛'), ['东门停靠', '票价微调']);
    assert.deepEqual(titles('豆瓣小组'), ['逛市集']);
    assert.doesNotMatch(story(), /旧车票/);
    assert.equal(p.unbox().length, 5);
    render('inboxItem', '邮件', inboxItems(p, '邮件')[0].id);
    add({ type: 'forum', title: '修路', text: '东门封闭', from: '丙' });
    assert.deepEqual(titles('论坛'), ['修路']);
    assert.deepEqual(titles('邮件'), ['票据一', '票据二']);
    assert.deepEqual(titles('豆瓣小组'), ['逛市集']);
    assert.deepEqual(
        p.unbox().map((e) => e.title || e.text),
        ['微信保留', '票据二'],
    );
    assert.ok(!p.timeline.byKey.get(oldPost.at).some((e) => e.id === oldPost.id));
    assert.match(render('inbox', '论坛'), /修路/);
    assert.doesNotMatch(publicTopics(p), /东门停靠|票价微调|票据/);
    add({ type: '豆瓣', title: '手作交流', from: '小豆' }, { type: 'forum', text: '', title: '' });
    assert.deepEqual(titles('豆瓣小组'), ['手作交流']);
    assert.deepEqual(titles('论坛'), ['修路']);
    assert.equal(groupThread(p, '夜宵群')[0].text, '一起出门');
    assert.equal(c.chat[0].mes, original);
    p.attach();
    for (const text of [story(), JSON.stringify(contextParts(p, p.main, []))]) {
        assert.doesNotMatch(text, /逛市集|东门停靠|票价微调|旧车票/);
        assert.match(text, /微信保留/);
        assert.doesNotMatch(text, /修路|手作交流|票据一|票据二/);
    }
    assert.equal(p.unbox().length, 2);
});

test('小剧场在近期楼层内也不回填，仍按原设置带入微信和短信', () => {
    const { p, c, add } = fixture();
    p.prefs.api = { ...p.prefs.api, phoneMessages: 1, storyFloors: 5 };
    add(
        { type: 'forum', title: '绕行提示', from: '小鱼', comments: [{ from: '甲', text: '改走北门' }] },
        { type: 'douban', title: '逛夜市', from: '阿蓝' },
        { type: 'mail', title: '活动报名', from: '会务组' },
    );
    for (let i = 0; i < 4; i++) add({ type: 'msg', text: '现在出发' + i }, { type: 'sms', text: '通知' + i });
    const last = [{ ...c.chat.at(-1), index: c.chat.length - 1 }];
    p.intercept(last, 8192, 'normal');
    for (const text of [last[0].mes, JSON.stringify(contextParts(p, p.main, []))]) {
        for (const t of ['现在出发3', '通知3']) assert.equal(text.split(t).length, 2, t);
        assert.doesNotMatch(text, /现在出发0|<!--JJPHONE|改走北门|逛夜市|活动报名/);
    }
});

test('删楼和换回复按当前分支还原，借来的手机不会覆盖自己的同名应用，旧版手动内容不会混入', () => {
    const { p, c, add, story } = fixture();
    const titles = () => inboxItems(p, '论坛').map((e) => e.title);
    p.db.turns.push({
        owner: p.me,
        at: 'start',
        items: [
            {
                id: 'manual',
                owner: p.me,
                kind: 'record',
                channel: '论坛',
                from: '甲',
                background: true,
                title: '过期手动生成',
            },
        ],
    });
    add({ type: 'forum', title: '自家论坛' }, { type: 'mail', title: '自家邮件' });
    add({ type: 'borrow', owner: '角色' }, { type: 'forum', title: '借机论坛', owner: '角色' });
    assert.deepEqual(titles(), ['自家论坛']);
    p.switchDevice();
    assert.deepEqual(titles(), ['借机论坛']);
    assert.doesNotMatch(story(), /借机论坛|自家邮件/);
    p.switchDevice();
    add({ type: 'return' }, { type: 'forum', title: '新的帖子' });
    assert.deepEqual(titles(), ['新的帖子']);
    const row = c.chat.at(-1);
    const saved = row.mes;
    row.mes = '<!--JJPHONE [{"type":"return"},{"type":"douban","title":"换个小组"}]-->';
    p.sync();
    assert.deepEqual(titles(), ['自家论坛']);
    assert.equal(inboxItems(p, '豆瓣小组')[0].title, '换个小组');
    assert.doesNotMatch(story(), /换个小组/);
    assert.doesNotMatch(story(), /新的帖子|借机论坛|过期手动生成/);
    row.mes = saved;
    p.sync();
    assert.deepEqual(titles(), ['新的帖子']);
    c.chat.splice(1);
    p.sync();
    assert.deepEqual(titles(), ['自家论坛']);
    assert.equal(inboxItems(p, '邮件')[0].title, '自家邮件');
    assert.doesNotMatch(story(), /自家邮件/);
    c.chat.length = 0;
    p.sync();
    assert.deepEqual(titles(), []);
});

test('旁观不等于参与，打开前后都不注入内容，不触发私聊、用户已读描述、世界书或额外请求', async () => {
    const { p, c, add, render, calls, story, notices } = fixture();
    let instructions = '';
    c.setExtensionPrompt = (_, text) => (instructions = text);
    add(
        {
            type: 'mail',
            from: '工作室',
            to: '角色',
            title: '封棚安排',
            text: '排练挪到明早',
            files: ['曲谱.pdf'],
        },
        { type: 'forum', from: '冬天', board: '港城', title: '末班车取消', text: '别白跑' },
    );
    assert.equal(p.unbox().length, 0);
    assert.equal(notices.filter(([k]) => k === 'incoming').length, 0);
    assert.doesNotMatch(story(), /封棚安排|末班车取消/);
    assert.match(instructions, /"type":"forum".*"replyTo"/);
    assert.match(instructions, /"type":"mail".*"files"/);
    assert.doesNotMatch(instructions, /封棚安排|末班车取消|排练挪到明早|曲谱.pdf|memory|此前要事/);
    const before = contextParts(p, p.main, []);
    assert.ok(!before.some((row) => row.screen));
    assert.doesNotMatch(JSON.stringify(before), /排练挪到明早|曲谱.pdf/);
    const mail = render('inboxItem', '邮件', inboxItems(p, '邮件')[0].id);
    assert.match(mail, /发给 沈砚/);
    render('inboxItem', '论坛', inboxItems(p, '论坛')[0].id);
    assert.deepEqual(contextParts(p, p.main, []), before);
    assert.equal(p.history(p.main).length, 0);
    assert.equal(p.db.turns.length, 0);
    assert.equal(calls.length, 0);
    let scanned;
    c.maxContext = 8192;
    c.getWorldInfoPrompt = async (chat) => {
        scanned = chat;
        return {};
    };
    await scanLore(p, p.main, '好呀');
    assert.doesNotMatch(JSON.stringify(scanned), /封棚安排|末班车取消/);
    assert.doesNotMatch(JSON.stringify(contextParts(p, '其他人', [])), /封棚安排|末班车取消/);
});

test('十三件套三种屏幕可混排，保留中文分隔符、楼号引用、原话、日期、多段邮件与附件', () => {
    const { p, c, add, render, story } = fixture();
    c.chat.push({
        name: c.name2,
        send_date: 'A',
        mes: `他临时改了计划。
<forum>
[Board｜同城]
[Title|散场怎么走]
[OP|海盐|昨天 21:10]
[Text|还有车吗[求助]]
[Pic|贴在车站的临时通知]
[Data|1520｜23]
[Floor|红茶|走北门]
[Floor|海盐|回复 2楼：收到啦]
</forum>
<douban>
[Group|散步小组]
[Title|绕路经过花市]
[OP|momo|十分钟前]
[Text|下雨了]
[Reply|春晓|什么花呀|粉色的那片]
</douban>
<mail>
[Subject|试音]
[From|工作室]
[To|角色]
[Time|10月20日 08:03]
[Text|请先看[附件]。
明天再来。]
[File|名单.pdf]
[File|说明.txt]
</mail>
窗外雨声渐小。`,
    });
    p.sync(0, true);
    const detail = (channel) => render('inboxItem', channel, inboxItems(p, channel)[0].id);
    const forum = detail('论坛');
    assert.match(forum, /还有车吗\[求助\]/);
    assert.match(forum, /贴在车站的临时通知/);
    assert.match(forum, /1520 浏览.*23 回复/);
    assert.match(forum, /昨天 21:10/);
    assert.match(forum, /回复 2 楼.*红茶.*走北门/);
    assert.match(detail('豆瓣小组'), /<blockquote>粉色的那片<\/blockquote>/);
    assert.match(
        detail('邮件'),
        /发给 沈砚.*10月20日 08:03.*请先看\[附件\]。\n明天再来。.*名单.pdf.*说明.txt/s,
    );
    const original = story();
    assert.doesNotMatch(original, /<forum>|\[Title\||<mail>|<douban>/);
    assert.match(original, /他临时改了计划。\s*窗外雨声渐小。/);
    assert.doesNotMatch(original, /收到啦|粉色的那片|说明.txt/);
    add({ type: 'forum', from: '安安', title: '新话题' });
    assert.equal(inboxItems(p, '论坛').length, 1);
    assert.doesNotMatch(story(), /散场怎么走|贴在车站的临时通知/);
    assert.match(detail('豆瓣小组'), /粉色的那片/);
    assert.match(detail('邮件'), /名单.pdf/);
    assert.doesNotMatch(story(), /粉色的那片|名单.pdf/);
    assert.equal(p.time() === '08:03', false);
});

test('只收完整有效的屏幕块，不把普通正文、空块或用户举例当成新联动，双格式内容不重复', () => {
    const { p, c, story } = fixture();
    c.chat.push(
        {
            name: c.name2,
            send_date: 'first',
            mes: '<forum>[Title|同一条][OP|甲|周三][Text|早上好]</forum><!--JJPHONE {"type":"forum","from":"甲","title":"同一条","text":"早上好"}-->',
        },
        {
            name: c.name2,
            send_date: 'second',
            mes: '他说起论坛。<forum>无关文字</forum><mail>[Text|尚未完成]',
        },
        {
            name: c.name1,
            send_date: 'third',
            is_user: true,
            mes: '<forum>[Title|举例][OP|甲][Text|假设]</forum>',
        },
    );
    p.sync();
    assert.deepEqual(
        inboxItems(p, '论坛').map((e) => e.title),
        ['同一条'],
    );
    assert.deepEqual(inboxItems(p, '邮件'), []);
    assert.match(story(), /无关文字/);
});

test('主角参与的旁观群只供读者看，不回填正文和私聊，不给旁观者发言权限', () => {
    const { p, add, render, calls, story } = fixture();
    add(
        group({ from: '小鱼', member: false, members: ['角色', '小鱼'], text: '排练改到明早' }),
        group({ from: '小鱼', title: '同学群', member: false, members: ['小鱼', '明明'], text: '同学聚会' }),
        group({ title: '音乐群', from: '小鱼', text: '你先调弦' }),
        group({ title: '音乐群', from: '角色', text: '调好了' }),
    );
    add(group({ from: '小鱼', text: '九点进棚' }));
    const list = render('list');
    assert.match(list, /夜宵群.*音乐群.*同学群/s);
    const before = story();
    for (const text of [before, JSON.stringify(contextParts(p, p.main, []))])
        assert.doesNotMatch(text, /排练改到明早|九点进棚|你先调弦|调好了|同学聚会/);
    assert.match(render('groupThread', '夜宵群'), /九点进棚/);
    assert.doesNotMatch(render('groupThread', '夜宵群'), /排练改到明早/);
    assert.match(render('groupThread', '音乐群'), /你先调弦.*调好了/s);
    assert.match(render('groupThread', '同学群'), /同学聚会/);
    assert.doesNotMatch(render('groupThread', '夜宵群'), /textarea|groupSend/);
    assert.equal(groupDraft(p, '夜宵群', true), undefined);
    assert.equal(story(), before);
    assert.equal(calls.length, 0);
    assert.doesNotMatch(JSON.stringify(contextParts(p, '路人', [])), /排练改到明早|同学聚会/);
    add(group({ from: '小鱼', members: ['小鱼', '明明'], text: '他走后再说' }));
    assert.doesNotMatch(story(), /他走后再说/);
    assert.equal(p.unbox().length, 0);
});

test('旧楼带有 memory 也只作展示，换帖、改楼、还原、重置均不重新注入', () => {
    const { p, c, add, story, render } = fixture();
    const context = () => JSON.stringify(contextParts(p, p.main, []));
    p.setup({ api: { storyFloors: 0, phoneMessages: 0 } });
    const check = () => {
        for (const text of [context(), story(), JSON.stringify(p.timeline.stream.filter((e) => e.memory))])
            assert.doesNotMatch(text, /奶茶|正门围住了|不能带走的私事|陌生人的邮件|他还不知道的事|不该进入记忆|周五九点去录音棚|录音棚改从西门进|修路结束/);
        assert.equal(publicTopics(p), '');
    };
    add(
        group({
            from: '小鱼',
            member: false,
            members: ['角色', '小鱼'],
            text: '临时通知，改到明早。还想喝奶茶吗',
            memory: '周五九点去录音棚',
        }),
        {
            type: '贴吧',
            board: '同城吧',
            title: '门口修路',
            text: '正门围住了',
            from: '楼主',
            memory: '录音棚改从西门进',
        },
        { type: 'mail', from: '甲', to: '乙', title: '陌生人的邮件', memory: '不能带走的私事' },
        { type: 'douban', from: '甲', known: false, title: '他还不知道的事', memory: '不该进入记忆' },
    );
    check();
    add();
    assert.match(render('inbox', '论坛'), /门口修路/);
    check();
    p.setup({ api: { storyFloors: 1 } });
    add();
    check();
    add({ type: 'forum', title: '修路结束', from: '丙' });
    assert.deepEqual(
        inboxItems(p, '论坛').map((e) => e.title),
        ['修路结束'],
    );
    check();
    assert.doesNotMatch(JSON.stringify(contextParts(p, '小鱼', [])), /录音棚改从西门进/);
    const saved = c.chat[0].mes;
    c.chat[0].mes = '出发了。';
    p.sync();
    check();
    c.chat[0].mes = saved;
    p.sync();
    assert.match(render('groupThread', '夜宵群'), /奶茶/);
    check();
    assert.ok(p.restart(p.serial));
    assert.equal(inboxItems(p, '论坛').length, 0);
    check();
});

test('主模型写的角色自用外卖只供旁观，骑手和进度随楼更新，其他私聊和推荐不会获知', async () => {
    const { p, add, story, calls } = fixture();
    add({
        type: 'food',
        from: '角色',
        recipient: '角色',
        title: '菌菇粥',
        store: '老街粥铺',
        price: 25,
        rider: '张师傅',
        eta: '10:30',
        status: '已下单',
    });
    const [order] = p.world.orders('food');
    assert.equal(order.recipient, p.main);
    assert.equal(p.unbox().length, 0);
    assert.deepEqual(p.world.orderActions(order), []);
    add({ type: 'food', from: '骑手', order: order.id, status: '配送中' });
    const [next] = p.world.orders('food');
    assert.equal(next.from, p.main);
    assert.equal(next.status, '配送中');
    for (const txt of [story(), JSON.stringify(contextParts(p, p.main, []))]) {
        for (const t of ['菌菇粥', '收件人 沈砚', '张师傅', '预计送达 10:30', '配送中'])
            assert.equal(txt.split(t).length, 2, t);
        assert.doesNotMatch(txt, /已下单|未查看/);
    }
    for (const txt of [contextParts(p, '小鱼', []), contextParts(p, p.main, [], [], p.timeline, 'xhs')])
        assert.doesNotMatch(JSON.stringify(txt), /菌菇粥|张师傅/);
    assert.equal(calls.length, 0);
    p.setup({ api: { storyFloors: 1 } });
    add();
    assert.doesNotMatch(story(), /菌菇粥/);
    assert.equal(p.world.orders('food')[0].title, '菌菇粥');
});

test('论坛和豆瓣仅展示对应的单篇，桌面不出列表，通知不串帖，浏览不回传', () => {
    const { p, render, add, calls, story } = fixture();
    for (const [type, channel] of [['forum', '论坛'], ['douban', '豆瓣小组']]) {
        add(
            { type, title: '较早的通知', notify: true, from: '甲' },
            { type, title: '最新一篇', from: '乙', replies: 21, comments: [
                { from: '阿明', time: '17:24', text: '校门关了' },
                { from: '楼主', text: '我在等车', quote: '校门关了', replyTo: 2 },
            ] },
        );
        const [first] = inboxItems(p, channel);
        const latest = render('inbox', channel);
        assert.match(latest, /最新一篇.*17:24.*校门关了.*我在等车/s);
        assert.doesNotMatch(latest, /较早的通知|inbox-row|textarea|<input|只看楼主|搜索|talk-search/);
        assert.deepEqual([...latest.matchAll(/data-act="([^"]+)"/g)].map((m) => m[1]), ['back']);
        if (type === 'forum') {
            assert.match(latest, /21 回复.*回复 2 楼.*校门关了/s);
        } else {
            assert.match(latest, /全部回应 21.*<blockquote>校门关了<\/blockquote>/s);
            assert.doesNotMatch(latest, /2 楼/);
        }
        const targeted = render('inboxItem', channel, first.id);
        assert.match(targeted, /较早的通知/);
        assert.doesNotMatch(targeted, /最新一篇|校门关了/);
        assert.doesNotMatch(story(), /较早的通知|最新一篇|校门关了/);
    }
    assert.equal(calls.length, 0);
});

test('旁观群从微信列表直达这一次的气泡，不建已读、不积累历史，重选楼层恢复原画面', () => {
    const { p, c, add, calls, notices, render, story } = fixture();
    add(group({ from: '助理', text: '旧场景', member: false, notify: true }));
    add(group({ from: '小鱼', text: '出发了吗' }), group({ from: '阿楠', text: '校门口了' }));
    const row = render('list');
    assert.match(row, /data-act="groupThread" data-arg="夜宵群"/);
    assert.match(row, /校门口了/);
    const before = [...p.read];
    const page = render('groupThread', '夜宵群');
    assert.match(page, /出发了吗.*校门口了/s);
    assert.doesNotMatch(page, /旧场景|textarea|groupSend|仅供旁观|已加入群聊/);
    assert.deepEqual([...p.read], before);
    assert.deepEqual(p.unbox(), []);
    assert.equal(groupDraft(p, '夜宵群', true), undefined);
    assert.equal(p.db.turns.length, 0);
    assert.equal(p.timeline.stream.some((e) => e.channel === '微信群'), false);
    assert.equal(notices.some(([type]) => type === 'incoming'), false);
    assert.doesNotMatch(story(), /校门口了|出发了吗|旧场景/);
    c.chat.pop();
    p.sync();
    assert.match(render('groupThread', '夜宵群'), /旧场景/);
    assert.equal(calls.length, 0);
});

test('同名群从旁观到入群再到退群，旁观内容与参与期间的记录隔离', () => {
    const { p, c, add, render, story } = fixture();
    const page = () => render('groupThread', '夜宵群');
    add(group({ member: false, text: '旁观甲' }));
    add(group({ member: true, text: '加入第一句' }));
    add(group({ text: '加入第二句' }));
    assert.doesNotMatch(page(), /旁观甲/);
    assert.match(page(), /加入第一句.*加入第二句.*groupSend/s);
    add(group({ member: false, text: '旁观乙' }));
    assert.doesNotMatch(page(), /加入第一句|加入第二句|旁观甲|groupSend/);
    assert.match(page(), /旁观乙/);
    assert.doesNotMatch(story(), /旁观甲|旁观乙/);
    assert.match(story(), /加入第一句.*加入第二句/s);
    c.chat.pop();
    p.sync();
    assert.match(page(), /加入第一句.*加入第二句.*groupSend/s);
});
