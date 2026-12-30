import test from 'node:test';
import assert from 'node:assert/strict';
import { fresh, project, restarted, keyOf } from '../engine.js';
import { view, scenePage } from '../views.js';
import { localStoryRules, bookHeader, bookEnd, groups, deviceGroupRule } from '../story-book.js';

const me = '小满', char = '黎栖庭', a = '周明谦', b = '许峥', c = '阿齐', d = '杨安';
const message = (title, from, text, more = {}) =>
    ({ type: 'group', device: 'char', member: false, title, from, text, ...more });
const roster = (title, names, text = title) => message(title, char, text, { members: names });
const talk = (title, ...names) => names.map((from, i) => message(title, from, title + i));
let date = 0;
const floor = (...seq) => ({ name: char, is_user: false, send_date: ++date,
    mes: '手机亮了。\n' + seq.flat().map(e => '<!--JJPHONE ' + JSON.stringify(e) + '-->').join('\n') });
const timeline = (rows, db = fresh(), actor = char) => project(rows, db, me, actor);
const pages = t => [...t.characterPages.values()].flat();
const groupPages = t => pages(t).filter(s => s.event.channel === '微信群');
const titles = t => groupPages(t).map(s => s.event.title);
const phone = t => ({ timeline: t, main: char, owner: me, me, ctx: () => ({}), profile: () => ({}),
    ready: true, enabled: true });

