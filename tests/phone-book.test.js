import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { EventEmitter } from 'node:events';
import { Phone } from '../phone.js';
import { wallet } from '../ledger.js';
import { sceneLine } from '../story-scenes.js';
import { scenePage, view } from '../views.js';
import { parseEvents, stripTags } from '../engine.js';
import { momentRef } from '../moments.js';
import { scanLore, nativeSupplement } from '../context.js';
import { pageText, writePage, resetPage } from '../prompt-book.js';
import { onlinePrompt } from '../online-rules.js';
import { bookExamples } from '../story-formats.js';
import { stripStoryBook, groups, bookHeader, stickerKeywords } from '../story-book.js';
import { customSticker, editSticker, removeSticker, stickerSrc } from '../sticker-library.js';

const entries = Object.values(JSON.parse(readFileSync(new URL('../咕叽Phone-手机事件世界书.json', import.meta.url))).entries);
const tag = (x) => '<!--JJPHONE ' + JSON.stringify(x) + '-->';
const screen = (type, fields) => ({ type, device: 'char', ...fields });
function fixture() {
    const ctx = { name1: '小迟', name2: '沈砚', chatId: 'A', chatMetadata: {}, extensionSettings: {}, chat: [],
        mainApi: 'openai', maxContext: 16000, eventSource: new EventEmitter(),
        eventTypes: { CHAT_COMPLETION_PROMPT_READY: 'ready', GENERATE_AFTER_COMBINE_PROMPTS: 'complete' },
        setExtensionPrompt: (_, value) => { ctx.sent = value; } };
    const p = new Phone(() => ctx);
    const add = (mes) => {
        ctx.chat.push({ name: ctx.name2, mes, send_date: 'd' + ctx.chat.length });
        p.sync();
    };
    const render = (route, args) => view({ p, route, ...args });
    return { p, ctx, add, render };
}
test('世界书的总则、触发词、段落示例和所有 JSON 模板与实际解析器一致', () => {
    assert.equal(entries.filter((e) => e.constant).length, 2);
    assert.equal(entries.length, 10);
    assert.match(entries[0].content, /紧接着另起一行[\s\S]*短信[\s\S]*JJPHONE [^\n]+[\s\S]*微信[\s\S]*JJPHONE /);
    for (const [i, e] of entries.entries()) {
        assert.equal(e.uid, i);
        assert.equal(e.constant, !e.key.length);
        assert.equal(e.triggers.includes('quiet'), false);
        for (const key of e.key) if (key.startsWith('/')) new RegExp(key.slice(1, key.lastIndexOf('/')), key.slice(key.lastIndexOf('/') + 1));
        assert.equal(stripStoryBook(e.content), '');
        const samples = [...e.content.matchAll(/<!--JJPHONE (.*?)-->/g)];
        assert.ok(samples.length, e.comment);
        for (const [raw, body] of samples) {
            assert.ok(JSON.parse(body).type);
            assert.deepEqual(parseEvents({ mes: raw }, '小迟', '沈砚'), [], e.comment);
        }
    }
});
test('旧版微信、朋友圈及通用规则合并、编辑、还原，聊天关键词不触发其他应用', () => {
    const { p } = fixture();
    const edits = { chat: '原微信', moment: '原发圈', context: '原通用', scene: '', xhs: '原推荐', ranking: '原热搜', feedFormat: '推荐格式' };
    const doc = pageText('线上', edits);
    for (const s of ['原微信', '原发圈', '原通用', '手机照片', '表情包', '角色语音', '朋友圈互动']) assert.ok(doc.includes(s));
    assert.doesNotMatch(doc, /原推荐|原热搜|推荐格式|线上转线下/);
    writePage('线上', edits, doc.replace('原发圈', '新发圈'));
    assert.equal(edits.scene, '');
    assert.equal(edits.moment, '新发圈');
    p.prefs.onlineRules = edits;
    const prompt = onlinePrompt(p, p.main, { inputs: ['我没点外卖，在刷微博、看小红书'] });
    assert.doesNotMatch(prompt, /原推荐|原热搜|推荐格式|顶层 apps|JJPHONE/);
    assert.match(prompt, /新发圈/);
    assert.match(onlinePrompt(p, p.main, { inputs: ['把笔记转发给我'] }), /顶层 apps/);
    resetPage('线上', edits);
    assert.equal(edits.xhs, '原推荐');
    assert.equal(edits.chat, undefined);
});
test('在行动段落原位插入微信、语音、照片、朋友圈、短信与热搜，缺 anchor 时也能定位', () => {
    const { p, add, render } = fixture();
    const text = ['他给你发来微信。', tag({ type:'msg', text:'来江边吧', anchor:'他给你发来微信' }),
        tag({ type:'msg', text:'[语音 3秒] 我在桥头等你。' }), tag({type:'photo', text:'桥头的渔船和夕阳'}),
        '他更新了一条朋友圈。', tag({type:'moment', text:'江边的晚霞',image:'last',comments:[{from:'小汐',text:'好美啊'}]}),
        '他往下翻了翻。', tag(screen('sms', {from:'林姐',text:'约在八点'})),
        '他抬起手机又滑了一下。', tag(screen('hot',{titles:['明天大雪','明天结冰']})),
        '他伸了个懒腰。'].join('\n');
    add(text);
    const lines = stripTags(text).split('\n').filter(Boolean).map((text) => ({ text }));
    const scenes = p.timeline.scenes;
    assert.equal(scenes.length, 4);
    const pos = scenes.map((s) => lines.indexOf(sceneLine(lines, s.event, new Map())));
    assert.deepEqual(pos, [0,1,2,3]);
    assert.deepEqual(p.history(p.main).map((e) => e.format || 'text'), ['text','voice','photo']);
    const chat = scenes.find((s) => s.who);
    assert.equal(chat.items.length,3);
    assert.match(render('chat',{who:p.main, story:{scene:chat, includes:()=>true,payment:e=>e}}), /来江边吧[\s\S]*data-act="voice"|来江边吧[\s\S]*语音/);
    const scene = scenes.find((s) => s.post);
    const post = p.timeline.moments.get(scene.post);
    assert.equal(post.photoId, p.history(p.main)[2].id);
    const local = () => render('moments',{story:{scene}});
    const before = p.unbox().length;
    assert.match(local(), /江边的晚霞[\s\S]*data-act="preview"[\s\S]*data-act="like"[\s\S]*data-act="comment"[\s\S]*data-act="replyMoment"/);
    assert.equal(p.unbox().length,before);
    assert.ok(p.social('like','',post));
    assert.ok(p.social('comment','明晚见',post,p.timeline.stream.find((e) => e.kind==='comment').id));
    for (const html of [local(), render('moments')]) assert.match(html,/取消[\s\S]*小汐[\s\S]*明晚见/);
    assert.equal(p.timeline.scenes.filter(s=>s.post).length,1);
});
test('已有朋友圈的主模型回复和点赞落在原帖，正文中也能看完整动态流和发表朋友圈', () => {
    const {p,add,render}=fixture();
    p.social('moment','我在车站');
    const post = [...p.timeline.moments.values()][0];
    add('他给你留了言。\n'+tag({type:'momentInteraction',from:'角色',post:momentRef(post),comment:'等我',like:true,anchor:'他给你留了言'}));
    add(tag({type:'moment',text:'另一个帖子'}));
    const scene = p.timeline.scenes.find(s=>s.post===post.id);
    assert.equal(p.timeline.scenes.length,2);
    const html = render('moments',{story:{scene}});
    assert.match(html,/我在车站[\s\S]*等我/);
    assert.match(html,/另一个帖子/);
    assert.match(html,/data-act="publish"/);
});
test('角色手机内容可在正文和具名手机查看，对方的微信对话不进入自己的会话列表', () => {
    const {p,add,render} = fixture();
    const tasks = [
        ['storyHot','weibo','西渡夜航恢复'], ['storyWeibo','weibo','自行车也能上吗'],
        ['storyXhs','xhs','折叠车'], ['storyForum','论坛','蓝鲸贴纸'], ['storyDouban','豆瓣小组','老戏院'],
        ['storyMail','邮件','三楼平面图.pdf'], ['storySms','sms','样片已放在前台'],
        ['storyFood','food','雪菜肉丝面'], ['storyShop','shop','胶片相机'],
        ['storyGroup','list','排练群'], ['storyNotice','日历','录音棚试音'], ['screen','list','灯光表'],
    ];
    for (const [key,route,phrase] of tasks) {
        const [first,second] = bookExamples[key];
        const extra = ['storyGroup','storySms'].includes(key) ? '\n'+tag({...second,time:'20:22'}) : '';
        add('他看了一眼屏幕。\n'+tag({...first,anchor:'他看了一眼屏幕'})+extra);
        const scene = p.timeline.scenes.at(-1);
        assert.equal(scene.event.deviceName,p.main, key);
        const body = scenePage(p,scene);
        assert.ok(body.includes(phrase),key);
        assert.doesNotMatch(body,/textarea|data-act="(?:like|comment|send|groupSend|w-order|w-reply)"/);
        const app = ['weibo','xhs','food','shop','sms','list'].includes(route) ? render(route) :
            render(['论坛','豆瓣小组','邮件'].includes(route)?'inbox':'records',{channel:route});
        assert.ok(render('characterPhone').includes('data-arg="'+scene.id+'"'), key);
        assert.equal(app.includes('data-arg="'+scene.id+'"'), route !== 'list', key);
        assert.ok(render('characterScreen',{screenId:scene.id}).includes(phrase),route);
        if (extra) {
            assert.equal(scene.items.length,2);
            assert.ok(body.includes(second.text));
        }
    }
    assert.match(render('home'),/data-act="characterPhone"[^>]*aria-label="沈砚"/);
    assert.doesNotMatch(render('home'),/角色手机|data-arg="日历"/);
    assert.match(render('characterPhone'),/<strong>沈砚<\/strong>/);
    assert.match(render('characterPhone'),/微博热搜/);
    assert.equal(p.timeline.characterPages.size,tasks.length);
    assert.equal(p.timeline.stream.length,0);
    assert.equal(p.timeline.payments.size,0);
    assert.equal(p.timeline.currentIds.size,0);
    assert.deepEqual(p.db.turns,[]);
    assert.deepEqual(p.history(p.main),[]);
    assert.deepEqual(p.unbox(),[]);
    assert.deepEqual(p.db.read,[]);
});
test('具名手机常驻桌面，普通剧情、私聊和切换角色都不需要先生成旁观记录', () => {
    const {p, ctx, add, render} = fixture();
    const check = (name) => {
        const home = render('home');
        assert.equal(home.match(/data-act="characterPhone"/g)?.length, 1);
        assert.ok(home.includes('aria-label="' + name + '"'));
        assert.match(home, /论坛[^]*豆瓣小组[^]*邮箱[^]*data-act="characterPhone"/);
        assert.doesNotMatch(home, /微信支付|角色手机/);
        const phone = render('characterPhone');
        assert.ok(phone.includes('<strong>' + name + '</strong>'));
        assert.match(phone, /暂无手机记录/);
        assert.doesNotMatch(phone, /data-act="characterScreen"|私聊内容/);
        assert.equal(p.timeline.characterPages.size, 0);
    };
    check('沈砚');
    add('院子里下着雨。');
    check('沈砚');
    add(tag({type:'msg',from:p.main,text:'私聊内容'}));
    check('沈砚');
    assert.equal(p.unbox().length, 1);
    add(tag(screen('sms',{from:'小雨',text:'书展见'})));
    assert.match(render('characterPhone'), /data-act="characterScreen"/);
    Object.assign(ctx, {chatId:'B', chatMetadata:{}, chat:[], characterId:0, characters:[{name:'黎栖庭'}]});
    p.attach();
    check('黎栖庭');
    assert.doesNotMatch(render('characterPhone'), /沈砚|书展见/);
});
test('同一人在不同手机的短信分离，角色订单追踪和重抽互不串单', () => {
    const {p,ctx,add,render} = fixture();
    const order = screen('food',{from:'角色',store:'茶室',title:'龙井',order:'MT009',price:18,status:'已下单'});
    add(tag(order));
    add(tag(screen('food',{order:'MT009',status:'配送中',rider:'张师傅'})));
    const delivery=p.timeline.scenes.at(-1);
    assert.match(scenePage(p,delivery),/配送中[\s\S]*龙井[\s\S]*张师傅/);
    assert.match(scenePage(p,p.timeline.scenes[0]),/已下单/);
    assert.equal(p.timeline.characterOrders.size,1);
    add(tag(screen('sms',{from:'小陈',text:'仅角色可见'}))+'\n'+tag({type:'sms',from:'小陈',text:'给小迟的短信'}));
    assert.match(render('sms'),/给小迟的短信[\s\S]*data-act="characterScreen"/);
    assert.doesNotMatch(render('sms'),/沈砚的手机/);
    assert.doesNotMatch(render('smsThread',{smsWho:'小陈'}),/仅角色可见/);
    assert.equal(p.timeline.stream.length,1);
    ctx.chat.splice(1); p.sync();
    assert.equal(p.timeline.scenes.length,1);
    assert.equal([...p.timeline.characterOrders.values()][0].status,'已下单');
    ctx.chat[0].mes = '雨停了。'; p.sync();
    assert.equal(p.timeline.characterPages.size,0);
    assert.equal(p.timeline.characterOrders.size,0);
    assert.match(render('home'),/data-act="characterPhone"[^>]*aria-label="沈砚"/);
    assert.match(render('characterPhone'),/暂无手机记录/);
    assert.doesNotMatch(render('characterPhone'),/data-act="characterScreen"|茶室|龙井/);
});
test('旁观微信、好友和付款都不会操作玩家账号，独立段落的微信仍然生效', () => {
    const {p,add}=fixture();
    add('他发来一条微信：“旧截图”。\n'+tag(screen('screen',{app:'微信',text:'旧截图',anchor:'他发来一条微信'}))+
        '\n他走出了车站。\n沈砚发来一条微信：“我到了。”\n'+tag({type:'msg',text:'我到了。',anchor:'沈砚发来一条微信'}));
    for(const type of ['transfer','red','friendAccepted','msg']) add(tag(screen(type,{from:'小周',amount:36,text:'不可执行'})));
    assert.deepEqual(p.history(p.main).map(e=>e.text),['我到了。']);
    assert.equal(p.timeline.payments.size,0);
    assert.equal(p.timeline.friends.size,0);
    assert.equal(p.history('小周').length,0);
});
test('两人明确收发的微信沿用同一条会话，旁观内容和支付通知不混入聊天', () => {
    const {p, add, ctx, render} = fixture();
    add(tag({type:'msg', from:p.main, text:'旧消息'}));
    add(tag(screen('msg',{from:'{{user}}', to:'{{char}}', text:'我已出门'})));
    add(tag(screen('screen',{app:'微信', title:'{{user}}', from:'{{char}}', text:'楼下等你'})));
    add(tag(screen('msg',{from:p.main, to:p.me, text:'带把伞'})));
    add(tag(screen('screen',{app:'微信', from:p.main, title:p.me, text:'只看记录', action:'view'})));
    add(tag(screen('screen',{app:'微信', from:p.main, title:'小舟', text:'旁观对话'})));
    add(tag(screen('msg',{from:p.main, to:p.me, text:'[转账] 80'})));
    const saved = structuredClone(ctx.chat);
    p.intercept(ctx.chat,16000,'normal');
    p.attach();
    assert.deepEqual(ctx.chat,saved);
    assert.deepEqual(p.history(p.main).map(e => e.text),['旧消息','我已出门','楼下等你','带把伞']);
    assert.equal(p.timeline.payments.size,0);
    const list = render('list');
    assert.match(list,/data-act="chat"[\s\S]*带把伞/);
    assert.doesNotMatch(list,/沈砚的手机|data-act="characterScreen"|小舟/);
    assert.match(render('characterPhone'),/微信私聊[^]*小舟/);
});
test('微信会话与群聊入口只保留自己的记录，即使两台手机里有同名联系人和群聊', () => {
    const {p,add,render} = fixture();
    const group = {type:'app',app:'微信群',title:'老地方',from:'阿成'};
    add(tag({...group,device:'char',text:'对方看到的群消息'}));
    add(tag(screen('screen',{app:'微信',title:'周明谦',from:'周明谦',text:'对方收到的私聊'})));
    assert.doesNotMatch(render('list'), /老地方|周明谦|characterScreen/);
    assert.doesNotMatch(render('inbox',{channel:'微信群'}), /老地方|characterScreen/);
    assert.match(render('characterPhone'), /微信私聊[^]*周明谦[^]*微信群[^]*老地方/);
    assert.equal(p.unbox().length, 0);
    assert.equal(p.timeline.scenes.length, 2);
    assert.match(scenePage(p,p.timeline.scenes[0]), /对方看到的群消息/);
    assert.match(scenePage(p,p.timeline.scenes[1]), /对方收到的私聊/);
    add(tag({...group,text:'我的群消息'}));
    add(tag({type:'msg',from:'周明谦',text:'我的私聊'}));
    const list = render('list');
    assert.match(list,/data-act="chat"[^>]*data-arg="周明谦"[^]*我的私聊/);
    assert.match(list,/data-act="groupThread"[^>]*data-arg="老地方"[^]*我的群消息/);
    assert.match(list,/data-act="wechatPay"/);
    assert.doesNotMatch(list,/data-act="characterScreen"|对方看到|对方收到/);
    assert.equal(p.history('周明谦').length,1);
    assert.equal((render('characterPhone').match(/data-act="characterScreen"/g)||[]).length,2);
});
test('重新载入旧聊天后，具名手机保留群聊和私聊，酒馆已隐藏的角色楼只供回看', () => {
    const {p,ctx,render} = fixture();
    const actor = (id, ...items) => ({name:p.main, send_date:id, is_user:false,
        is_system:true, mes:'他拿起手机。\n'+items.map(tag).join('\n')});
    const group = screen('app',{app:'微信群',title:'老地方',from:'阿成',text:'七点见'});
    const direct = screen('screen',{app:'微信',title:'周明谦',from:'周明谦',text:'车已经到了'});
    ctx.chat = [
        actor('a',group,{type:'msg',from:p.main,text:'隐藏的普通消息'}),
        actor('b',direct,{type:'transfer',from:p.main,amount:52}, screen('sms',{from:'同学',text:'手机短信'})),
        {...actor('c',{...group,text:'系统行'}),name:'System'},
        {...actor('d',{...direct,text:'用户行'}),is_user:true},
        {...actor('e',{...direct,text:'工具行'}),extra:{type:'tool'}},
        {name:p.main,send_date:'f',mes:'他放下手机。'},
    ];
    const saved = JSON.stringify(ctx.chat);
    p.attach();
    for (let i=0; i<2; i++) {
        const rows = render('characterPhone');
        assert.equal((rows.match(/data-act="characterScreen"/g)||[]).length,2);
        assert.match(rows,/微信私聊[^]*周明谦[^]*微信群[^]*老地方/);
        const pages = [...p.timeline.characterPages.values()].flat();
        const contents = pages.map(s=>render('characterScreen',{screenId:s.id})).join('');
        assert.match(contents,/七点见[^]*车已经到了/);
        assert.doesNotMatch(contents,/系统行|用户行|工具行|手机短信|隐藏的普通消息|textarea/);
        assert.doesNotMatch(render('list')+render('inbox',{channel:'微信群'}), /老地方|周明谦|characterScreen/);
        assert.deepEqual([p.timeline.scenes.length,p.timeline.stream.length,p.timeline.payments.size,p.unbox().length],[0,0,0,0]);
        ctx.chat=JSON.parse(saved);
        p.attach();
    }
    assert.equal(JSON.stringify(ctx.chat),saved);
    ctx.chat[0].is_system=false;
    p.sync();
    assert.equal((render('characterPhone').match(/老地方<\/small>/g)||[]).length,1);
    assert.equal(p.timeline.scenes.filter(s=>s.event.channel==='微信群').length,1);
    assert.ok(p.restart(p.serial));
    assert.match(render('characterPhone'),/暂无手机记录/);
    ctx.chat[1].is_system=false;
    p.sync();
    assert.match(render('characterPhone'),/暂无手机记录/);
});
test('具名手机兼容 app 和 screen 两种微信注释，未写标题的不同收发人各自保留', () => {
    const {p,add,render} = fixture();
    add(tag(screen('app',{app:'微信私聊',from:'小周',text:'在楼下了'})));
    add(tag(screen('app',{app:'微信',from:'小郑',text:'门口等你'})));
    add(tag(screen('screen',{app:'微信',from:p.main,to:'小周',text:'我下来'})));
    add(tag(screen('screen',{app:'微信群',title:'老地方',from:'阿成',text:'去打球吗'})));
    const pages=[...p.timeline.characterPages.values()].flat();
    assert.deepEqual(pages.map(s=>[s.event.title,...s.items.map(e=>e.text)]),[
        ['小周','在楼下了','我下来'], ['小郑','门口等你'], ['老地方','去打球吗'],
    ]);
    assert.match(render('characterPhone'),/微信群[^]*老地方/);
    assert.doesNotMatch(render('list'),/老地方|小周|小郑/);
    assert.equal(p.timeline.stream.length,0);
});
test('同一具名手机每场群聊和私聊各一个入口，按楼层保留对话，正文仍只展示当场', () => {
    const {p,ctx,add,render} = fixture();
    const dm = screen('screen',{app:'微信',title:'周明谦',from:'周明谦',text:'第一条私聊'});
    const group = screen('group',{title:'老地方',from:'阿成',text:'第一条群聊'});
    add(tag(dm)); add(tag(group));
    const [direct,room] = p.timeline.scenes;
    add(tag({...dm,from:p.main,text:'第二条私聊',time:'17:50'})+'\n'+tag({...dm,text:'第三条私聊'}));
    add(tag({...group,from:p.main,text:'第二条群聊'}));
    add('与手机无关的普通剧情。');
    const chat = s=>render('characterScreen',{screenId:s.id});
    const check = () => {
        const rows=render('characterPhone');
        assert.equal((rows.match(/data-act="characterScreen"/g)||[]).length,2);
        assert.match(rows,/微信群[^]*老地方[^]*微信私聊[^]*周明谦/);
        assert.match(chat(direct),/第一条私聊[^]*第二条私聊[^]*第三条私聊/);
        assert.match(chat(room),/第一条群聊[^]*第二条群聊/);
        assert.doesNotMatch(chat(room),/私聊|textarea|data-msg=/);
        assert.doesNotMatch(chat(direct),/群聊|textarea|data-msg=/);
        assert.doesNotMatch(render('list')+render('inbox',{channel:'微信群'}),/周明谦|老地方|characterScreen/);
        assert.equal(p.timeline.scenes.length,4);
        assert.doesNotMatch(scenePage(p,p.timeline.scenes[0]),/第二条私聊/);
        assert.doesNotMatch(scenePage(p,p.timeline.scenes[2]),/第一条私聊/);
        assert.equal(p.timeline.stream.length,0);
    };
    check();
    ctx.chat=structuredClone(ctx.chat);p.attach();check();
    const old=ctx.chat[2].mes;
    ctx.chat[2].mes='另一分支'; p.sync();
    assert.doesNotMatch(chat(direct),/第二条私聊|第三条私聊/);
    ctx.chat[2].mes=old;p.sync();check();
    ctx.chat.splice(1);p.sync();
    assert.match(render('characterPhone'),/周明谦/);
    assert.doesNotMatch(render('characterPhone'),/老地方/);
    ctx.chat=[];p.attach();
    assert.match(render('characterPhone'),/暂无手机记录/);
});
test('主模型使用世界书时不重复注入，没有世界书时补上内置格式，微信安静生成隔离本书并保留其他条目',async()=>{
    const {p,ctx}=fixture();
    ctx.chat.push({name:p.me,is_user:true,mes:'看微博和小红书',send_date:'u'});
    p.sync();
    const book=entries.map(e=>e.content).join('\n');
    for(const useBook of [true,false]){
        p.intercept(structuredClone(ctx.chat),16000,'normal');
        const outgoing={chat:[{content:useBook ? book : '保留普通设定'},{content:ctx.sent}]};
        ctx.eventSource.emit('ready',outgoing);
        const s=outgoing.chat.map(m=>m.content).join('\n');
        assert.doesNotMatch(s,/咕叽Phone资料/);
        assert.equal(s.split('微信原文').length-1,1);
        assert.equal(s.includes('手机事件总则'),useBook);
        if (!useBook) assert.match(s,/紧接着的隐藏注释/);
    }
    p.intercept(structuredClone(ctx.chat),16000,'quiet');
    assert.equal(ctx.sent,'');
    assert.equal(ctx.eventSource.listenerCount('ready'),0);
    for(const api of ['openai','other']){
        ctx.mainApi=api;
        const n=nativeSupplement(p,[],()=>true,'私聊任务');
        const content='其他世界书\n'+book+'\n'+n.marker;
        const data = api==='openai'?{chat:[{content:[{text:content}]}]}:{prompt:content};
        ctx.eventSource.emit(api==='openai'?'ready':'complete',data);
        assert.match(JSON.stringify(data),/其他世界书[\s\S]*私聊任务/);
        assert.doesNotMatch(JSON.stringify(data),/JJPHONE|咕叽Phone资料/);
        n.close();
    }
    ctx.getWorldInfoPrompt=async()=>({worldInfoString:'城里下过雪。',worldInfoDepth:[{entries:entries.map(e=>e.content)}]});
    const scan=await scanLore(p,p.main,'微博');
    assert.deepEqual(scan,[{label:'世界书',text:'城里下过雪。'}]);
});

