import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { Phone } from '../phone.js';
import { resolveApi, saveApi } from '../api.js';
import { scanLore, recentStory, recentPhone } from '../context.js';

const role = '角色开始' + '风'.repeat(30000) + '<设定>角色末尾</设定>';
const user = '玩家开始' + '云'.repeat(16000) + '玩家末尾';
const story = '上楼' + '雨'.repeat(6000) + '正文末尾';
const msg = '晚安' + '雪'.repeat(3200) + '微信末尾';
const marker = (...data) => '<!--JJPHONE ' + JSON.stringify(data) + '-->';
const reply = '{"messages":["收到"]}';
function setup(text = story) {
    const books = [],
        requests = [],
        tips = [];
    const c = {
        chatId: 'one',
        characterId: 0,
        name1: '迟迟',
        name2: '阿晏',
        chatMetadata: { world_info: 'chat' },
        characters: [
            {
                name: '阿晏',
                avatar: 'A.png',
                data: {
                    extensions: { world: 'card' },
                    system_prompt: '角色系统',
                    post_history_instructions: '角色后置',
                },
            },
        ],
        getCharacterCardFields: () => ({
            description: role,
            personality: '角色性格原文',
            scenario: '场景原文',
            persona: user,
            mesExamples: '示例原文',
            charDepthPrompt: '深度原文',
            creatorNotes: '角色备注',
            firstMessage: '首个开场',
            alternateGreetings: ['备选甲', '备选乙'],
        }),
        powerUserSettings: { persona_description_lorebook: 'persona' },
        tagMap: { 'A.png': ['T'] },
        extensionSettings: {
            connectionManager: { profiles: [{ id: 'p', mode: 'cc', api: 'custom', model: 'mini' }] },
        },
        chat: [
            {
                name: '阿晏',
                mes:
                    text +
                    '<think>隐藏的思考</think>' +
                    marker(
                        { type: 'msg', from: '阿晏', text: msg },
                        { type: 'msg', from: '他人', text: '无关联系人的微信' },
                    ),
                send_date: 'today',
            },
        ],
        maxContext: 64000,
        loadWorldInfo: () => assert.fail('手机不应绕过酒馆扫描直接读取世界书文件'),
        getWorldInfoPrompt: async (chat, budget, dry, globals) => {
            books.push({ chat, budget, dry, globals });
            const selected = chat.join('\n').includes('小笼包') ? '绿灯命中' : '';
            const before = '蓝灯常驻' + '水'.repeat(8000) + '条目末尾';
            return {
                worldInfoString: before + selected,
                worldInfoBefore: before,
                worldInfoAfter: selected,
                worldInfoExamples: [{ content: '已触发示例' }],
                worldInfoDepth: [{ depth: 3, entries: ['已触发深度'] }],
                anBefore: ['已触发作者注释'],
                anAfter: [],
                outletEntries: { time: ['已触发出口'] },
            };
        },
        ConnectionManagerRequestService: {
            sendRequest: async (id, messages) => {
                requests.push(messages.map((m) => m.content).join('\n'));
                return { content: reply };
            },
        },
        generateRaw: async ({ systemPrompt, prompt }) => {
            requests.push(systemPrompt + '\n' + prompt);
            return '[]';
        },
    };
    const p = new Phone(
        () => c,
        (k, v) => {
            if (k === 'tip') tips.push(v);
        },
    );
    p.worldInfo = { world_info_include_names: true };
    return { p, c, requests, books, tips };
}
function verify(text, expected = story, standalone = true) {
    for (const part of [
        role,
        user,
        expected,
        msg,
        '角色性格原文',
        '场景原文',
        '示例原文',
        '深度原文',
        '角色系统',
        '角色后置',
        '角色备注',
    ])
        assert.ok(text.includes(part), part.slice(-16));
    for (const expected of ['蓝灯常驻', '条目末尾', '已触发示例', '已触发深度', '已触发作者注释', '已触发出口'])
        assert.equal(text.split(expected).length, standalone ? 2 : 1, expected);
    assert.ok(!/首个开场|备选甲|备选乙|隐藏的思考|排除项|无关联系人的微信|不要发送的草稿|咕叽Phone资料|unrelated-世界/.test(text));
}

