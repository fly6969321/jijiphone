import test from 'node:test';
import assert from 'node:assert/strict';
import { Phone } from '../phone.js';
import { avatar } from '../art.js';
import { packet } from '../messages.js';
import { wallet, setOpening } from '../wallet.js';
import { noteColumns } from '../social-view.js';
import { galleryIndex, notePlan, scenePhoto } from '../social.js';
import { AppUI } from '../world-view.js';
import { view } from '../views.js';

const base = '方亦楷',
    main = base + '2.0';
function setup(name = main) {
    const requests = [];
    const data = [
        { type: 'msg', from: '角色', text: '[转账] ¥520.00 请收款（开门）' },
        { type: 'msg', from: '{{char}}', text: '[红包] ¥5.21 好运' },
        { type: 'msg', from: name, text: '我到了' },
        { type: 'msg', from: '小李', text: '午安' },
    ];
    const c = {
        chatId: 'one',
        characterId: 1,
        name1: '冉冉',
        name2: name,
        characters: [
            { name: base, avatar: 'wrong.png', description: '旧卡设定' },
            { name, avatar: 'right.png', description: '当前卡设定' },
            { name: '小李', avatar: 'npc.png' },
        ],
        chatMetadata: {},
        extensionSettings: {},
        getThumbnailUrl: (type, file) => '/thumbnail?type=' + type + '&file=' + file,
        chat: [{ name, mes: '手机亮了。<!--JJPHONE ' + JSON.stringify(data) + '-->', send_date: 'now' }],
        getCharacterCardFields: ({ chid }) => ({
            description: c.characters[chid].description,
            scenario: '雾港的漂浮学校',
            persona: '玩家完整资料',
        }),
        generateQuietPrompt: async ({ quietPrompt }) => {
            requests.push(quietPrompt);
            return JSON.stringify({ messages: ['[领取] 1', '收到'] });
        },
        maxContext: 24000,
        getWorldInfoPrompt: async () => ({ worldInfoBefore: '雾港居民坐渡船上学' }),
    };
    const p = new Phone(() => c);
    return { p, c, requests };
}

test('账单从钱包打开，展开加号面板后仍只显示输入栏的语音键', () => {
    const { p } = setup();
    const me = view({ p, route: 'me' });
    assert.match(me, /data-act="wallet"/);
    assert.doesNotMatch(me, /data-act="bills"/);
    assert.match(view({ p, route: 'wallet' }), /data-act="bills"/);
    const chat = view({ p, route: 'chat', who: p.main, panel: 'plus' });
    assert.match(chat, /data-act="m-chat"/);
    assert.equal(chat.match(/data-act="audio"/g)?.length, 1);
    assert.match(chat, /class="composer">[^<]*<button[^>]*data-act="audio"/);
});

