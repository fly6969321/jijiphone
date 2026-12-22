import test from 'node:test';
import assert from 'node:assert/strict';
import { Phone } from '../phone.js';
import { conversationContext } from '../context.js';
import { appShare } from '../shares.js';
import { socialRound } from '../world.js';
import { view } from '../views.js';
import { AppUI } from '../world-view.js';
import { inboxItems } from '../inbox.js';
import { momentRef } from '../moments.js';
import { pageText, writePage } from '../prompt-book.js';
import { onlinePrompt, storyPrompt } from '../online-rules.js';

function setup() {
    const calls = [];
    const c = {
        name1: '小迟',
        name2: '沈砚',
        chatId: 'current',
        chatMetadata: {},
        extensionSettings: {},
        chat: [],
        generateQuietPrompt: async ({ quietPrompt }) => {
            calls.push(quietPrompt);
            return JSON.stringify(c.answer ?? { messages: ['好'] });
        },
        generateRaw: async () => assert.fail('浏览剧情内容不应调用推荐模型'),
    };
    const p = new Phone(() => c);
    const add = (...items) => {
        const i = c.chat.length;
        const mes = '下雨了。' + items.map((item) => '<!--JJPHONE ' + JSON.stringify(item) + '-->').join('');
        c.chat.push({ name: p.main, mes, send_date: String(i) });
        p.sync(i, true);
    };
    const story = () => {
        const rows = structuredClone(c.chat);
        p.intercept(rows, 32000, 'normal');
        return rows.map((e) => e.mes).join('\n');
    };
    const send = async (text, who = p.main) => {
        p.stage(who, text);
        await p.send(who);
        return calls.at(-1);
    };
    return { c, p, w: p.world, calls, story, add, send, round: () => socialRound(p.timeline, p.me) };
}

for (const source of ['正文', '微信']) {
    test(source + '发的朋友圈保留好友点赞和楼中回复，玩家评论只给下一轮，角色可直接回原帖', async () => {
        const { p, c, add, send, round, calls, story } = setup();
        const post = {
            text: '最后一班船',
            likes: ['小鱼', '小鱼', '小迟', '玩家'],
            comments: [
                { from: '小鱼', text: '走哪个门' },
                { from: '角色', text: '从北门走', replyTo: '小鱼' },
                { from: '用户', text: '冒名评论' },
            ],
        };
        if (source === '微信') {
            add();
            c.answer = { messages: ['发了'], moment: post };
            await send('发个朋友圈');
        } else add({ type: 'moment', from: '角色', ...post });
        assert.equal(calls.length, source === '微信' ? 1 : 0);
        assert.equal(round(), null);
        p.attach();
        assert.match(conversationContext(p, p.main), /沈砚 发朋友圈 "最后一班船"/);
        assert.match(story(), /沈砚 发朋友圈 "最后一班船"/);
        const [original] = p.timeline.moments.values();
        const thread = () => p.timeline.stream.filter((e) => e.post === original.id);
        assert.deepEqual(
            thread().map((e) => e.from),
            ['小鱼', '小鱼', '沈砚'],
        );
        assert.equal(thread().at(-1).replyTo, '小鱼');
        const page = view({ p, route: 'moments' });
        assert.match(page, /moment-likes.*小鱼/s);
        assert.match(page, /沈砚<\/b> 回复 <b>小鱼<\/b>：从北门走/);
        assert.doesNotMatch(page, /冒名评论/);
        assert.equal(round(), null);
        assert.ok(p.social('comment', '北门修路了呀', original, thread()[1].id));
        const ref = momentRef(original);
        assert.match(round().text, /最后一班船.*回复 @小鱼.*走哪个门.*北门修路了呀/);
        const response = { from: '角色', post: ref, comment: '那我们换东门', replyTo: '小迟' };
        if (source === '微信') {
            assert.equal(story().split('北门修路了呀').length, 2);
            add({ type: 'momentInteraction', ...response });
        } else {
            c.answer = { messages: ['看到啦'], momentInteractions: [response] };
            assert.equal((await send('看到了吗')).split('北门修路了呀').length, 2);
        }
        p.attach();
        assert.equal(round(), null);
        assert.equal(thread().at(-1).text, '那我们换东门');
        assert.equal(thread().at(-1).replyTo, p.me);
        assert.doesNotMatch(story(), /北门修路了呀|走哪个门|那我们换东门/);
        c.answer = { messages: ['好'] };
        assert.doesNotMatch(await send('晚安'), /北门修路了呀|走哪个门/);
    });
}

