import test from 'node:test';
import assert from 'node:assert/strict';
import { Phone } from '../phone.js';
import { readStickerFiles } from '../sticker-files.js';
import {
    builtInSticker,
    catalog,
    customSticker,
    editSticker,
    removeSticker,
    restoreStickers,
    stickerSrc,
    uniqueName,
    webImage,
} from '../sticker-library.js';
import { onlinePrompt, ruleSections, ruleScope } from '../online-rules.js';
import { cardHtml } from '../chat-view.js';
import { applyAction, messageText } from '../messages.js';

const remote = 'https://images.invalid/happy.gif';
const local = '/user/files/jjphone-a1.gif';
function handset(reply = ['[表情包] 微笑']) {
    const prompts = [],
        story = [];
    const c = {
        chatId: 'first',
        name1: '小晴',
        name2: '阿宁',
        chatMetadata: {},
        chat: [{ name: '阿宁', mes: '一阵晚风吹过。', send_date: 'today' }],
        extensionSettings: {
            connectionManager: { profiles: [{ id: 'p', mode: 'cc', api: 'custom', model: 'mini' }] },
        },
        setExtensionPrompt: (_, text) => {
            if (text) story.push(text);
        },
        generateQuietPrompt: async ({ quietPrompt, quietImage }) => {
            assert.equal(quietImage, null);
            prompts.push(quietPrompt);
            return JSON.stringify({ messages: reply });
        },
        ConnectionManagerRequestService: {
            sendRequest: async (_, messages) => {
                prompts.push(messages.map((m) => m.content).join(''));
                return { content: JSON.stringify({ messages: reply }) };
            },
        },
    };
    const p = new Phone(() => c);
    return { c, p, prompts, story };
}
for (const mode of ['native', 'profile']) {
    test(mode + ' 微信共用表情，只向模型传已发送的单张表情，旧消息不随改名或删除变化', async () => {
        const { p, prompts, c, story } = handset([
            { type: 'sticker', name: '微笑', url: 'https://bad.invalid/x' },
        ]);
        if (mode === 'profile') p.prefs.api = { mode: 'profile', profile: 'p' };
        p.db.onlineRules = { chat: '旧聊天覆盖' };
        p.prefs.onlineRules = { chat: '{{char}}用家乡话回复{{user}}', sticker: '只在尴尬时选图' };
        p.prefs.stickers.push(customSticker('微笑', '礼貌地表达无语', remote));
        p.stage(p.main, { ...p.prefs.stickers[0] });
        await p.send(p.main);
        assert.equal(prompts.length, 1);
        assert.match(prompts[0], /阿宁用家乡话回复小晴/);
        assert.match(prompts[0], /只在尴尬时选图/);
        assert.match(prompts[0], /微笑（释义：礼貌地表达无语）/);
        assert.doesNotMatch(prompts[0], /旧聊天覆盖|回复自然简短|images.invalid|bad.invalid|data:image/);
        assert.deepEqual(p.history(p.main).map(stickerSrc), [remote, remote]);
        p.intercept(structuredClone(c.chat), 8000, 'normal');
        assert.doesNotMatch(story.at(-1), /礼貌地表达无语|表情库每项/);
        c.chat.push({ name: p.me, is_user: true, mes: '再发一个表情包吧。' });
        p.intercept(structuredClone(c.chat), 8000, 'normal');
        assert.doesNotMatch(story.at(-1), /礼貌地表达无语/);
        assert.match(story.at(-1), /"intent":/);
        assert.doesNotMatch(story.at(-1), /images.invalid|用家乡话/);
        assert.ok(editSticker(p, 0, false, '笑一下', '友好'));
        assert.ok(removeSticker(p, 0, false));
        p.prefs.stickers.push(customSticker('微笑', '全新', local));
        p.attach();
        assert.deepEqual(p.history(p.main).map(stickerSrc), [remote, remote]);
        assert.ok(p.history(p.main).every((e) => e.meaning === '礼貌地表达无语'));
        const html = cardHtml(p.history(p.main)[1], 'id', { p });
        assert.ok(html.includes(remote) && !html.includes('bad.invalid'));
    });
}
test('正文发来的表情能按名称匹配。模型给的外链无法替换图片', () => {
    const { c, p } = handset();
    p.prefs.stickers.push(customSticker('探头', '小心地看一眼', local));
    c.chat.push({
        name: p.main,
        mes:
            '他拿出手机。<!--JJPHONE ' +
            JSON.stringify([
                { type: 'sticker', from: p.main, name: '探头', media: remote },
                { type: 'msg', from: p.main, text: '[表情] 不认识', stickerUrl: remote },
            ]) +
            '-->',
    });
    p.sync();
    assert.deepEqual(p.history(p.main).map(stickerSrc), [local, '']);
    removeSticker(p, 0, false);
    p.attach();
    assert.equal(stickerSrc(p.history(p.main)[0]), local);
    assert.equal(p.history(p.main)[0].meaning, '小心地看一眼');
    c.chatId = 'other';
    c.chatMetadata = {};
    c.chat = [];
    p.attach();
    assert.equal(catalog(p).has('探头'), false);
});
test('内置表情可改名、改释义、删除和还原，同名表情不会覆盖', () => {
    const { p } = handset();
    assert.equal(catalog(p).size, 12);
    assert.equal(editSticker(p, '贴贴', true, '收到', '冲突'), false);
    assert.ok(editSticker(p, '贴贴', true, '靠近', '亲近'));
    assert.equal(builtInSticker(p, '贴贴').note, '靠近');
    assert.equal(catalog(p).get('靠近').meaning,'亲近');
    assert.ok(removeSticker(p, '贴贴', true));
    assert.ok(!catalog(p).has('靠近'));
    p.prefs.stickers.push(customSticker('靠近', '跑过去', local));
    restoreStickers(p);
    assert.equal(catalog(p).size, 13);
    assert.equal(catalog(p).get('靠近（2）').builtin, '贴贴');
    assert.equal(uniqueName('靠近', catalog(p)), '靠近（3）');
    assert.equal(editSticker(p, 0, false, '', ''), false);
    p.sessionOwner = '他人';
    assert.equal(removeSticker(p, 0, false), false);
});
test('全局规则不受本聊天覆盖，留空和恢复默认生效，角色占位符仅替换一次', () => {
    const { p } = handset();
    assert.equal(ruleScope(p), '默认');
    p.prefs.onlineRules = { chat: '全局{{char}}和{{user}}', scene: '可以见面' };
    p.db.onlineRules = { scene: '', voice: '只发语音' };
    assert.equal(ruleScope(p), '全局自定义');
    const prompt = () => onlinePrompt(p, '小鱼{{user}}', { allowScene: true });
    assert.match(prompt(), /全局小鱼\{\{user\}\}和小晴/);
    assert.match(prompt(), /可以见面/);
    assert.doesNotMatch(prompt(), /只发语音|回复自然简短/);
    p.prefs.onlineRules.scene = '';
    assert.doesNotMatch(prompt(), /可以见面/);
    p.prefs.onlineRules.scene = '可以见面';
    assert.match(prompt(), /仅输出 JSON 对象/);
    delete p.db.onlineRules;
    assert.equal(ruleScope(p), '全局自定义');
    assert.match(prompt(), /可以见面/);
    delete p.prefs.onlineRules;
    assert.ok(prompt().includes(ruleSections.scene[1]));
});
test('TXT 支持同一行名称释义和链接、换行链接、Markdown、多个文件', async () => {
    const { items, errors } = await readStickerFiles([
        new File(
            [
                '开心|喜悦|' +
                    remote +
                    '\n惊讶\nhttps://images.invalid/b.png\n![笑哭](https://images.invalid/c.png)',
            ],
            '清单.txt',
        ),
        new File(['委屈,想要安慰,https://images.invalid/d.png'], '表情.csv'),
        new File(['x'], '气鼓鼓.webp'),
        new File(['file:///etc/test'], '错误.txt'),
    ]);
    assert.deepEqual(
        items.map((e) => [e.name, e.meaning]),
        [
            ['开心', '喜悦'],
            ['惊讶', ''],
            ['笑哭', ''],
            ['委屈', '想要安慰'],
            ['气鼓鼓', ''],
        ],
    );
    assert.equal(errors.length, 1);
    assert.equal((await items.at(-1).load()).type, 'image/webp');
});
test('JSON 支持中英文键、名称映射、Base64、配套图片、逐行记录和去重', async () => {
    const { items, errors } = await readStickerFiles([
        new File(
            [
                JSON.stringify({
                    stickers: [
                        { 名称: '击掌', 释义: '加油', 图片链接: remote },
                        { 击掌: remote },
                        { 困了: { src: 'sleep.jpg', description: '晚安' } },
                        { name: '快乐', base64: 'AQID', mime: 'image/gif' },
                    ],
                }),
            ],
            '一.json',
        ),
        new File(['x'], 'sleep.jpg'),
        new File(
            [
                '{"name":"疑惑","url":"https://images.invalid/a.png"}\n{"name":"心动","url":"https://images.invalid/b.png"}',
            ],
            '二.jsonl',
        ),
    ]);
    assert.deepEqual(errors, []);
    assert.deepEqual(
        items.map((e) => e.name),
        ['击掌', '困了', '快乐', '疑惑', '心动'],
    );
    assert.equal(items[0].meaning, '加油');
    assert.equal(items[1].meaning, '晚安');
    assert.equal((await items[1].load()).type, 'image/jpeg');
    assert.equal((await items[2].load()).size, 3);
});
test('过滤危险来源和提示中的地址，撤回时不再携带释义和链接', () => {
    for (const url of [
        'javascript:alert(1)',
        'data:text/html,foo',
        'file:///tmp/a',
        'https://login:key@site.invalid/test',
        '//unknown',
    ]) {
        assert.equal(webImage(url), '');
        assert.equal(stickerSrc(customSticker('真的', '', url)), '');
    }
    const e = { ...customSticker('探头', '含义 ' + remote, remote), from: '我', to: '你', owner: '我' };
    assert.doesNotMatch(messageText(e), /images.invalid/);
    assert.ok(applyAction({ from: '我', owner: '我', to: '你', op: 'recall' }, e));
    assert.equal(stickerSrc(e), '');
    assert.doesNotMatch(messageText(e), /含义/);
});

