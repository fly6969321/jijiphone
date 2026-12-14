import test from 'node:test';
import assert from 'node:assert/strict';
import { groups, pageText, writePage, resetPage, rule } from '../prompt-book.js';
import { storyPrompt, onlinePrompt } from '../online-rules.js';
import { notePlan, socialPrompt, chartPrompt } from '../social.js';

const phone = (global = {}, local = {}) => ({
    main: '小风',
    me: '夏夏',
    prefs: { onlineRules: global },
    db: { onlineRules: local, stickers: [] },
});
const once = (text, needle) => assert.equal(text.split(needle).length, 2, needle);
const social = { text: '在码头拍到了海鸥', active: new Set([1]), refs: new Map([['P1', '1']]) };

test('七个全局分类可以整页修改、保存、留空和单独重置', () => {
    const names = Object.keys(groups).filter((name) => name !== '微信');
    assert.deepEqual(names, ['朋友圈', '正文', '小红书', '微博', '美团', '淘宝', '通用']);
    const edits = { chat: '微信保持原样' };
    for (const name of names) {
        const text = '自定义' + name + '\n【我的补充】\n' + pageText(name);
        writePage(name, edits, text);
        assert.equal(pageText(name, JSON.parse(JSON.stringify(edits))), text);
    }
    for (const name of names) {
        assert.ok(pageText(name, edits).startsWith('自定义' + name));
        writePage(name, edits, '');
        assert.equal(pageText(name, edits), '');
        resetPage(name, edits);
        assert.equal(pageText(name, edits), pageText(name));
    }
    assert.deepEqual(edits, { chat: '微信保持原样' });
});

test('旧版全局分项合并后保留各自内容，编辑整页不会重新拼接默认段落', () => {
    const old = {
        story: '机主{{device}}',
        storyApps: '送达后弹窗',
        storyOther: '保留我的通知格式',
        storyHistory: '保留旧记录的要求',
        storyTypes: '正文专用类型',
        storyInteraction: '正文专用互动',
        xhsStyle: '喜欢{{topics}}',
        xhsSearch: '仅搜索用',
        xhsReply: '旧版回复',
        types: '微信专用类型',
        food: '原菜单',
    };
    const edits = { ...old };
    for (const name of ['小红书', '正文', '朋友圈']) writePage(name, edits, pageText(name, edits));
    assert.deepEqual(edits, old);
    writePage('正文', edits, pageText('正文', edits).replace('送达后弹窗', '取餐后弹窗'));
    const text = storyPrompt(phone(edits), '借来的手机', social);
    for (const phrase of [
        '机主借来的手机',
        '取餐后弹窗',
        '保留我的通知格式',
        '保留旧记录的要求',
        '正文专用类型',
        '正文专用互动',
    ])
        once(text, phrase);
    assert.doesNotMatch(text, /微信专用类型|送达后弹窗|同步玩家能看到/);
    assert.equal(edits.food, old.food);
    assert.equal(rule(phone(edits), 'xhsSearch'), old.xhsSearch);
    assert.equal(rule(phone(edits), 'xhsReply'), old.xhsReply);
    resetPage('正文', edits);
    assert.equal(rule(phone(edits), 'storyTypes'), old.types);
    assert.equal(rule(phone(edits), 'storyInteraction'), old.storyInteraction);
});

test('共享规则只写一次，微信局部设置不会进入正文，两种互动返回格式分开', () => {
    const p = phone(
        { types: '全局消息类型', social: '全局回应', interaction: '共用朋友圈行为' },
        { types: '私聊消息类型', social: '私聊回应', storyTypes: '废弃覆盖' },
    );
    const story = storyPrompt(p, p.me, social);
    const chat = onlinePrompt(p, p.main, { inputs: ['你好'], social });
    for (const text of [story, chat]) {
        once(text, '共用朋友圈行为');
        once(text, '"post":"本轮的P编号"');
        once(text, '[表情包] 名称');
    }
    for (const key of ['全局消息类型', '全局回应', '"type":"momentInteraction"']) once(story, key);
    for (const key of ['私聊消息类型', '私聊回应', 'momentInteractions']) once(chat, key);
    assert.doesNotMatch(chat, /全局消息类型|全局回应|JJPHONE/);
    assert.doesNotMatch(story, /私聊消息类型|私聊回应|废弃覆盖|momentInteractions/);
    assert.doesNotMatch(storyPrompt(p, p.me), /全局回应|共用朋友圈行为|本轮的P编号/);
});