test('普通生成和续写均尊重用户的世界书，同一楼已有微信时仍可继续插入其他应用', () => {
    const { p, ctx, add } = fixture();
    add('他给你发来微信。\n' + tag({ type: 'msg', text: '我出门了。', anchor: '他给你发来微信' }));
    for (const mode of ['normal', 'continue']) {
        for (const instruction of ['', '按需要显示三处手机事件。', '本楼只有一个来电。']) {
            const book = instruction ? '【咕叽Phone·正文｜手机事件总则】\n' + instruction + '\n【/咕叽Phone】' : '';
            p.intercept(structuredClone(ctx.chat), 16000, mode);
            const outgoing = { chat: [{ content: book }, { content: ctx.sent }] };
            ctx.eventSource.emit('ready', outgoing);
            assert.equal(outgoing.chat[0].content, book);
            const extra = outgoing.chat[1].content;
            assert.doesNotMatch(extra, /每楼最多|本楼已经显示|不再添加手机注释|不要再切换应用/);
            if (instruction) assert.ok(!extra.includes(instruction));
        }
    }
    ctx.chat[0].mes += '\n他点开微博热搜。\n' + tag({type:'hot',titles:['江桥通车'],anchor:'他点开微博热搜'});
    p.sync();
    assert.deepEqual(p.timeline.scenes.map(s => s.event.anchor), ['他给你发来微信', '他点开微博热搜']);
});