const oldChat = (id, stickers, onlineRules) => ({
    chatId: id,
    name2: id,
    chatMetadata: {
        jijiIPhone: {
            v: 1,
            turns: [],
            drafts: [],
            read: [],
            contacts: [],
            on: true,
            stickers,
            onlineRules,
        },
    },
    chat: [{ name: id, mes: '夜色渐深。', send_date: id }],
});

test('首次打开的旧聊天合并微信规则，保留全局其他段落，恢复默认后旧覆盖不会复活', () => {
    const { c, p } = handset();
    let saves = 0;
    c.saveSettingsDebounced = () => saves++;
    p.prefs.onlineRules = { chat: '旧全局', voice: '保留声音', story: '原正文', xhs: '原小红书' };
    p.save();
    p.attach();
    assert.equal(saves, 0);
    assert.equal(p.prefs.wechatRulesMigrated, undefined);
    const a = oldChat('阿元', [], {
        chat: '{{char}}先回{{user}}',
        scene: '',
        story: '局部正文',
        xhs: '局部小红书',
    });
    const b = oldChat('小雨', [], { chat: '另一份覆盖', voice: '删掉旧音色' });
    Object.assign(c, a);
    p.attach();
    assert.equal(saves, 1);
    assert.deepEqual(p.prefs.onlineRules, {
        chat: '{{char}}先回{{user}}',
        scene: '',
        voice: '保留声音',
        story: '原正文',
        xhs: '原小红书',
    });
    assert.ok(p.prefs.wechatRulesMigrated);
    c.extensionSettings = structuredClone(c.extensionSettings);
    Object.assign(c, b);
    p.attach();
    const prompt = onlinePrompt(p, p.main, { allowScene: true });
    assert.match(prompt, /小雨先回小晴/);
    assert.doesNotMatch(prompt, /另一份覆盖|旧全局/);
    assert.equal(saves, 1);
    p.setup({ onlineRules: { story: '原正文' } });
    Object.assign(c, a);
    p.attach();
    assert.equal(p.prefs.onlineRules.chat, undefined);
    assert.doesNotMatch(onlinePrompt(p, p.main, {}), /先回小晴/);
    assert.equal(p.prefs.onlineRules.story, '原正文');
    assert.equal(saves, 2);
});

