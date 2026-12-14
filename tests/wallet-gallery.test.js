import test from 'node:test';
import assert from 'node:assert/strict';
import { Phone } from '../phone.js';
import { avatar } from '../art.js';
import { packet } from '../messages.js';
import { wallet, setOpening } from '../wallet.js';
import { galleryIndex, notePlan } from '../social.js';
import { AppUI } from '../world-view.js';

const base = '方亦楷',
    main = base + '2.0';
function setup(name = main) {
    const requests = [];
    const data = [
        { type: 'msg', from: base, text: '[转账] ¥520.00 请收款（开门）' },
        { type: 'msg', from: base, text: '[红包] ¥5.21 好运' },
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

test('版本名和本名归到当前卡，保留历史、草稿、角色设定，其他同名角色不能提供头像', async () => {
    for (const name of [main, base, base + '（V2.0）']) {
        const { p, c, requests } = setup(name);
        const source = c.chat[0].mes;
        p.db.contacts.push({ owner: p.me, name: base });
        p.db.drafts.push({ owner: p.me, who: base, text: '在吗', queue: [] });
        assert.deepEqual(p.contacts(), [name, '小李']);
        assert.equal(p.addContact(base), name);
        assert.equal(p.addContact(base + '的同事'), base + '的同事');
        assert.equal(p.history(name).length, 3);
        assert.equal(p.history(base).at(-1).text, '我到了');
        assert.equal(p.draft(name).text, '在吗');
        assert.match(avatar(base, p), /right\.png/);
        assert.doesNotMatch(avatar('小李', p), /npc\.png/);
        p.stage(base, '说句话');
        await p.send(base);
        assert.match(requests[0], /当前卡设定/);
        assert.doesNotMatch(requests[0], /旧卡设定/);
        assert.equal(c.chat[0].mes, source);
        c.characterId = 0;
        assert.equal(p.current(), false);
    }
});

test('钱包仅按当前分支的实际收付记账，重复刷新和删除气泡不改变已结算金额', async () => {
    const { p, c } = setup();
    for (const bad of ['-1', '1.345', '1e2', '', 'Infinity', '900719925474099.99'])
        assert.equal(setOpening(p, bad), false);
    assert.equal(setOpening(p, '1500.85'), true);
    const [incoming, red] = p.history(main);
    assert.equal(wallet(p).balance, 150085);
    assert.equal(p.change(base, incoming.id, 'accept'), true);
    assert.equal(p.change(base, incoming.id, 'accept'), false);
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
test('小红书推荐参考当前卡、场景和激活世界书，优先本地图库，列表和详情共用封面', async () => {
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
    assert.ok([3, 4].includes(initial.filter(Boolean).length));
    assert.equal(initial.filter(Boolean).length, new Set(initial.filter(Boolean)).size);
    p.attach();
    assert.deepEqual(covers(), initial);
    p.prefs.xhsGallery = false;
    assert.ok(covers().every((x) => !x));
    assert.notEqual(notePlan('first', true, '', new Set()), notePlan('other', true, '', new Set()));
});
test('多次刷推荐也能匹配旧笔记，私人画面、明确文字帖和无关主题不乱配图', () => {
    const { p } = setup();
    const recommendations = Array.from({ length: 20 }, (_, n) =>
        batch(n).map((e, i) => ({ ...e, app: 'xhs', background: true, id: n + '-' + i })),
    );
    const urls = galleryIndex(p, recommendations.flat());
    for (const group of recommendations) {
        const pics = group.map((e) => urls.get(e.id)).filter(Boolean);
        assert.ok([3, 4].includes(pics.length));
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
test('小红书随机推荐写到角色本名也会用完整设定重生成', async () => {
    const { p, c, requests } = setup();
    c.generateRaw = async ({ systemPrompt }) => {
        requests.push(systemPrompt);
        const data = batch(requests.length);
        data[0].from = base;
        return JSON.stringify(data);
    };
    await p.world.generate('xhs');
    assert.equal(requests.length, 2);
    assert.match(requests[1], /玩家完整资料/);
    assert.ok(p.world.catalog('xhs').some((e) => e.from === main && e.text.endsWith('第2天')));
});