test('酒馆档案忽略旧预算，完整发送长设定、关联世界书、正文和当前联系人的微信', async () => {
    const { p, requests, books } = setup();
    p.prefs.api = { mode: 'profile', profile: 'p', budget: 1000 };
    p.stage('他人', '不要发送的草稿');
    p.stage(p.main, '下一句');
    await p.send(p.main);
    assert.equal(requests.length, 1);
    assert.equal(books.length, 1);
    const { chat, budget, dry, globals } = books[0];
    assert.equal(budget, 64000);
    assert.equal(dry, true);
    assert.equal(globals.trigger, 'normal');
    assert.equal(globals.characterDescription, role);
    assert.equal(globals.personaDescription, user);
    assert.ok(chat[0].startsWith('阿晏: ' + story));
    assert.ok(chat[0].includes(msg) && chat[0].includes('下一句'));
    assert.ok(!/不要发送的草稿|无关联系人的微信|红包|语音|示例原文|隐藏的思考/.test(chat.join('')));
    assert.ok(!requests[0].includes('绿灯命中'));
    verify(requests[0]);
    assert.ok(requests[0].includes('下一句'));
    assert.equal(p.history(p.main).at(-1).text, '收到');
    p.stage(p.main, '去吃小笼包吧');
    await p.send(p.main);
    assert.equal(requests[1].split('绿灯命中').length, 2);
});
test('连接档案和世界书扫描继续按原设置取私聊，界面恢复的楼层不参与', async () => {
    const { p, c, requests, books } = setup('今天下雨。');
    p.prefs.api = { mode: 'profile', profile: 'p', phoneMessages: 2, storyFloors: 1 };
    c.chat = ['较早的微信', '最近第一条', '小笼包的暗号', '最近第二条'].map((text, i) => ({
        name: p.main, send_date: '楼' + i, is_system: i === 2,
        mes: '路口等车。' + marker({ type: 'msg', from: p.main, text }),
    }));
    p.sync();
    assert.equal(p.history(p.main).length, 4);
    p.stage(p.main, '收到啦');
    await p.send(p.main);
    assert.equal(requests.length, 1);
    assert.match(requests[0], /最近第一条[^]*最近第二条/);
    assert.doesNotMatch(requests[0] + books[0].chat.join(''), /较早的微信|小笼包的暗号|绿灯命中/);
    assert.equal(p.history(p.main).length, 6);
});