test('首个旧聊天没有单独设置就沿用原全局，随后打开其他窗口不替换', () => {
    const { c, p } = handset();
    p.prefs.onlineRules = { chat: '全局内容' };
    Object.assign(c, oldChat('一', [], undefined));
    p.attach();
    Object.assign(c, oldChat('二', [], { chat: '另一个聊天' }));
    p.attach();
    assert.equal(p.prefs.onlineRules.chat, '全局内容');
});

test('多聊天旧表情合并去重，同名不同图分别保留，改名删除重载后仍生效，历史消息不串图', () => {
    const { c, p, story } = handset();
    const a = oldChat('阿元', [customSticker('碰杯', '原图', local)]);
    const b = oldChat('小雨', [
        customSticker('碰杯', '另一张图', remote),
        customSticker('同一张', '', local),
    ]);
    for (const chat of [a, b]) {
        chat.chat[0].mes += '<!--JJPHONE {"type":"msg","from":"角色","text":"[表情包] 碰杯"}-->';
        Object.assign(c, chat);
        p.attach();
    }
    assert.deepEqual(
        p.prefs.stickers.map((x) => x.note),
        ['碰杯', '碰杯（2）'],
    );
    assert.equal(stickerSrc(p.history('小雨')[0]), remote);
    assert.equal(p.history('小雨')[0].meaning, '另一张图');
    assert.ok(editSticker(p, 1, false, '干杯', '开心'));
    assert.ok(removeSticker(p, 0, false));
    c.extensionSettings = structuredClone(c.extensionSettings);
    Object.assign(c, a);
    p.attach();
    assert.equal(stickerSrc(p.history('阿元')[0]), local);
    assert.equal(p.history('阿元')[0].meaning, '原图');
    assert.deepEqual(
        p.prefs.stickers.map((x) => x.note),
        ['干杯'],
    );
    assert.equal(stickerSrc(catalog(p).get('干杯')), remote);
    assert.ok(!catalog(p).has('碰杯'));
    assert.equal(catalog(p).get('干杯').meaning,'开心');
    const other = oldChat('小川', [customSticker('又一份', '', local)]);
    Object.assign(c, other);
    p.attach();
    assert.deepEqual(
        p.prefs.stickers.map((x) => x.note),
        ['干杯'],
    );
    Object.assign(c, {
        chatId: 'new',
        name2: '方远',
        chatMetadata: {},
        chat: [{ name: '方远', mes: '你好。' }],
    });
    p.attach();
    p.save();
    assert.equal(c.chatMetadata.jijiIPhone.stickers, undefined);
    assert.equal(p.history(p.main).length, 0);
    for (const options of [{ inputs: ['在吗'] }, { music: '随便听听' }])
        assert.doesNotMatch(onlinePrompt(p, p.main, options), /干杯|另一张图/);
    p.intercept(structuredClone(c.chat), 8000, 'normal');
    assert.doesNotMatch(story.at(-1), /干杯","开心/);
    c.chat.push({ name: p.me, is_user: true, mes: '来斗图。' });
    p.intercept(structuredClone(c.chat), 8000, 'normal');
    assert.doesNotMatch(story.at(-1), /干杯|另一张图/);
    assert.doesNotMatch(story.at(-1), /images.invalid|碰杯|另一张图/);
    Object.assign(c, b);
    p.attach();
    assert.deepEqual(
        p.prefs.stickers.map((x) => x.note),
        ['干杯'],
    );
    assert.equal(stickerSrc(p.history('小雨')[0]), remote);
    assert.equal(p.history('小雨')[0].meaning, '另一张图');
});

