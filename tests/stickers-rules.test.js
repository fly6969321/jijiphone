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
    stickerList,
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
                prompts.push(messages.map((m) => m.content).join('\n'));
                return { content: JSON.stringify({ messages: reply }) };
            },
        },
    };
    const p = new Phone(() => c);
    return { c, p, prompts, story };
}
for (const mode of ['native', 'profile']) {
    test(mode + ' 微信共用表情，模型只收名称与释义，旧消息不随改名或删除变化', async () => {
        const { p, prompts, c, story } = handset([
            { type: 'sticker', name: '微笑', url: 'https://bad.invalid/x' },
        ]);
        if (mode === 'profile') p.prefs.api = { mode: 'profile', profile: 'p' };
        p.prefs.onlineRules = { chat: '全局规则' };
        p.db.onlineRules = { chat: '{{char}}用家乡话回复{{user}}', sticker: '只在尴尬时选图' };
        p.db.stickers.push(customSticker('微笑', '礼貌地表达无语', remote));
        p.stage(p.main, { ...p.db.stickers[0] });
        await p.send(p.main);
        assert.equal(prompts.length, 1);
        assert.match(prompts[0], /阿宁用家乡话回复小晴/);
        assert.match(prompts[0], /只在尴尬时选图/);
        assert.match(prompts[0], /微笑（释义：礼貌地表达无语）/);
        assert.doesNotMatch(prompts[0], /全局规则|回复自然简短|images.invalid|bad.invalid|data:image/);
        assert.deepEqual(p.history(p.main).map(stickerSrc), [remote, remote]);
        p.intercept(structuredClone(c.chat), 8000, 'normal');
        assert.match(story.at(-1), /礼貌地表达无语/);
        assert.doesNotMatch(story.at(-1), /images.invalid|用家乡话/);
        assert.ok(editSticker(p, 0, false, '笑一下', '友好'));
        assert.ok(removeSticker(p, 0, false));
        p.db.stickers.push(customSticker('微笑', '全新', local));
        p.attach();
        assert.deepEqual(p.history(p.main).map(stickerSrc), [remote, remote]);
        assert.ok(p.history(p.main).every((e) => e.meaning === '礼貌地表达无语'));
        const html = cardHtml(p.history(p.main)[1], 'id', { p });
        assert.ok(html.includes(remote) && !html.includes('bad.invalid'));
    });
}
test('正文发来的表情能按名称匹配。模型给的外链无法替换图片', () => {
    const { c, p } = handset();
    p.db.stickers.push(customSticker('探头', '小心地看一眼', local));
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
    assert.equal(catalog(p.db).has('探头'), false);
});
test('内置表情可改名、改释义、删除和还原，同名表情不会覆盖', () => {
    const { p } = handset();
    assert.equal(catalog(p.db).size, 12);
    assert.equal(editSticker(p, '贴贴', true, '收到', '冲突'), false);
    assert.ok(editSticker(p, '贴贴', true, '靠近', '亲近'));
    assert.equal(builtInSticker(p.db, '贴贴').note, '靠近');
    assert.match(stickerList(p.db), /靠近","亲近/);
    assert.ok(removeSticker(p, '贴贴', true));
    assert.doesNotMatch(stickerList(p.db), /靠近|亲近/);
    p.db.stickers.push(customSticker('靠近', '跑过去', local));
    restoreStickers(p);
    assert.equal(catalog(p.db).size, 13);
    assert.equal(catalog(p.db).get('靠近（2）').builtin, '贴贴');
    assert.equal(uniqueName('靠近', catalog(p.db)), '靠近（3）');
    assert.equal(editSticker(p, 0, false, '', ''), false);
    p.sessionOwner = '他人';
    assert.equal(removeSticker(p, 0, false), false);
});
test('全局和本聊天规则逐项覆盖、留空、恢复默认，角色占位符仅替换一次', () => {
    const { p } = handset();
    assert.equal(ruleScope(p), '默认');
    p.prefs.onlineRules = { chat: '全局{{char}}和{{user}}', scene: '可以见面' };
    p.db.onlineRules = { scene: '', voice: '只发语音' };
    assert.equal(ruleScope(p), '微信单独设置');
    const prompt = () => onlinePrompt(p, '小鱼{{user}}', { allowScene: true });
    assert.match(prompt(), /全局小鱼\{\{user\}\}和小晴/);
    assert.doesNotMatch(prompt(), /可以见面|只发语音|回复自然简短/);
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
    assert.doesNotMatch(stickerList({ stickers: [e] }), /images.invalid/);
    assert.ok(applyAction({ from: '我', owner: '我', to: '你', op: 'recall' }, e));
    assert.equal(stickerSrc(e), '');
    assert.doesNotMatch(messageText(e), /含义/);
});