test('按有效楼层和实际私聊条数独立计数，0 取全部，设置不设字数上限', () => {
    const { p, c } = setup();
    c.chat = Array.from({ length: 65 }, (_, i) => ({
        mes: '楼层' + i + marker({ type: 'msg', from: p.main, text: '私聊' + i }),
        send_date: String(i),
        name: p.main,
    }));
    c.chat.push({ is_system: true, mes: '系统消息' }, { name: p.main, mes: '<think>只有思考</think>' });
    p.refresh();
    assert.equal(recentStory(p).length, 12);
    assert.equal(recentPhone(p, p.main).length, 48);
    saveApi(p, { mode: 'main', storyFloors: '1', phoneMessages: '2', budget: 900 });
    assert.equal(p.prefs.api.budget, undefined);
    assert.deepEqual(
        recentStory(p).map((e) => e.text),
        ['楼层64'],
    );
    assert.deepEqual(
        recentPhone(p, p.main).map((e) => e.ix),
        [63, 64],
    );
    saveApi(p, { mode: 'main', storyFloors: 0, phoneMessages: 0 });
    assert.equal(recentStory(p).length, 65);
    assert.equal(recentPhone(p, p.main).length, 65);
    assert.throws(() => resolveApi(c, { mode: 'main', storyFloors: -1 }));
    assert.throws(() => resolveApi(c, { mode: 'main', phoneMessages: 1.5 }));
});
test('小红书、微博随机推荐可精简，指定搜索、评论、剧情和微信提及均读取完整上下文', async () => {
    for (const app of ['xhs', 'weibo']) {
        const { p, c, requests, books } = setup();
        const w = p.world;
        p.draft(p.main).text = '不要发送的草稿';
        await w.generate(app);
        assert.equal(books.length, 1);
        assert.ok(requests[0].includes('蓝灯常驻'));
        assert.doesNotMatch(books[0].chat.join(''), /微信末尾|无关联系人的微信|不要发送的草稿/);
        assert.doesNotMatch(requests[0], /微信末尾|无关联系人的微信|不要发送的草稿/);
        assert.ok(!requests[0].includes('玩家末尾'));
        await w.generate(app, '阿晏');
        verify(requests.at(-1));
        const mention = app === 'xhs' ? '小红书' : '微博';
        c.chat.push({ mes: '你看到他打开' + mention + '。', name: p.main, send_date: 'later' });
        await w.generate(app);
        verify(requests.at(-1));
        c.chat.pop();
        c.chat.push({
            mes: '手机亮了' + marker({ type: 'msg', from: p.main, text: '要去' + mention + '发个帖子' }),
            name: p.main,
            send_date: 'after',
        });
        await w.generate(app);
        verify(requests.at(-1));
        c.chat.pop();
        p.refresh();
        w.publish(app, '假日', '去公园散步');
        await w.generate(app, '', w.catalog(app)[0].id);
        verify(requests.at(-1));
        assert.ok(requests.at(-1).includes('去公园散步'));
    }
});
test('主模型和正文补齐缺失资料，原生预设已有的长设定只出现一次，其他请求不受影响', async () => {
    const { p, c, books } = setup();
    const bus = (c.eventSource = new EventEmitter());
    c.mainApi = 'openai';
    c.eventTypes = { CHAT_COMPLETION_PROMPT_READY: 'ready' };
    const read = (prompt) => {
        const data = { chat: [{ content: role }, { content: [{ text: prompt }] }] };
        bus.emit('ready', data);
        return data.chat[1].content[0].text;
    };
    let captured;
    c.generateQuietPrompt = async ({ quietPrompt }) => {
        assert.equal(read('其他生成'), '其他生成');
        let scan = '';
        c.setExtensionPrompt = (_, s, position, depth, include) => {
            if (position === -1 && include) scan = s;
        };
        const core = structuredClone(c.chat);
        p.intercept(core, 64000, 'quiet');
        assert.equal(scan, '晚安');
        assert.ok(core.at(-1).mes.includes(msg));
        assert.ok(!core.at(-1).mes.includes('无关联系人的微信'));
        assert.doesNotMatch(quietPrompt, /红包|语音/);
        captured = read(quietPrompt);
        return reply;
    };
    p.stage(p.main, '晚安');
    await p.send(p.main);
    assert.ok(!captured.includes(role));
    verify(role + captured, story, false);
    assert.ok(captured.includes('红包'));
    assert.equal(bus.listenerCount('ready'), 0);
    let instructions;
    c.setExtensionPrompt = (_, s) => {
        instructions = s;
    };
    c.chat.push({ mes: '让阿晏发个小红书笔记', name: p.me, is_user: true, send_date: 'now' });
    await p.intercept(structuredClone(c.chat), 1024, 'normal');
    const result = read(instructions);
    verify(role + result, story, false);
    assert.equal(books.length, 0);
    assert.ok(!result.includes(role));
    p.clearPrompt();
    assert.equal(bus.listenerCount('ready'), 0);
});
test('世界书读取失败保留待发，异步切换聊天后不向模型发送先前的上下文', async () => {
    const { p, c, requests, tips } = setup();
    saveApi(p, { mode: 'profile', profile: 'p' });
    p.stage(p.main, '等我一下');
    c.getWorldInfoPrompt = async () => null;
    await p.send(p.main);
    assert.ok(tips.some((s) => s.includes('世界书')));
    assert.deepEqual(p.draft(p.main).queue, ['等我一下']);
    let resolve;
    const gate = new Promise((r) => (resolve = r));
    c.getWorldInfoPrompt = () => gate;
    const task = p.send(p.main);
    c.chatId = 'two';
    c.chatMetadata = {};
    p.attach();
    resolve({ entries: {} });
    await task;
    assert.equal(requests.length, 0);
});

test('推荐中出现角色也不重发，使用已给出的场景资料，旧开关不影响结果', async () => {
    for (const autoFill of [true, false]) {
        const { p, c, requests } = setup();
        p.prefs.autoFill = autoFill;
        c.generateRaw = async ({ systemPrompt }) => {
            requests.push(systemPrompt);
            const text = systemPrompt.includes('玩家末尾') ? '完整动态' : '精简动态';
            return JSON.stringify(
                Array.from({ length: 6 }, (_, i) => ({
                    from: '路人',
                    title: '海边',
                    text: text + i,
                    comments: [
                        { from: '小吴', text: '哪一天' },
                        { from: '{{char}}', text: '周末' },
                    ],
                })),
            );
        };
        await p.world.generate('xhs');
        assert.equal(requests.length, 1);
        assert.ok(!requests[0].includes('玩家末尾'));
        const posts = p.world.catalog('xhs');
        assert.equal(posts.length, 6);
        assert.ok(posts.every((post) => post.text.startsWith('精简动态')));
    }
});