test('同一图片在不同旧聊天用过别名，合并后历史仍显示原图和原释义，新消息只用全局表情', () => {
    const { c, p } = handset();
    Object.assign(
        c,
        oldChat('阿元', [customSticker('点头', '同意', local), customSticker('好的', '收到', remote)]),
    );
    p.attach();
    const b = oldChat('小雨', [customSticker('好的', '没问题', local)]);
    const msg = '<!--JJPHONE {"type":"msg","from":"角色","text":"[表情包] 好的"}-->';
    b.chat[0].mes += msg;
    Object.assign(c, b);
    p.attach();
    assert.equal(p.prefs.stickers.length, 2);
    assert.equal(stickerSrc(p.history('小雨')[0]), local);
    assert.equal(p.history('小雨')[0].meaning, '没问题');
    c.chat.push({ name: '小雨', mes: '一会儿见。' + msg, send_date: 'later' });
    p.attach();
    assert.deepEqual(p.history('小雨').map(stickerSrc), [local, remote]);
    assert.equal(p.history('小雨')[1].meaning, '收到');
});

function narrated(p, c, entries) {
    const data = entries.map(fields => ({ type: 'sticker', from: p.main, ...fields }));
    const mes = '他按下发送键。\n<!--JJPHONE ' + JSON.stringify(data) + '-->\n他走向车站。';
    c.chat.push({ name: p.main, mes, send_date: 'd' + c.chat.length });
    p.sync();
}