test('群名变化后只显示当前分支最后的群名，顺序由楼层和气泡决定', () => {
    const rows = [
        floor(talk('三方会谈', a, b)), floor(talk('西山牌局', b, char, a)),
        floor(talk('西郊茶局', b, a)), floor(talk('老地方', a, b, char)),
    ];
    const snapshot = structuredClone(rows);
    const t = timeline(rows), [page] = pages(t);
    assert.deepEqual(titles(t), ['老地方']);
    assert.equal(page.id, keyOf(rows[0]) + '-0');
    assert.equal(page.items.length, 10);
    assert.deepEqual(page.items.map(e => e.ix), [0,0,1,1,1,2,2,3,3,3]);
    assert.equal(page.event, page.items.at(-1));
    const p = phone(t);
    for (const route of ['characterPhone', 'characterScreen']) {
        const html = view({ p, route, screenId: page.id });
        assert.match(html, /老地方/);
        if (route === 'characterPhone') assert.doesNotMatch(html, /西山牌局|西郊茶局|三方会谈/);
        else {
            assert.match(html, /<strong>老地方<\/strong>/);
            assert.equal((html.match(/class="group-bubble/g) || []).length, 10);
        }
    }
    assert.deepEqual(t.scenes.map(x => x.items.length), [2, 3, 2, 3]);
    assert.doesNotMatch(scenePage(p,t.scenes[0]), /老地方/);
    assert.equal(t.stream.length + t.groupPages.length + t.currentIds.size, 0);
    assert.deepEqual(rows, snapshot);
    assert.deepEqual(titles(timeline(rows)), ['老地方']);
});
test('名单乱序、重复、机主宏、大小写和全角名字不影响识别，只有一人发言也可按名单归并', () => {
    const t = timeline([floor(roster('集合', ['{{char}}', a, 'Ｂｏｂ', a])),
        floor(message('到店', 'bob', '一楼', { members: ['bob', a, char] }))]);
    assert.deepEqual(titles(t), ['到店']);
    assert.equal(pages(t)[0].items.length, 2);
});
test('列表和群内时间按最新楼层更新，旧名重新出现可变回旧名', () => {
    const t = timeline([floor(message('原名', a, '甲', {time:'23:51', members:[a,b]})),
        floor(message('新名', b, '乙', {time:'00:02',members:[a,b]})),
        floor(message('原名', a, '丙', {time:'00:08'}))]);
    assert.deepEqual(titles(t), ['原名']);
    assert.deepEqual(pages(t)[0].items.map(e=>e.text),['甲','乙','丙']);
    assert.match(view({ p: phone(t), route:'characterPhone'}), /00:08/);
});
test('同楼交错出现两个群名，回看按原顺序，正文各幕保持独立', () => {
    const t = timeline([floor(roster('旧名',[a,b],'一'),roster('新名',[b,a],'二'),
        message('旧名',a,'三'),message('新名',b,'四'))]);
    assert.deepEqual(titles(t),['新名']);
    assert.deepEqual(t.scenes.map(s=>s.event.title),['旧名','新名','旧名','新名']);
    assert.deepEqual(pages(t)[0].items.map(e=>e.text),['一','二','三','四']);
});
test('同一个已知名单只有部分人发言可识别，多个名单都可能时不猜', () => {
    const rows = [floor(roster('朋友', [a,b,c])), floor(talk('下午茶',a,b))];
    assert.deepEqual(titles(timeline(rows)), ['下午茶']);
    rows.push(floor(roster('同事',[a,b,d])));
    assert.deepEqual(titles(timeline(rows)), ['朋友','下午茶','同事']);
    rows.pop();
    assert.deepEqual(titles(timeline(rows)), ['下午茶']);
    assert.deepEqual(titles(timeline([floor(roster('大群',[a,b,c,d])),floor(talk('小群',a,b))])),['大群','小群']);
});
test('名单不同、只共享机主或一位好友的群分开', () => {
    const rows=[floor(roster('甲群',[a,b])),floor(roster('乙群',[a,b,c])),floor(roster('丙群',[a,c,d])),
        floor(talk('私董会',char,a)),floor(talk('老友',a,char)),floor(talk('班群',b,d))];
    assert.deepEqual(titles(timeline(rows)),['甲群','乙群','丙群','私董会','老友','班群']);
});
test('匿名、系统和机主不能充当第二位群友', () => {
    const people=[a, char, '系统消息', '群友1', '群友B', '群友甲', '群友乙', '群通知', '管理员', '群主','{{char}}',me];
    assert.deepEqual(titles(timeline([floor(talk('甲',...people)),floor(talk('乙',...people))])),['甲','乙']);
});
test('同名私聊和玩家自己的微信群各自独立，旁观不计入玩家的消息流', () => {
    const dm = {type:'screen',app:'微信',device:'char',title:'晚饭',from:a,text:'私聊'};
    const own = {type:'group',title:'晚饭',from:b,member:true,text:'自己的群',members:[me,a,b]};
    const t = timeline([floor(talk('早饭',a,b)),floor(dm),floor(own),floor(talk('晚饭',b,a)),floor(dm)]);
    assert.deepEqual(titles(t),['晚饭']);
    assert.equal(pages(t).length,2);
    assert.deepEqual(pages(t).find(s=>s.event.channel==='微信私聊').items.map(e=>e.text),['私聊','私聊']);
    assert.deepEqual(t.groupPages.map(e=>e.text),['自己的群']);
    assert.deepEqual(t.stream.map(e=>e.text),['自己的群']);
});
test('隐藏回复可回看，重抽、删楼和清空不继承无效消息或群名', () => {
    const rows = [{...floor(talk('从前',a,b)),is_system:true},floor(talk('今天',b,a))];
    let t=timeline(rows);
    assert.deepEqual(titles(t),['今天']);
    assert.equal(pages(t)[0].items.length,4);
    assert.equal(t.scenes.length,1);
    rows[1].mes = floor(talk('重抽',b,a)).mes;
    t=timeline(rows);
    assert.deepEqual(titles(t),['重抽']);
    assert.equal(pages(t)[0].items.some(e=>e.title==='今天'),false);
    assert.deepEqual(titles(timeline(rows.slice(0,1))),['从前']);
    const db=restarted(rows,fresh(),char,me);
    assert.deepEqual(titles(timeline(rows,db)),[]);
    rows.push(floor(talk('重启',a,b)));
    assert.deepEqual(pages(timeline(rows,db))[0].items.map(e=>e.title),['重启','重启']);
});
test('角色卡、聊天和同一个酒馆群聊里的不同机主隔离', () => {
    const rows=[floor(talk('旧名',a,b)),floor(talk('新名',b,a))];
    rows[1].name='向阳';
    assert.deepEqual(titles(timeline(rows,fresh(),'')),['旧名','新名']);
    assert.deepEqual(titles(timeline(rows.slice(0,1))),['旧名']);
    assert.deepEqual(titles(timeline(rows.slice(1))),['新名']);
    assert.deepEqual(titles(timeline([floor(talk('别的聊天',a,b))])),['别的聊天']);
});
test('只补充默认世界书中的群聊说明，不改外部文本、自定义内容或反复叠加', () => {
    const line='每条都加 "device":"char"，member 填 false。群聊按发言顺序连续写。';
    const entry=bookHeader(groups.chats)+'\n'+line+'\n'+bookEnd;
    assert.equal(localStoryRules(line),line);
    assert.equal(localStoryRules(entry),entry.replace(line,deviceGroupRule));
    assert.equal(localStoryRules(localStoryRules(entry)),localStoryRules(entry));
    const custom=entry.replace(line,'按我写的群聊设置。');
    assert.equal(localStoryRules(custom),custom);
});

test('两个大群都有同一对发言人时，不用这两人把来源不明的短对话串在一起', () => {
    const rows=[floor(roster('项目组',[a,b,c])), floor(roster('羽毛球队',[a,b,d])),
        floor(talk('周六',a,b)), floor(talk('周日',b,a))];
    assert.deepEqual(titles(timeline(rows)),['项目组','羽毛球队','周六','周日']);
});
test('旧版应用名、旁观屏幕和普通群消息可以在同一条历史中显示', () => {
    const old = { ...message('旧版',a,'甲'), type:'app', app:'微信群聊', members:[char, a, b] };
    const screen = { ...message('旁观',b,'乙'), type:'screen', app:'群聊', members:[a,b] };
    const t=timeline([floor(old), floor(screen), floor(talk('今天',a,b))]);
    assert.deepEqual(titles(t),['今天']);
    assert.deepEqual(pages(t)[0].items.map(e=>e.text),['甲','乙','今天0','今天1']);
});