const expand = (s) => s.replaceAll('{{char}}', '沈砚').replaceAll('{{user}}', '小迟');
const templates = (e) => [...e.content.matchAll(/<!--JJPHONE (.*?)-->/g)].map((m) => JSON.parse(expand(m[1])));

test('微信互动与总则常驻，七类应用和表情包库各有可编辑的触发词，未命中也有最小格式', () => {
    assert.ok(entries.slice(0, 2).every(e => e.constant));
    for (const e of entries) {
        assert.doesNotMatch(e.content, /玩家|用户|角色|每幕首条|4 至 20|每楼最多/);
        assert.ok(e.content.includes('\n\n【'), e.comment);
        assert.equal(e.probability, 100);
        assert.equal(e.disable, false);
        assert.equal(e.matchWholeWords, false);
        assert.equal(e.scanDepth, e.content.startsWith(bookHeader(groups.stickers)) ? 1 : 3);
        assert.equal(e.caseSensitive, false);
        assert.equal(new Set(e.key).size, e.key.length);
        for (const data of templates(e)) assert.deepEqual(parseEvents({mes:tag(data)}, '小迟', '沈砚'), [], e.comment);
    }
    const wechat = entries[1].content;
    for (const section of ['加好友','好友验证','文字','语音','照片','表情包','拍一拍','位置','名片','红包','转账','退回','分享歌曲','朋友圈','点赞','评论','回复'])
        assert.ok(wechat.includes(section), section);
    for (const marker of ['{{char}}', '{{user}}', 'friendRequest', 'friendAccepted', 'momentInteraction'])
        assert.ok(wechat.includes(marker), marker);
    const probes = [
        ['她点开了工作群', '群里又有人说话了', '他翻看两人的聊天记录'],
        ['助理发来一条短信', '接听电话', '看看收件箱', '她收到了验证码', '有封邮件'],
        ['刷微博', '点开热搜', '他瞥了一眼话题榜'],
        ['她点开小红书', '我刷到一篇探店笔记', '看看XHS'],
        ['校园论坛', '发在贴吧', '打开豆瓣', '看楼主的回帖'],
        ['美团外卖', '看看物流', '他点进淘宝', '骑手到了', '查一下订单'],
        ['网易云音乐', '他的闹钟响了', '日历提醒', '开始检票', '地图导航', '银行扣款'],
        ['他发表情包了', '给我回一张表情动图', '又开始斗图', '扔了一个动态表情', '发个动图', '回了个表情'],
    ];
    entries.slice(2).forEach((e, i) => {
        assert.ok(!e.constant && e.key.every(k => k && !k.startsWith('/')), e.comment);
        for (const s of probes[i]) assert.ok(e.key.some(k => s.toLowerCase().includes(k.toLowerCase())), s);
    });
    const ordinary = '他们沿着河堤往前走。';
    const activated = entries.filter(e => e.constant || e.key.some(k => ordinary.includes(k)));
    assert.equal(activated.length, 2);
    const prompt = activated.map(e => e.content).join('\n');
    for (const type of new Set(entries.flatMap(templates).map(d => d.type))) {
        assert.ok(prompt.includes(type), type);
    }
});