test('发帖格式和自定义段落可共存，逐项用正文生成的 JSON 实测四个界面', () => {
    const { p, add, calls, round } = setup();
    const old = { chat: '我的微信口吻', story: '我的正文规则', moment: '我自定义的朋友圈', sticker: '' };
    const edits = structuredClone(old);
    p.setup({ onlineRules: edits });
    const online = () => onlinePrompt(p, p.main, { inputs: ['刚发的微博'] });
    assert.match(online(), /我的微信口吻/);
    assert.match(online(), /我自定义的朋友圈/);
    assert.match(online(), /"moment".*"likes".*"comments"/);
    assert.doesNotMatch(online(), /"type":"mail"|JJPHONE/);
    assert.match(storyPrompt(p, p.me), /我的正文规则/);
    const examples = pageText('正文', edits)
        .split('\n')
        .filter((line) => /^<!--JJPHONE \{"type":"(group|forum|douban|mail)"/.test(line))
        .map((line) => line.slice('<!--JJPHONE '.length, -3));
    assert.equal(examples.length, 4);
    add(...examples.map((line) => JSON.parse(line.replace('发言人', '助理').replace('收件人', '小迟').replace('楼主昵称', '青松'))));
    for (const channel of ['微信群', '论坛', '豆瓣小组', '邮件']) {
        const [record] = inboxItems(p, channel);
        assert.ok(record, channel);
        if (channel === '微信群') assert.equal(record.member, false);
        else {
            const html = view({ p, route: 'inboxItem', channel, inboxId: record.id });
            if (channel === '邮件') assert.match(html, /邮件正文.*附件名/s);
            else {
                assert.ok(html.includes(record.likes + ' 赞'));
                assert.ok(html.includes(record.comments[0].likes + ' 赞'));
            }
        }
    }
    assert.equal(calls.length, 0);
    assert.equal(round(), null);
    writePage('微信', edits, pageText('微信', edits).replace('一起写好点赞和留言', '我写的点赞规则'));
    writePage('正文', edits, pageText('正文', edits).replace('邮件正文', '我写的邮件'));
    for (const [key, text] of Object.entries(old)) assert.equal(edits[key], text);
    p.setup({ onlineRules: edits });
    assert.match(online(), /我写的点赞规则/);
    assert.match(storyPrompt(p, p.me), /我写的邮件/);
    assert.doesNotMatch(online(), /我写的邮件/);
    assert.doesNotMatch(storyPrompt(p, p.me), /我写的点赞规则/);
});

test('点开剧情热搜直接读主模型的微博，浏览不回传，收藏和转发等确认后才传一轮', async () => {
    const { p, w, add, send, calls, round, story } = setup();
    const topic = '轮渡停航';
    add(
        { type: 'hot', title: topic },
        {
            type: 'weibo',
            topic,
            from: '港城轮渡',
            text: '明早恢复',
            likes: 19,
            comments: [
                { from: '小鱼', text: '几点？' },
                { from: '博主', text: '七点', replyTo: '小鱼' },
            ],
        },
        { type: 'xhs', from: '海盐', title: '港口咖啡', text: '还有豆浆', likes: 7, notify: false },
    );
    const ui = new AppUI({ p, route: 'weibo' });
    ui.tab = 'hot';
    ui.topic = topic;
    let refresh = 0;
    w.generate = () => refresh++;
    ui.ensure();
    assert.equal(refresh, 0);
    assert.equal(w.chart().titles[0], topic);
    const [wb] = w.discussion(topic),
        [note] = w.catalog('xhs');
    assert.equal(wb.likes, 19);
    assert.equal(w.state(wb).comments.at(-1).from, wb.from);
    assert.equal(w.state(wb).comments.at(-1).replyTo, '小鱼');
    ui.enter(wb.id);
    ui.render();
    assert.equal(round(), null);
    assert.equal(calls.length, 0);
    assert.ok(w.act('xhs', note.id, 'save'));
    assert.ok(w.publish('weibo', '', '早起！', '', wb.id));
    assert.match(round().text, /转发了 @港城轮渡 的微博/);
    assert.match(round().text, /收藏了海盐的「港口咖啡」/);
    assert.match(round().text, /早起！.*明早恢复/);
    assert.match(story(), /早起！/);
    add();
    assert.equal(round(), null);
    assert.ok(w.state(note).saved);
    assert.ok(p.stage('小鱼', appShare(note)));
    assert.equal(round(), null);
    await p.send('小鱼');
    assert.match(round().text, /向 小鱼 转发了.*港口咖啡/);
    assert.match(await send('吃早餐吗'), /向 小鱼 转发了/);
    assert.equal(round(), null);
    assert.doesNotMatch(story(), /向 小鱼 转发了|收藏了海盐|转发了 @港城轮渡/);
    assert.ok(p.stage(p.main, appShare(note)));
    await p.send(p.main);
    assert.equal(calls.at(-1).split('港口咖啡').length, 2);
    assert.equal(round(), null);
});

test('问起角色自己的朋友圈时才附上原有互动，其他人、旧分支和已回传的留言不混进来', async () => {
    const { p, c, add, send, story, round } = setup();
    add({
        type: 'moment',
        from: '角色',
        text: '下雨了',
        likes: ['阿禾'],
        comments: [{ from: '小鱼', text: '别忘带伞' }],
    });
    assert.doesNotMatch(story(), /别忘带伞/);
    const [post] = p.timeline.moments.values();
    p.social('comment', '我去接你', post);
    await send('出门了吗');
    assert.equal(round(), null);
    const question = '你朋友圈谁点赞了，评论都说什么？';
    const answer = await send(question);
    assert.match(answer, /阿禾点赞.*小鱼：别忘带伞/);
    assert.doesNotMatch(answer, /我去接你/);
    assert.doesNotMatch(await send('吃饭啦'), /别忘带伞/);
    assert.doesNotMatch(await send('你的微博有谁点赞？'), /别忘带伞/);
    assert.doesNotMatch(await send(question, '小夏'), /别忘带伞/);
    c.chat.push({ name: p.me, is_user: true, mes: question, send_date: '2' });
    p.sync();
    assert.match(story(), /阿禾点赞.*小鱼：别忘带伞/);
    c.chat[0].mes = '晴天。';
    p.sync();
    assert.doesNotMatch(story(), /别忘带伞|阿禾点赞/);
});

test('正文只写屏幕上看到的热搜词，不拉取榜单或讨论；点加载才向手机模型请求该话题', () => {
    const { p, c, add, w, round, calls } = setup();
    const prompt = storyPrompt(p, p.me);
    const example = JSON.parse(prompt.match(/<!--JJPHONE (\{"type":"hot".*?\})-->/)[1]);
    assert.deepEqual(Object.keys(example), ['type', 'titles']);
    assert.doesNotMatch(prompt, /再给这条热搜|每篇加 "topic"|恰好50个|只围绕给出的热搜词/);
    const topic = '今晚港口有烟花';
    const second = '轮渡提前停运';
    const titles = [topic, second, '#' + topic + '#', '<script>', null];
    add({ ...example, titles });
    c.chat[0].mes = '微博热搜上#' + second + '#。' + c.chat[0].mes;
    p.sync();
    assert.equal(w.events('weibo').length, 1);
    const trend = w.events('weibo')[0];
    assert.equal(trend.kind, 'trend');
    assert.equal(w.catalog('weibo').length, 0);
    const requests = [];
    w.generate = (...args) => requests.push(args);
    const ui = new AppUI({ p, route: 'weibo', paint() {}, dismiss() {}, $: () => ({ scrollTop: 0 }) });
    ui.enter(trend.id);
    ui.ensure();
    assert.equal(ui.tab, 'hot');
    const board = w.chart();
    assert.deepEqual(board.titles.slice(0, 2), [topic, second]);
    assert.equal(board.titles.length, 50);
    assert.equal(board.titles.filter((title) => title === topic).length, 1);
    const list = ui.render();
    assert.equal(list.match(/data-act="w-topic"/g).length, 50);
    assert.doesNotMatch(list, /<script>|wb-pinned/);
    ui.act('w-topic', topic);
    assert.match(ui.render(), /加载话题微博/);
    assert.equal(round(), null);
    assert.equal(calls.length, 0);
    assert.equal(requests.length, 0);
    ui.act('w-moretopic', '');
    assert.deepEqual(requests, [['weibo', '', '', { topic }]]);
    add({ type: 'hot', title: '港口烟花延期' });
    assert.equal(w.chart().titles[0], '港口烟花延期');
    assert.ok(!w.chart().titles.includes(topic));
    c.chat.pop();
    p.sync();
    assert.deepEqual(w.chart().titles.slice(0, 2), [topic, second]);
    c.chat[0].mes = '没有看手机。';
    p.sync();
    assert.equal(w.chart().id, undefined);
    assert.ok(!w.chart().titles.includes(second));
});

test('正文短信的收发示例可直接解析，保留已改的提示词，收到才提示，点开短信后不代发回复', () => {
    const { p, add, calls, round } = setup();
    const custom = {
        story: '自写的正文',
        storyOther: '自写的通知',
        storyInbox: '我的邮件格式',
        storyPosts: '我的动态格式',
        chat: '我的微信规则',
    };
    const edits = { ...custom };
    p.setup({ onlineRules: edits });
    const prompt = storyPrompt(p, p.me);
    for (const text of [custom.story, custom.storyOther, custom.storyInbox, custom.storyPosts])
        assert.ok(prompt.includes(text));
    assert.doesNotMatch(onlinePrompt(p, p.main, { inputs: ['你好'] }), /"type":"sms"/);
    const sms = [...prompt.matchAll(/\{"type":"sms".*?\}/g)].map((m) => JSON.parse(m[0]));
    assert.equal(sms.length, 2);
    assert.equal(sms[1].from, p.me);
    add({ ...sms[0], from: '10688', text: '门口见' }, { ...sms[1], to: '10688', text: '等我一下' });
    assert.deepEqual(
        p.unbox().map((e) => [e.channel, e.from, e.text]),
        [['短信', '10688', '门口见']],
    );
    assert.equal(p.history(p.main).length, 0);
    const html = view({ p, route: 'smsThread', smsWho: '10688' });
    assert.match(html, /门口见.*sms-bubble outgoing.*等我一下/s);
    assert.doesNotMatch(html, /确认发送|textarea/);
    assert.equal(p.unbox().length, 0);
    assert.equal(calls.length, 0);
    assert.equal(round(), null);
    writePage('正文', edits, pageText('正文', edits).replace('每条单独写', '一条一个事件'));
    for (const [key, value] of Object.entries(custom)) assert.equal(edits[key], value);
    assert.match(edits.storySms, /一条一个事件/);
});