test('同一轮主动发图，名称与释义共同匹配，图片、备用文字和原有表情在正文与私聊保持一致', () => {
    const { p, c, prompts } = handset();
    p.prefs.stickers = [
        customSticker('小狗蹭蹭', '撒娇、求抱抱', remote),
        customSticker('转圈庆祝', '收到好消息的喜悦', local),
    ];
    narrated(p, c, [
        { intent: '委屈、撒娇、求抱抱', fallback: '没图再抱抱', media: local, anchor: '他按下发送键' },
        { intent: '转圈', fallback: '好极了' },
        { intent: '透过门缝看热闹的外星人', fallback: '悄悄看一眼' },
        { intent: '气愤' },
        { intent: '围观', from: p.me, to: p.main },
    ]);
    assert.equal(prompts.length, 0);
    for (const pass of [0,1]) {
        if (pass) {
            assert.ok(removeSticker(p, 0, false));
            assert.ok(editSticker(p, 0, false, '改了名字', '旧图已换'));
            assert.ok(removeSticker(p, '气鼓鼓', true));
            p.prefs.stickers.push(customSticker('外星人', '透过门缝看热闹的外星人', local));
            c.chatMetadata = structuredClone(c.chatMetadata);
            p.attach();
        }
        const history = p.history(p.main);
        assert.equal(history.length, 5);
        assert.deepEqual(history.slice(0,2).map(stickerSrc),[remote,local]);
        assert.equal(history[0].note, '小狗蹭蹭');
        assert.equal(history[1].note, '转圈庆祝');
        assert.equal(history[0].anchor, '他按下发送键');
        assert.equal(messageText(history[0]), '[表情包] 小狗蹭蹭（释义：撒娇、求抱抱）');
        assert.equal(history[2].format, undefined);
        assert.equal(history[2].text,'悄悄看一眼');
        assert.equal(history[3].builtin,'气鼓鼓');
        assert.equal(history[4].builtin,'吃瓜');
        assert.equal(history[4].from,p.me);
        assert.ok(history.every(e => !e.fallback && !e.intent));
        const scene = p.timeline.scenes.find(x => x.who === p.main);
        assert.equal(scene.items[0].id, history[0].id);
        assert.equal(stickerSrc(scene.items[0]),remote);
        assert.equal(scene.items[2].text, '悄悄看一眼');
    }
});