test('逐条替换世界书示例，按实际编号、当前机主和对应页面验证正文与小手机', () => {
    for (const e of entries) for (const data of templates(e)) {
        const { p, add, render, ctx } = fixture();
        const label = e.comment + ' ' + data.type + ' ' + (data.title || data.text || data.app || '');
        const d = { ...data, anchor: '窗边的屏幕微微亮起', time:'21:16' };
        if (d.type === 'recall') add(tag({type:'msg',from:p.main,text:d.targetText}));
        if (d.type === 'react' || d.quoteText)
            add(tag({type:'msg',from:p.me,to:p.main,text:d.targetText || d.quoteText}));
        if (d.type === 'receipt') {
            add(tag({type:'transfer',from:p.me,to:p.main,amount:65,note:'返程车费'}));
            d.target = [...p.timeline.payments.keys()][0];
        }
        if (d.type === 'momentInteraction') {
            p.social('moment','今天好晴朗');
            const post = [...p.timeline.moments.values()][0];
            if (d.replyTo) p.social('comment', '周末见吗', post);
            d.post = momentRef(post);
        }
        if (d.type === 'interaction') assert.ok(p.world.publish(d.app, '周末', d.postText + '，天气正好。'));
        if (d.order && !d.title) add(tag({ ...bookExamples[d.type === 'food' ? 'storyFood' : 'storyShop'][0], time: '20:45' }));
        const index = ctx.chat.length;
        add(d.anchor + '。\n' + tag(d) + '\n\n雨停了。');
        const pages = p.timeline.scenes.filter(s => s.ix === index);
        assert.ok(pages.length, label);
        for (const page of pages) {
            assert.equal(page.event.anchor, d.anchor, label);
            if (page.who) {
                const html = render('chat', {who:page.who,story:{scene:page,includes:()=>true,payment:x=>x}});
                assert.match(html, /class="dialogue [^]*id="draft"/, label);
                assert.ok(html.includes(page.who));
                if (d.share) assert.match(html,/data-act="openShare"/);
                if (d.type === 'friendAccepted') assert.match(html,/现在可以开始聊天/);
                if (d.type === 'receipt') assert.match(html,/已收款/);
                if (d.type === 'recall') assert.match(html,/撤回了一条消息/);
                if (d.type === 'react') assert.match(html,/class="reaction">❤️/);
                if (d.quoteText) assert.match(html,/data-act="jump"/);
                continue;
            }
            if (page.route) {
                const html = render(page.route,{story:{scene:page}});
                assert.match(html, page.route === 'newFriends' ? /data-act="verifyFriend"/ : /data-act="comment"/, label);
                continue;
            }
            const html = scenePage(p,page);
            assert.doesNotMatch(html,/textarea|data-act="(?:like|comment|send|groupSend|w-order|w-reply|replyMoment|acceptFriend)"/, label);
            if (d.device === 'char') {
                const mobile = render('characterScreen',{screenId:page.id});
                assert.equal(html.slice(html.indexOf('</div>')+6),mobile.slice(mobile.indexOf('</div>')+6),label);
                assert.equal(p.timeline.stream.length,0,label);
                assert.equal(p.unbox().length,0,label);
            } else if (page.event.app) {
                const native = render(page.event.app, { readerId:page.id });
                assert.equal(native.slice(native.indexOf('<main')),html.slice(html.indexOf('<main')), label);
            } else {
                const mobile = render('records', { channel:page.event.channel });
                assert.ok(mobile.includes(d.text),label);
            }
        }
        if (d.share) assert.ok(pages.some(s=>s.who === p.main),label);
    }
});

test('旁观微信与朋友圈共用气泡和动态样式，旁观音乐共用唱片，均无交互或跨账号记录', () => {
    const {p,add,render} = fixture();
    add('他点开小齐的聊天框。\n' + tag({...bookExamples.screen[0],anchor:'他点开小齐的聊天框'}) +
        '\n' + tag({...bookExamples.privateReply[0],time:'08:01'}));
    const chat = p.timeline.scenes.at(-1);
    assert.equal(chat.items.length,2);
    assert.match(scenePage(p,chat),/class="dialogue"[^]*class="bubble">我把灯光表[^]*class="brow out"[^]*收到，我晚上看/);
    assert.ok(!render('list').includes(chat.id));
    assert.ok(render('characterPhone').includes(chat.id));
    add(tag({...bookExamples.privateMoment[0],time:'08:02'}));
    const post = p.timeline.scenes.at(-1);
    assert.match(scenePage(p,post),/data-moment=[^]*今天提早收工[^]*阿梨[^]*沈砚[^]*辛苦了/);
    assert.ok(render('moments').includes(post.id));
    add(tag({...bookExamples.storyMusic[0],time:'08:03'}));
    const music = p.timeline.scenes.at(-1);
    assert.match(scenePage(p,music),/网易云音乐[^]*class="m-stage"[^]*沿岸[^]*海风乐队/);
    for(const s of [chat,post,music]) assert.doesNotMatch(scenePage(p,s),/<button|<textarea|data-act=|data-msg=/);
    assert.equal(p.timeline.stream.length,0);
    assert.equal(p.timeline.moments.size,0);
    assert.equal(p.timeline.payments.size,0);
    assert.equal(p.unbox().length,0);
});

test('从正文“新的朋友”验证后，小手机和同楼的申请状态一致，待验证时私聊不能越过申请', () => {
    const {p,add,render} = fixture();
    add('他发来一条好友申请。\n' + tag({...bookExamples.request[0],text:'刚才在画展见过。'}));
    const scene=p.timeline.scenes.at(-1);
    const inline=()=>render('newFriends',{story:{scene}});
    assert.equal(scene.route, 'newFriends');
    assert.match(inline(),/verifyFriend[^]*刚才在画展见过/);
    assert.ok(p.needsVerification(p.main));
    add(tag({type:'friendAccepted',from:'{{char}}'})+'\n'+tag({type:'msg',from:'{{char}}',text:'不可提前显示'}));
    assert.equal(p.history(p.main).length,0);
    assert.equal(p.acceptFriend(scene.id),p.main);
    assert.match(inline(),/已添加/);
    assert.match(render('newFriends'),/已添加/);
    add(tag({type:'msg',from:'{{char}}',to:'{{user}}',text:'周末见。'}));
    assert.equal(p.history(p.main).length,1);
    assert.match(render('chat',{who:p.main}),/现在可以开始聊天[^]*周末见。/);
});

const libraryEntry = entries.find(e => e.content.startsWith(bookHeader(groups.stickers)));
const blue = entries.filter(e => e.constant).map(e => expand(e.content)).join('\n');
function storyStickerFixture() {
    const {p,ctx}=fixture();
    const media = 'https://stickers.invalid/dog.gif';
    const pack = [customSticker('小狗蹭蹭', '撒娇求抱抱', media)];
    p.prefs.stickers = pack;
    assert.ok(editSticker(p,'贴贴',true,'轻轻靠近','想贴近对方'));
    assert.ok(removeSticker(p,'晚安',true));
    function prompt(mes, {type='normal', entry=libraryEntry, wi}={}) {
        ctx.chat.push({name:p.me,is_user:true,mes,send_date:'d'+ctx.chat.length});
        p.sync();
        const activate = !entry.disable && entry.key.some(k=>mes.toLowerCase().includes(k.toLowerCase()));
        wi ??= [blue,activate ? expand(entry.content) : ''].join('\n');
        p.intercept(structuredClone(ctx.chat),16000,type);
        const data = ctx.mainApi === 'openai'
            ? { chat: [{content:[{text:wi}]},{content:ctx.sent}] }
            : { prompt:wi + '\n' + ctx.sent };
        ctx.eventSource.emit(ctx.mainApi === 'openai' ? 'ready' : 'complete',data);
        return data.chat ? data.chat[0].content[0].text + '\n' + data.chat[1].content : data.prompt;
    }
    return {p,ctx,pack,prompt};
}
test('正文无关键词、本轮命中、微信和一起听都能写意图，组装请求从不遍历表情库', () => {
    assert.deepEqual(libraryEntry.key,stickerKeywords);
    assert.equal(libraryEntry.scanDepth,1);
    assert.ok(!libraryEntry.constant && libraryEntry.excludeRecursion && libraryEntry.preventRecursion);
    assert.equal(libraryEntry.sticky,null);
    assert.match(blue,/【微信私聊 · 表情包】[^【]*intent[^【]*fallback/);
    const {p,ctx,pack,prompt} = storyStickerFixture();
    let reads = 0;
    Object.defineProperty(p.prefs,'stickers',{get(){ reads++; return pack; }});
    const privateContent = /当前微信表情库|小狗蹭蹭|撒娇求抱抱|轻轻靠近|想贴近对方|stickers\.invalid|咕叽Phone资料/;
    for (const api of ['openai','other']) {
        ctx.mainApi=api;
        for (const line of ['风吹过山坡。','他发来微信。','她的表情很微妙。','他给我发表情包。','来斗图。','她想发表情动图。','发了一张动图','来张gif表情']) {
            const s=prompt(line);
            assert.match(s,/intent.*fallback/);
            assert.doesNotMatch(s, privateContent);
            assert.equal(s.split('插件本地选图').length,2,api+line);
            assert.doesNotMatch(prompt('然后呢？'),privateContent);
        }
        for (const opt of [{inputs:['早安']},{music:'共听'},{retry:true}]) {
            const s=onlinePrompt(p,p.main,opt);
            assert.match(s,/"type":"sticker","intent":.*"fallback"/);
            assert.doesNotMatch(s,privateContent);
        }
    }
    assert.equal(reads,0);
});
test('第十条自定义触发、蓝灯或停用只影响示例，不影响主动发表情，也不注入库', () => {
    const {p,prompt}=storyStickerFixture();
    const entry={...libraryEntry,key:['小狗出场']};
    assert.doesNotMatch(prompt('发表情包',{entry}),/"type":"sticker"/);
    assert.match(prompt('小狗出场',{entry}),/"type":"sticker","from":"沈砚","intent"/);
    const off=prompt('斗图',{entry:{...libraryEntry,disable:true}});
    assert.doesNotMatch(off,/"type":"sticker"/);
    assert.match(off,/intent.*fallback/);
    assert.ok(editSticker(p,0,false,'小狗摇尾巴','超开心'));
    const manual=prompt('继续吧',{wi:blue+'\n'+expand(libraryEntry.content)});
    assert.match(manual,/"type":"sticker"/);
    assert.doesNotMatch(manual,/小狗摇尾巴|超开心|小狗蹭蹭|撒娇求抱抱/);
    assert.ok(removeSticker(p,0,false));
    assert.doesNotMatch(prompt('再来斗图。'),/小狗摇尾巴/);
});
test('酒馆扫到附加的聊天记录、正文关键词或隐藏文字时均不注入整库', () => {
    const {p,ctx}=storyStickerFixture();
    function generate(mes) {
        ctx.chat.push({name:p.main,mes,send_date:'d'+ctx.chat.length});
        const outgoing=structuredClone(ctx.chat);
        p.intercept(outgoing,16000,'normal');
        const scan=outgoing.at(-1).mes;
        assert.ok(libraryEntry.key.some(key=>scan.includes(key)));
        const data={chat:[{content:blue+'\n'+expand(libraryEntry.content)},{content:ctx.sent}]};
        ctx.eventSource.emit('ready',data);
        return data.chat[1].content;
    }
    const record=tag({type:'sticker',from:p.main,text:'小狗蹭蹭'});
    for (const line of ['他打开了微信。'+record, '她看了看屏幕。<think>表情包</think>', '他低下头。<draw>表情动图</draw>'])
        assert.doesNotMatch(generate(line),/当前微信表情库|小狗蹭蹭|撒娇求抱抱/);
    assert.equal(stickerSrc(p.history(p.main)[0]),'https://stickers.invalid/dog.gif');
    assert.doesNotMatch(generate('他回了张表情动图。'+record),/小狗蹭蹭|撒娇求抱抱/);
});
test('只替换旧版世界书发出副本里的表情默认句，保留自定义文字，兼容扩展名宏和旧合并条目', () => {
    const {prompt,ctx}=storyStickerFixture();
    const old='本轮附有表情库时，按语气选图，单独发一条 sticker。没有可选表情时自然回文字或 emoji，不编名称。';
    const rule=blue.replace(/(【微信私聊 · 表情包】\n)[^\n]+/, '$1'+old+'\n不在严肃时斗图。');
    const extra=bookHeader(groups.stickers)+'\n从本轮【当前微信表情库】里挑符合沈砚语气的图。每项第一个值是名称，第二个值是可选释义。\n'+
        '静态和动态表情都用 sticker。text 只照抄名称，保留符号与数字。不要写释义、图片地址或文件名。\n'+
        tag({type:'sticker',from:'沈砚',text:'贴贴',anchor:'他挑了张撒娇的表情包'})+'\n【/咕叽Phone】';
    for (const api of ['openai','other']) {
        ctx.mainApi=api;
        for (const wi of [rule, rule+'\n'+extra, rule.replace('【微信私聊 · 拍一拍】',tag(bookExamples.sticker[0])+'\n【微信私聊 · 拍一拍】')]) {
            const s=prompt('普通微信',{wi:wi+'\n其他书保留原样'});
            assert.match(s,/intent.*fallback/);
            assert.match(s,/不在严肃时斗图。/);
            assert.match(s,/其他书保留原样/);
            assert.doesNotMatch(s,/本轮附有表情库|当前微信表情库|只照抄名称|小狗蹭蹭|"text":"贴贴"/);
            assert.ok(wi.includes(old));
        }
    }
});

test('微信双方的表情包、位置、名片、语音、拍一拍和照片使用真实会话，保留首次绑定的图片', () => {
    const {p, add, render} = fixture();
    const src = 'https://stickers.invalid/a.gif';
    p.prefs.stickers.push(customSticker('蹭蹭（2）','求安慰',src));
    const items = [
        {type:'sticker',text:'蹭蹭（2）',stickerUrl:'https://invalid.invalid/user.png'},
        {type:'location',text:'南山公园'}, {type:'contact',text:'阿岚'},
        {type:'msg',text:'[语音 3秒] 等我一下'}, {type:'msg',text:'[拍一拍] 拍了拍你'},
        {type:'photo',text:'屋檐和雨滴'},
    ];
    for (const [from,to] of [[p.main,p.me],[p.me,p.main]])
        add('他看了看手机。' + tag(items.map(e=>({...e,from,to}))));
    const formats = ['sticker','place','contact','voice','pat','photo'];
    assert.deepEqual(p.history(p.main).map(e=>e.format),formats.concat(formats));
    assert.ok(removeSticker(p,0,false));
    p.prefs.stickers.push(customSticker('蹭蹭（2）','新的图','https://stickers.invalid/b.gif'));
    p.refresh();
    for (const message of p.history(p.main).filter(e=>e.format==='sticker')) {
        assert.equal(stickerSrc(message),src);
        assert.equal(message.meaning,'求安慰');
    }
    const scene=p.timeline.scenes.at(-1);
    for (const story of [undefined, {scene,includes:()=>true,payment:e=>e}]) {
        const html = render('chat',{who:p.main,story});
        assert.equal(html.split(src).length,3);
        assert.doesNotMatch(html,/invalid\.invalid/);
        for (const action of ['play','preview','audio','faces','plus','send'])
            assert.ok(html.includes('data-act="'+action+'"'));
    }
});

test('微信引用、表情回应和撤回只匹配同一联系人的真实原话，不能操作旁观消息、他人或款项', () => {
    const {p,add,ctx,render}=fixture();
    const mine={type:'msg',from:p.me,to:p.main,text:'门口等你！'};
    const sent={type:'msg',from:p.main,text:'我到了东门'};
    add(tag([mine,{...mine,to:'阿岚'},sent,{...sent,from:'阿岚'},{type:'transfer',amount:50,from:p.main}]));
    const [a,b,c] = p.history(p.main);
    const react={type:'react',from:p.main,targetText:mine.text,icon:'🥺'};
    const recall={type:'recall',from:p.main,targetText:sent.text};
    add(tag([{type:'msg',from:p.main,text:'好！',quoteText:mine.text}, react,recall,
        {...recall,targetText:mine.text},{...recall,targetText:c.text},{...react,device:'char',icon:'😂'},
        {...react,from:p.me,to:p.main,icon:'😡'}]));
    const messages = p.timeline.messages;
    assert.equal(messages.get(a.id).reaction,'🥺');
    assert.equal(messages.get(b.id).recalled,true);
    assert.ok(!messages.get(c.id).recalled);
    assert.equal(p.history(p.main).at(-1).quote,a.id);
    assert.ok(p.history('阿岚').every(e=>!e.reaction&&!e.recalled));
    assert.match(render('chat',{who:p.main}),/已撤回|撤回了一条消息/);
    ctx.chat.pop(); p.sync();
    assert.ok(!p.timeline.messages.get(b.id).recalled);
    assert.ok(!p.timeline.messages.get(a.id).reaction);
    add(tag([{...mine,again:true},sent,react,recall,{type:'msg',from:p.main,text:'收到',quoteText:mine.text}]));
    assert.ok(p.history(p.main).every(e=>!e.reaction&&!e.recalled&&!e.quote));
});

test('对方的收款通知留在具名手机，我的微信支付按真实账单显示，回退楼层后同步清理', () => {
    const { p, ctx, add, render } = fixture();
    add(tag(screen('app', {app:'微信支付',title:'收款到账通知',from:'收款助手',text:'微信收款 ¥80.00'})));
    assert.doesNotMatch(render('home'), /微信支付|角色手机/);
    assert.match(render('home'), /论坛[^]*豆瓣小组[^]*邮箱[^]*沈砚/);
    assert.match(render('characterPhone'), /收款到账通知/);
    assert.doesNotMatch(render('people'), /wechatPay/);
    assert.match(render('list'), /data-act="wechatPay"/);
    assert.match(render('wechatPay'), /暂无付款记录/);
    const sent = {type:'transfer',from:'{{user}}',to:'{{char}}'};
    add(tag({...sent,amount:80,receipt:'accept',note:'晚餐',time:'17:07'}));
    add(tag({...sent,type:'red',amount:3,receipt:'refund',time:'17:09'}));
    add(tag({...sent,amount:4,time:'17:11'}));
    add(tag({type:'transfer',from:'{{char}}',to:'{{user}}',amount:10}));
    const before = wallet(p);
    assert.equal(before.spent, 8000);
    const html = render('wechatPay');
    assert.equal(html.match(/class="pay-notice/g)?.length, 3);
    assert.match(html, /转账待领取[^]*4\.00[^]*红包已退回[^]*3\.00[^]*转账成功[^]*80\.00[^]*沈砚[^]*晚餐/);
    assert.doesNotMatch(html, /收款到账通知|10\.00/);
    assert.deepEqual(wallet(p), before);
    ctx.chat.splice(1);
    p.sync();
    assert.match(render('wechatPay'), /暂无付款记录/);
    assert.equal(wallet(p).spent, 0);
});
test('自己的微信支付通知从会话列表进入，查看时只读本人的通知，不重复扣款', () => {
    const { p, add, render } = fixture();
    add(tag({type:'app',app:'微信支付',from:'微信支付',title:'付款成功',text:'书店 ¥12.00',notify:true}));
    add(tag({type:'app',app:'支付宝',from:'支付宝',title:'骑行支付',text:'骑行 ¥1.00',notify:true}));
    assert.doesNotMatch(render('home'), /微信支付/);
    assert.match(render('home'), /data-act="characterPhone"[^>]*aria-label="沈砚"/);
    assert.doesNotMatch(render('characterPhone'), /付款成功|书店|骑行支付/);
    assert.match(render('home'), /支付宝/);
    assert.match(render('list'), /微信支付[^]*付款成功/);
    assert.equal(p.unbox().length, 2);
    const html = render('wechatPay');
    assert.match(html, /付款成功[^]*12\.00[^]*书店/);
    assert.doesNotMatch(html, /骑行/);
    assert.deepEqual(p.unbox().map(e => e.channel), ['支付宝']);
    assert.equal(wallet(p).rows.length, 0);
});

test('微信收款、支付通知、来电、快递与备忘录共用只读页面，金额不入账，明细不猜测', () => {
    const { p,add,render }=fixture();
    for (const [data, pattern] of [
        [{type:'app',app:'微信支付',from:'收款助手',title:'收款到账通知',text:'微信收款 ¥80.00'},/wx-pay[^]*收款到账通知[^]*微信收款[^]*80\.00[^]*收款助手/],
        [{type:'screen',app:'微信支付',from:'收款助手',title:'到账通知',text:'微信收款 ￥1,028.7'},/wx-pay[^]*1028\.70/],
        [{type:'notice',app:'支付宝',from:'店铺',title:'付款成功',text:'晴天书店 42.00 元'},/pay-notice[^]*付款成功[^]*42\.00[^]*晴天书店/],
        [{type:'call',from:'助理',title:'未接来电',text:'响铃 18 秒'},/call-log missed[^]*助理[^]*未接来电[^]*响铃 18 秒/],
        [{type:'app',app:'备忘录',title:'回家路上',text:'花店 <b>相片</b>'},/notes-page[^]*回家路上[^]*&lt;b&gt;相片/],
        [{type:'app',app:'快递',title:'取件提醒',text:'取件码 3-8-1771'},/parcel-code[^]*3-8-1771/],
    ]) {
        add(tag({...data,device:'char',time:'17:07'}));
        const scene = p.timeline.scenes.at(-1);
        const inline = scenePage(p,scene);
        assert.match(inline,pattern);
        assert.doesNotMatch(inline,/<button|textarea|data-act|data-msg|type="submit"/);
        const mobile=render('characterScreen',{screenId:scene.id});
        assert.equal(inline.slice(inline.indexOf('</div>')),mobile.slice(mobile.indexOf('</div>')));
    }
    for (const text of ['明天 17:07 查看', '余额 850.00 元','已付 ¥18.00，退款 ¥5.00']) {
        add(tag({type:'app',device:'char',app:'微信支付',title:'交易通知',text}));
        const html = scenePage(p,p.timeline.scenes.at(-1));
        assert.ok(html.includes(text));
        assert.doesNotMatch(html,/class="pay-total"/);
    }
    assert.equal(p.timeline.payments.size,0);
    assert.equal(p.timeline.stream.length,0);
    assert.equal(p.unbox().length,0);
});