test('动态、评论、商品各有一份共用格式。推荐条数、选题与热搜任务互不干扰', () => {
    const edits = {};
    const p = phone(edits);
    const common = pageText('通用')
        .replace('本次请生成恰好', '动态专属格式，恰好')
        .replace('接着原帖写', '回复专属格式，写')
        .replace('价格以元计', '商品专属格式');
    writePage('通用', edits, common);
    writePage(
        '小红书',
        edits,
        '这次写{{count}}条，{{time}}，{{topics}}，{{audience}}。\n\n【选题】港口\n\n【视角】游客',
    );
    for (const app of ['xhs', 'weibo']) {
        const plan = app === 'xhs' && notePlan('seed', '早晨', p, 3, '游轮');
        const text = socialPrompt(app, '游轮', [], '', 3, p, plan);
        once(text, '动态专属格式，恰好 3 条');
        assert.doesNotMatch(text, /回复专属格式|商品专属格式|恰好50|【选题】|【视角】|\{\{/);
        if (app === 'xhs') once(text, '这次写3条，早晨，港口，游客。');
        once(rule(p, app + 'Reply'), '回复专属格式');
    }
    const chart = chartPrompt([], p);
    assert.match(chart, /恰好50/);
    assert.doesNotMatch(chart, /专属格式|JSON/);
    for (const app of ['food', 'shop']) {
        once(rule(p, app + 'Format'), '商品专属格式');
        assert.equal(rule(p, app), rule(p, app + 'Search'));
    }
});

test('微信整页合并旧规则，单改一段后其余段落仍跟随全局，重置不影响其他分类', () => {
    const global = { chat: '全局语气', types: '微信和正文共用', voice: '原来的声音', shop: '淘宝内容' };
    const local = { chat: '{{char}}多用方言', scene: '', story: '旧版正文存档' };
    const combined = () => pageText('微信', { ...global, ...local });
    const before = combined();
    once(before, '{{char}}多用方言');
    once(before, '原来的声音');
    assert.doesNotMatch(before, /全局语气|旧版正文存档|淘宝内容|【线上转线下】/);
    writePage('微信', local, before.replace('【表情包】', '【表情包】少发一点。'), global);
    assert.deepEqual(Object.keys(local).sort(), ['chat', 'scene', 'sticker', 'story']);
    writePage(
        '微信',
        global,
        pageText('微信', global).replace('原来的声音', '新的声音').replace('全局语气', '新语气'),
    );
    once(combined(), '新的声音');
    once(combined(), '少发一点。');
    assert.equal(rule(phone(global, local), 'scene'), '');
    assert.equal(rule(phone(global, local), 'chat'), '小风多用方言');
    assert.equal(rule(phone(global), 'chat'), '新语气');
    resetPage('微信', local);
    assert.deepEqual(local, { story: '旧版正文存档' });
    assert.equal(combined(), pageText('微信', global));
    resetPage('微信', global);
    assert.deepEqual(global, { shop: '淘宝内容' });
});

test('微信整页保留所有旧分项和空值，切换范围不会复制未改过的全局段落', () => {
    const global = Object.fromEntries(groups.微信.map((key) => [key, '原有内容-' + key + '!']));
    const local = { chatStart: '', gift: '红包自定义', chatSystem: '系统自定义' };
    const text = pageText('微信', { ...global, ...local });
    for (const [key, value] of Object.entries({ ...global, ...local })) {
        if (value) once(text, value);
        if (key in local) assert.ok(!text.includes(global[key]));
    }
    writePage('微信', local, text, global);
    assert.deepEqual(local, { chatStart: '', gift: '红包自定义', chatSystem: '系统自定义' });
    writePage('微信', local, pageText('微信', global), global);
    assert.deepEqual(local, {});
    writePage('微信', local, '', global);
    assert.equal(pageText('微信', { ...global, ...local }), '');
    for (const key of groups.微信) assert.equal(rule(phone(global, local), key), '');
    assert.equal(rule(phone(global, local), 'storyTypes'), global.types);
});

test('微信合并后保留消息顺序和按需使用的规则，同一批消息一次组装', () => {
    const global = {};
    writePage(
        '微信',
        global,
        pageText('微信').replace('【红包与转账】', '【红包与转账】请检查金额，序号 {{indices}}。'),
    );
    const p = phone(global);
    const inputs = ['先等一下', '再来一杯'];
    const chat = onlinePrompt(p, p.main, { inputs, gifts: [2], allowScene: true });
    once(chat, JSON.stringify(inputs));
    once(chat, '请检查金额，序号 2。');
    once(chat, '第 2 条');
    once(chat, rule(p, 'scene'));
    assert.ok(!chat.includes(rule(p, 'noScene')));
    const ordinary = onlinePrompt(p, p.main, { inputs });
    once(ordinary, rule(p, 'noScene'));
    assert.doesNotMatch(ordinary, /请检查金额|第 2 条|本轮必须回应|\{\{indices\}\}/);
});

test('配送规则在美团单独编辑，正文自定义不被覆盖，微信按外卖话题带入', () => {
    const edits = {};
    const p = phone(edits);
    const body = pageText('正文').replace('只同步玩家能看到的事实，', '');
    writePage('正文', edits, body);
    const delivery = rule(p, 'foodDelivery');
    assert.match(delivery, /eta.*minutes.*rider/);
    once(pageText('美团'), delivery);
    once(storyPrompt(p, p.me), delivery);
    once(onlinePrompt(p, p.main, { inputs: ['给我点个外卖'] }), delivery);
    for (const text of ['我到家了', '分享小红书', '看一下淘宝物流']) {
        assert.ok(!onlinePrompt(p, p.main, { inputs: [text] }).includes(delivery));
    }
    writePage('美团', edits, pageText('美团').replace(delivery, '按天气估算送餐时间'));
    once(storyPrompt(p, p.me), '按天气估算送餐时间');
    assert.equal(pageText('正文', edits), body);
    assert.doesNotMatch(storyPrompt(p, p.me), /只同步玩家能看到的事实/);
    writePage('美团', edits, pageText('美团', edits).replace('按天气估算送餐时间', ''));
    assert.doesNotMatch(storyPrompt(p, p.me), /按天气估算送餐时间|估算 minutes/);
    writePage('正文', edits, '');
    resetPage('美团', edits);
    assert.ok(!storyPrompt(p, p.me).includes(delivery));
});