for (const mode of ['native','profile']) {
    test(mode + ' 私聊、重抽和共听只各发一个请求，未选中的表情及意图不进历史', async () => {
        const reply = [{type:'sticker',intent:'撒娇、求抱抱',fallback:'给我抱一下',url:'https://bad.invalid/hijack'}];
        const {p, prompts} = handset(reply);
        if (mode === 'profile') p.prefs.api = {mode,profile:'p'};
        p.prefs.stickers = [customSticker('小狗蹭蹭','撒娇求抱抱',remote),
            customSticker('不应外传的图名','不应外传的释义',local)];
        p.stage(p.main,'晚饭想吃什么？');
        await p.send(p.main);
        assert.equal(prompts.length,1);
        assert.doesNotMatch(prompts[0],/小狗蹭蹭|撒娇求抱抱|不应外传/);
        const first=p.history(p.main).at(-1);
        assert.equal(stickerSrc(first),remote);
        assert.equal(first.text,'[表情包] 小狗蹭蹭');
        assert.ok(!Object.hasOwn(p.lastInput.sizes,'表情包库'));
        reply[0]={ type:'sticker',intent:'星际跳跃',fallback:'出发啦' };
        await p.reroll(p.main,first.id);
        assert.equal(prompts.length,2);
        assert.equal(p.history(p.main).at(-1).text,'出发啦');
        assert.ok(!p.db.stickerLinks.some(e => e.id === first.id));
        assert.doesNotMatch(prompts[1],/小狗蹭蹭|给我抱一下|不应外传/);
        p.record([{kind:'music',id:'song',from:p.me,owner:p.me,to:p.main,title:'海浪',text:'海浪'}]);
        p.listening=()=>'正在一起听《海浪》';
        reply[0]={ type:'sticker',intent:'撒娇求抱抱',fallback:'再听一次' };
        await p.send(p.main,'song');
        assert.equal(prompts.length,3);
        assert.match(prompts[2],/出发啦/);
        assert.doesNotMatch(prompts[2],/不应外传|星际跳跃|小狗蹭蹭|hijack/);
        assert.equal(stickerSrc(p.history(p.main).at(-1)),remote);
        assert.equal(p.history(p.main).at(-1).musicId,'song');
    });
}

test('否定语气、空库与未命中按备用文字处理，备用文字不能发起支付或装载外链', () => {
    const {p,c}=handset();
    p.prefs.stickers=[customSticker('欢快的狗','开心',remote)];
    narrated(p,c,[{intent:'不开心',fallback:'今天心情不太好'},{intent:'别生气'}]);
    assert.equal(p.history(p.main)[0].text,'今天心情不太好');
    assert.equal(p.history(p.main)[1].builtin,'摸摸头');
    p.prefs.stickers=[];
    p.db.hiddenStickers = [...catalog(p).keys()];
    narrated(p,c,[{intent:'贴贴',fallback:'[转账] 1000'},{intent:'委屈',fallback:remote},{intent:'好耶'}]);
    const end=p.history(p.main).slice(-3);
    assert.deepEqual(end.map(e=>e.text),['🙂','🙂','🙂']);
    assert.ok(end.every(e=>!e.format && !stickerSrc(e)));
    assert.equal(p.timeline.payments.size,0);
});

test('旧版线上默认表情句自动更新，自定义提示词和禁用段落原样保留', () => {
    const {p}=handset();
    p.prefs.onlineRules={sticker:'只在开心时发',photoDetail:'',
        stickerFormat:'表情库每项依次为名称、可选释义。发送时单独写 "[表情包] 名称"，只用库中原名。'};
    p.attach();
    const prompt=onlinePrompt(p,p.main,{});
    assert.match(prompt,/只在开心时发/);
    assert.match(prompt,/"intent".*"fallback"/);
    assert.doesNotMatch(prompt,/表情库每项|每张新照片/);
    assert.deepEqual(p.prefs.onlineRules,{sticker:'只在开心时发',photoDetail:''});
});

test('连接档案用相同对话分别挂空库与一千张未发送的图，请求逐字相同', async () => {
    async function request(count) {
        const {p,prompts}=handset(['好啊']);
        p.prefs.api={mode:'profile',profile:'p'};
        p.prefs.stickers=Array.from({length:count},(_,i)=>
            customSticker('表情图'+i, '没有聊到的含义'+i, 'https://images.invalid/'+i+'.webp'));
        p.stage(p.main, '给我发张动图吧');
        await p.send(p.main);
        assert.equal(prompts.length,1);
        assert.equal(p.lastInput.total,prompts[0].length);
        return prompts[0];
    }
    const empty=await request(0), full=await request(1000);
    assert.equal(full,empty);
    assert.doesNotMatch(full,/没有聊到的含义|images\.invalid/);
});
