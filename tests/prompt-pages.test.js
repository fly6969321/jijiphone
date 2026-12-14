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

test('动态、评论、商品各有一份共用格式。补齐条数、选题与热搜任务互不干扰', () => {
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