test('当前卡和同名卡各用自己的头像、设定、消息、草稿与账单，来回切卡不会串记录', async () => {
    for (const name of [main, base, base + '（V2.0）']) {
        const { p, c, requests } = setup(name);
        const current = { characterId: c.characterId, name2: c.name2, chat: c.chat, chatMetadata: c.chatMetadata };
        const source = c.chat[0].mes;
        assert.deepEqual(p.contacts(), [name, '小李']);
        assert.equal(p.history(name).length, 3);
        assert.match(avatar(name, p), /right\.png/);
        assert.doesNotMatch(avatar('小李', p), /npc\.png/);
        assert.equal(p.change(name, p.history(name)[0].id, 'accept'), true);
        p.stage(name, '这是当前卡的微信');
        await p.send(name);
        assert.match(requests[0], /当前卡设定/);
        assert.doesNotMatch(requests[0], /旧卡设定/);
        const messages = p.history(name).map((m) => m.text);
        assert.ok(messages.includes('这是当前卡的微信'));
        p.stage(name, '新卡草稿');
        // Same filename and even identical display names are possible across two cards.
        Object.assign(c, {
            characterId: 0,
            name2: base,
            chatMetadata: {},
            chat: [{ name: base, mes: '<!--JJPHONE {"type":"msg","from":"角色","text":"另一张卡的来信"}-->' }],
        });
        assert.equal(p.current(), false);
        p.attach();
        assert.deepEqual(p.contacts(), [base]);
        assert.deepEqual(
            p.history(base).map((m) => m.text),
            ['另一张卡的来信'],
        );
        assert.match(avatar(base, p), /wrong\.png/);
        assert.equal(wallet(p).balance, 0);
        assert.equal(p.draft(base).queue.length, 0);
        p.stage(base, '旧卡回复');
        await p.send(base);
        assert.match(requests[1], /旧卡设定/);
        assert.doesNotMatch(requests[1], /当前卡设定|这是当前卡的微信|新卡草稿/);
        Object.assign(c, current);
        p.attach();
        assert.deepEqual(
            p.history(name).map((m) => m.text),
            messages,
        );
        assert.equal(p.draft(name).queue.length, 1);
        assert.equal(wallet(p).balance, 52000);
        assert.equal(c.chat[0].mes, source);
    }
});
test('当前聊天中显式写出的两个联系人不按版本号合并，不读取其他卡的头像或配置', () => {
    const { p, c } = setup();
    c.chat.push({
        name: base,
        mes: '<!--JJPHONE [{"type":"msg","from":"方亦楷","text":"明确署名"},{"type":"msg","text":"当前卡的来信"}]-->',
    });
    p.sync();
    assert.equal(p.history(main).at(-1).text, '当前卡的来信');
    assert.deepEqual(
        p.history(base).map((x) => x.text),
        ['明确署名'],
    );
    assert.doesNotMatch(avatar(base, p), /wrong\.png|right\.png/);
    p.stage(base, '单独的草稿');
    p.profile(base, true).muted = true;
    assert.equal(p.draft(main).queue.length, 0);
    assert.equal(p.profile(main).muted, undefined);
    assert.equal(p.addContact(base), base);
    assert.equal(p.addContact(main), main);
    assert.equal(p.change(base, p.history(main)[0].id, 'accept'), false);
});
test('同名卡都没有头像时也会识别切卡，旧请求不能写进新聊天', async () => {
    const { p, c } = setup(base);
    for (const card of c.characters) card.avatar = 'none';
    p.attach();
    let finish;
    c.generateQuietPrompt = () =>
        new Promise((resolve) => {
            finish = resolve;
        });
    p.stage(base, '等我');
    const pending = p.send(base);
    assert.equal(typeof finish, 'function');
    Object.assign(c, { characterId: 0, chat: [], chatMetadata: {} });
    assert.equal(p.current(), false);
    p.attach();
    finish(JSON.stringify({ messages: ['迟来的回复'] }));
    await pending;
    assert.equal(p.history(base).length, 0);
    assert.equal(p.db.turns.length, 0);
});
test('钱包仅按当前分支的实际收付记账，重复刷新和删除气泡不改变已结算金额', async () => {
    const { p, c } = setup();
    for (const bad of ['-1', '1.345', '1e2', '', 'Infinity', '900719925474099.99'])
        assert.equal(setOpening(p, bad), false);
    assert.equal(setOpening(p, '1500.85'), true);
    const [incoming, red] = p.history(main);
    assert.equal(wallet(p).balance, 150085);
    assert.equal(p.change(main, incoming.id, 'accept'), true);
    assert.equal(p.change(main, incoming.id, 'accept'), false);
    assert.equal(p.change(main, red.id, 'refund'), true);
    p.stage(main, packet('transfer', 2024, '晚餐'));
    await p.send(main);
    assert.equal(wallet(p).balance, 200061);
    assert.equal(wallet(p).spent, 2024);
    assert.equal(wallet(p).income, 52000);
    assert.equal(wallet(p).rows.length, 3);
    assert.ok(p.deleteMessage(main, incoming.id));
    p.attach();
    assert.ok(!p.timeline.messages.has(incoming.id));
    assert.equal(wallet(p).balance, 200061);
    const source = c.chat[0].mes;
    c.chat[0].mes = '换了另一条剧情。';
    p.refresh();
    assert.equal(wallet(p).balance, 150085);
    c.chat[0].mes = source;
    p.refresh();
    assert.equal(wallet(p).balance, 200061);
    c.name1 = '另一个人';
    p.attach();
    assert.equal(wallet(p).opening, 0);
    assert.equal(wallet(p).income, 0);
    c.name1 = '冉冉';
    c.chatId = 'other';
    c.chatMetadata = {};
    p.attach();
    assert.equal(wallet(p).balance, 0);
});