test('候选帖子与搜索词参与扫描，生成指令不触发绿灯，扫描后还原作者注释', async () => {
    const { p, c, requests, books } = setup();
    await p.world.generate('xhs', '小笼包');
    assert.ok(requests[0].includes('绿灯命中'));
    assert.ok(!books[0].chat.join('').includes('小红书笔记'));
    p.world.publish('xhs', '去吃早茶', '附近的小笼包好吃吗');
    await p.world.generate('xhs', '', p.world.catalog('xhs')[0].id);
    assert.ok(requests[1].includes('绿灯命中'));
    const original = { value: '原注释' };
    c.extensionPrompts = { '2_floating_prompt': original };
    c.getWorldInfoPrompt = async () => {
        c.extensionPrompts['2_floating_prompt'] = { value: '注释前\n原注释\n注释后' };
        return { anBefore: ['注释前'], anAfter: ['注释后'] };
    };
    const entries = await scanLore(p, p.main, '');
    assert.deepEqual(
        entries.map((e) => e.text),
        ['注释前', '注释后'],
    );
    assert.equal(c.extensionPrompts['2_floating_prompt'], original);
});

test('独立微信只读正文中的反应，旁观群聊和旧要事不触发世界书、不重发、不多请求', async () => {
    const { p, c, requests, books } = setup('他看了一眼工作群。');
    p.prefs.api = { mode: 'profile', profile: 'p', storyFloors: 1 };
    c.chat[0].mes += marker({
        type: 'group',
        member: false,
        members: ['角色', '助理'],
        title: '录音工作群',
        from: '助理',
        text: '棚里换了咖啡豆，明天提早一小时来',
        memory: '周五八点录音',
    });
    p.sync(0, true);
    assert.deepEqual(requests, []);
    assert.deepEqual(books, []);
    p.stage(p.main, '吃饭了吗');
    await p.send(p.main);
    assert.equal(requests.length, 1);
    assert.match(requests[0], /他看了一眼工作群/);
    assert.doesNotMatch(requests[0], /录音工作群|咖啡豆|周五八点录音/);
    assert.doesNotMatch(books[0].chat.join(''), /咖啡豆/);
    const start = requests[0].indexOf('以下是迟迟这次发来的微信');
    assert.ok(start > requests[0].indexOf('他看了一眼工作群'));
    assert.match(requests[0].slice(start), /吃饭了吗/);
    assert.doesNotMatch(requests[0].slice(start), /咖啡豆/);
    c.chat.push({ name: p.main, send_date: 'later', mes: '他又翻了一页书。' });
    p.sync(1, true);
    p.stage(p.main, '晚安');
    await p.send(p.main);
    assert.equal(requests.length, 2);
    assert.match(requests[1], /他又翻了一页书/);
    assert.doesNotMatch(requests[1], /他看了一眼工作群|周五八点录音|咖啡豆/);
    p.stage('他人', '你好');
    await p.send('他人');
    assert.equal(requests.length, 3);
    assert.doesNotMatch(requests[2], /咖啡豆|周五八点录音/);
});