const scenes = ['海边', '街角咖啡馆', '露天音乐节', '考研自习', '冷面馆', '初雪'];
function batch(n) {
    return scenes.map((scene, i) => ({
        from: '街坊' + i,
        title: scene,
        text: '雾港' + scene + '的第' + n + '天',
        image: scene,
        comments: [
            { from: '小舟', text: '请问几点？' },
            { from: '阿雪', text: '明天八点' },
        ],
    }));
}
test('小红书推荐参考当前卡、场景和激活世界书，备用本地图库，列表和详情共用封面', async () => {
    const { p, c, requests } = setup();
    c.generateRaw = async ({ prompt, systemPrompt }) => {
        requests.push(systemPrompt + prompt);
        return JSON.stringify(batch(requests.length));
    };
    p.prefs.socialDraw = true;
    let draws = 0;
    p.studio.draw = () => {
        draws++;
    };
    await p.world.generate('xhs');
    assert.equal(requests.length, 1);
    for (const fragment of ['雾港的漂浮学校', '雾港居民坐渡船上学', '当前卡设定', 'subject', '本世界独有']) {
        assert.ok(requests[0].includes(fragment), fragment);
    }
    assert.doesNotMatch(requests[0], /旧卡设定/);
    assert.equal(draws, 0);
    const view = new AppUI({ p, route: 'xhs' });
    const covers = () => p.world.catalog('xhs').map((e) => view.stock(e));
    const initial = covers();
    assert.equal(initial.length, 6);
    assert.ok([3, 4, 5].includes(initial.filter(Boolean).length));
    assert.equal(initial.filter(Boolean).length, new Set(initial.filter(Boolean)).size);
    p.attach();
    assert.deepEqual(covers(), initial);
    p.prefs.xhsGallery = false;
    assert.ok(covers().every((x) => !x));
    assert.notEqual(notePlan('first', ''), notePlan('other', ''));
});
test('多次刷推荐也能匹配旧笔记，私人画面、明确文字帖和无关主题不乱配图', () => {
    const { p } = setup();
    const recommendations = Array.from({ length: 20 }, (_, n) =>
        batch(n).map((e, i) => ({ ...e, app: 'xhs', background: true, id: n + '-' + i })),
    );
    const urls = galleryIndex(p, recommendations.flat());
    for (const group of recommendations) {
        const pics = group.map((e) => urls.get(e.id)).filter(Boolean);
        assert.ok([3, 4, 5].includes(pics.length));
        assert.equal(new Set(pics).size, pics.length);
    }
    const template = recommendations[0][0];
    const special = [
        { note: '海边自拍' },
        { note: '聊天记录截图' },
        { from: main },
        { source: true },
        { from: p.me },
        { coverType: 'text' },
        { title: '港口', text: '谁带了钥匙' },
    ];
    assert.equal(
        galleryIndex(
            p,
            special.map((e, i) => ({ ...template, ...e, id: 'special' + i })),
        ).size,
        0,
    );
});
test('小红书随机推荐涉及角色时沿用当前卡和场景资料，只请求一次', async () => {
    const { p, c, requests } = setup();
    c.generateRaw = async ({ systemPrompt }) => {
        requests.push(systemPrompt);
        const data = batch(requests.length);
        data[0].from = main;
        return JSON.stringify(data);
    };
    await p.world.generate('xhs');
    assert.equal(requests.length, 1);
    assert.match(requests[0], /当前卡设定/);
    assert.ok(p.world.catalog('xhs').some((e) => e.from === main && e.text.endsWith('第1天')));
});

test('小红书允许角色、熟人和路人随机出现，明确署名不会因相似卡名而重写', async () => {
    const { p, c, requests } = setup();
    c.generateRaw = async ({ prompt }) => {
        requests.push(prompt);
        const data = batch(requests.length);
        data[0].from = base;
        data[1].from = '小李';
        return JSON.stringify(data);
    };
    await p.world.generate('xhs');
    assert.equal(requests.length, 1);
    assert.doesNotMatch(requests[0], /只生成路人|不替主角|至少半数/);
    assert.match(requests[0], /陌生网友、卡里的 NPC 或角色本人/);
    assert.ok(p.world.catalog('xhs').some((e) => e.from === base));
    assert.ok(!p.world.catalog('xhs').some((e) => e.from === main));
    const prompts = Array.from({ length: 40 }, (_, i) => notePlan(String(i), '')).join('\n');
    for (const keyword of ['美妆', '宠物', '情侣', '探店', '手作', '通勤', '角色本人', '普通网友'])
        assert.ok(prompts.includes(keyword), keyword);
});
test('明确选好的配图与文字封面按帖保留，内容与图片匹配', () => {
    const { p } = setup();
    const actions = ['美甲', '柯基', '眼影', '手捧花', '宠物店里两只狗', '手臂试色'];
    const rows = actions.map((note, i) => ({
        id: String(i),
        title: note,
        app: 'xhs',
        background: true,
        from: '小路',
        note,
    }));
    const pictures = galleryIndex(p, rows);
    for (const [i, key] of ['nails', 'corgi', 'palette', 'bouquet', 'dogs'].entries()) {
        assert.match(pictures.get(String(i)), new RegExp('/' + key + '[.]jpg$'));
    }
    assert.ok(!pictures.has('5'));
    assert.equal(scenePhoto({ ...rows[0], coverType: 'text' }), '');
});
test('瀑布流按每张实际卡片高度接到较短的一列，不按奇偶数分组', () => {
    assert.deepEqual(noteColumns([316, 132, 122, 275, 197, 110], 5), [0, 1, 1, 1, 0, 0]);
    assert.deepEqual(noteColumns([165, 240, 125, 237, 92], 5), [0, 1, 0, 1, 0]);
});