test('微信连接档案只读选中的近期正文，不另附初始和备选开场。分项按出站文字计数，token 取接口返回值', async () => {
    const { p, c } = setup();
    saveApi(p, { mode:'profile', profile:'p', storyFloors:2 });
    const selected = '选中的第一楼。';
    c.chat = [{ mes:selected, name:p.main, send_date:'1' }, {mes:'好久不见。',name:p.me,is_user:true,send_date:'2'}];
    const fields = c.getCharacterCardFields();
    fields.firstMessage = '初始分支不导入。';
    fields.alternateGreetings = [selected, '未启用分支'.repeat(12000)];
    c.getCharacterCardFields = () => fields;
    c.getWorldInfoPrompt = async () => ({
        worldInfoString: '台风天停航。' + '【咕叽Phone·正文｜手机事件总则】未激活手机规则【/咕叽Phone】',
    });
    let text;
    c.extractMessageFromData = (data, type) => {
        assert.equal(type, 'openai');
        return data.choices[0].message.content;
    };
    c.ConnectionManagerRequestService.sendRequest = async (id, messages, length, opts) => {
        assert.equal(opts.extractData, false);
        assert.equal(opts.includePreset, false);
        assert.equal(opts.includeInstruct, false);
        text = messages.map(m => m.content).join('');
        return { choices:[{message:{content:reply}}], usage:{prompt_tokens:1327,completion_tokens:61} };
    };
    p.refresh();
    p.stage(p.main,'还好吗？');
    await p.send(p.main);
    assert.equal(text.split(selected).length,2);
    assert.doesNotMatch(text,/初始分支|未启用分支|未激活手机规则|备选开场白/);
    assert.equal(p.lastInput.total,text.length);
    assert.equal(p.lastInput.tokens,1327);
    assert.equal(p.lastInput.sizes['世界书'],'台风天停航。'.length);
    assert.ok(!Object.hasOwn(p.lastInput.sizes, '表情包库'));
    assert.equal(Object.values(p.lastInput.sizes).reduce((a,b)=>a+b),text.length);
    assert.doesNotMatch(JSON.stringify(p.lastInput),/台风天停航|选中的第一楼|还好吗/);
    c.chat.push({name:p.main,mes:'他合起手里的书。',send_date:'3'});
    p.refresh();
    p.stage(p.main,'走吧。');
    await p.send(p.main);
    assert.doesNotMatch(text,/选中的第一楼|初始分支|未启用分支/);
    assert.match(text,/他合起手里的书。/);
    p.attach();
    assert.equal(p.lastInput,null);
});
test('主模型微信应用最近正文范围，保留独立的微信窗口、预设和工具。0 全读，其他静默请求不裁剪', async () => {
    for (const depth of [1, 0, 12]) {
        const { p,c } = setup();
        const bus = c.eventSource = new EventEmitter();
        c.mainApi = 'openai';
        c.eventTypes = { CHAT_COMPLETION_PROMPT_READY: 'ready' };
        saveApi(p, {mode:'main',storyFloors:depth,phoneMessages:2});
        c.chat = Array.from({length:16},(_,i)=>({
            name:p.main,send_date:'d'+i, mes:'可见楼层'+i+'。' +
                (i===1 ? marker({type:'msg',text:'更早的私聊'}) : '') +
                '<think>推演过程</think><draw>隐藏绘图</draw>',
        }));
        c.chat.splice(3,0,{name:'系统',send_date:'sys',mes:'系统项',is_system:true});
        c.chat.push({name:'工具',send_date:'tool',mes:'工具记录',is_system:true,extra:{tool_invocations:[{}]}});
        const stored = structuredClone(c.chat);
        p.refresh();
        let sent;
        c.generateQuietPrompt = async ({ quietPrompt }) => {
            const core = c.chat.filter(m => !m.is_system || m.extra?.tool_invocations).map((m,index) => ({...m,index}));
            p.pending.otherRequest = true;
            const unrelated = structuredClone(core);
            p.intercept(unrelated,128000,'quiet');
            assert.equal(unrelated.length,core.length);
            p.pending.otherRequest = false;
            p.intercept(core,128000,'quiet');
            const data = { chat:[{content:'酒馆预设' + role},...core.map(m=>({content:m.mes})),{content:quietPrompt}] };
            bus.emit('ready',data);
            sent = data.chat.map(m=>m.content).join('');
            return reply;
        };
        p.stage(p.main,'走吧。');
        await p.send(p.main);
        assert.equal(sent.match(/可见楼层/g).length,depth || 16);
        assert.match(sent,/酒馆预设[^]*可见楼层15。[^]*工具记录/);
        assert.doesNotMatch(sent,/推演过程|隐藏绘图|JJPHONE|咕叽Phone资料|备选甲/);
        assert.equal(sent.split('更早的私聊').length,2);
        assert.equal(sent.length,p.lastInput.total);
        assert.deepEqual(c.chat,stored);
        const normal = structuredClone(c.chat);
        p.intercept(normal,128000,'normal');
        assert.equal(normal.length,c.chat.length);
        p.clearPrompt();
    }
});
