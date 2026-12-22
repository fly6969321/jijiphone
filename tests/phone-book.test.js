import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { EventEmitter } from 'node:events';
import { Phone } from '../phone.js';
import { sceneLine, inlineScreens } from '../story-scenes.js';
import { scenePage, view } from '../views.js';
import { parseEvents, stripTags } from '../engine.js';
import { momentRef } from '../moments.js';
import { scanLore, nativeSupplement } from '../context.js';
import { pageText, writePage, resetPage } from '../prompt-book.js';
import { onlinePrompt } from '../online-rules.js';
import { bookExamples } from '../story-formats.js';
import { stripStoryBook } from '../story-book.js';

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
    assert.equal(entries.filter((e) => e.constant).length, 6);
    assert.equal(entries.length, 31);
    assert.match(entries[0].content, /每楼最多一个手机事件[\s\S]*立刻另起一行[\s\S]*微信[\s\S]*JJPHONE /);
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
test('已有朋友圈的主模型回复和点赞落在原帖，正文只展示该条动态', () => {
    const {p,add,render}=fixture();
    p.social('moment','我在车站');
    const post = [...p.timeline.moments.values()][0];
    add('他给你留了言。\n'+tag({type:'momentInteraction',from:'角色',post:momentRef(post),comment:'等我',like:true,anchor:'他给你留了言'}));
    add(tag({type:'moment',text:'另一个帖子'}));
    const scene = p.timeline.scenes.find(s=>s.post===post.id);
    assert.equal(p.timeline.scenes.length,2);
    const html = render('moments',{story:{scene}});
    assert.match(html,/我在车站[\s\S]*等我/);
    assert.doesNotMatch(html,/另一个帖子/);
});
test('角色手机的每类内容可在正文章节和对应应用查看，角色记录不进入玩家收件箱或钱包', () => {
    const {p,add,render} = fixture();
    const tasks = [
        ['storyHot','weibo','西渡夜航恢复'], ['storyWeibo','weibo','自行车也能上吗'],
        ['storyXhs','xhs','折叠车'], ['storyForum','论坛','蓝鲸贴纸'], ['storyDouban','豆瓣小组','老戏院'],
        ['storyMail','邮件','三楼平面图.pdf'], ['storySms','sms','样片已放在前台'],
        ['storyFood','food','雪菜肉丝面'], ['storyShop','shop','胶片相机'],
        ['storyGroup','list','排练群'], ['storyNotice','日历','录音棚试音'], ['screen','屏幕记录','灯光表'],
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
        assert.ok(app.includes('data-arg="'+scene.id+'"'),route);
        assert.ok(render('characterScreen',{screenId:scene.id}).includes(phrase),route);
        if (extra) {
            assert.equal(scene.items.length,2);
            assert.ok(body.includes(second.text));
        }
    }
    assert.match(render('home'),/角色手机/);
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
    assert.match(render('sms'),/给小迟的短信[\s\S]*沈砚的手机/);
    assert.doesNotMatch(render('smsThread',{smsWho:'小陈'}),/仅角色可见/);
    assert.equal(p.timeline.stream.length,1);
    ctx.chat.splice(1); p.sync();
    assert.equal(p.timeline.scenes.length,1);
    assert.equal([...p.timeline.characterOrders.values()][0].status,'已下单');
    ctx.chat[0].mes = '雨停了。'; p.sync();
    assert.equal(p.timeline.characterPages.size,0);
    assert.equal(p.timeline.characterOrders.size,0);
    assert.doesNotMatch(render('home'),/角色手机/);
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

test('单屏默认开启，同楼连续气泡合并，额外事件保留在应用，关闭卡片不冒出下一屏', () => {
    const {p,ctx,add,render}=fixture();
    add('他发来微信。\n'+tag({type:'msg',text:'今晚去看电影吗？',anchor:'他发来微信'})+
        '\n'+tag({type:'photo',text:'两张浅蓝色票根'})+'\n他低头看短信。\n'+tag(screen('sms',{from:'影院',text:'影片开场提醒',anchor:'他低头看短信'})));
    add('他发了条朋友圈。\n'+tag({type:'moment',text:'电影散场了'}));
    const scenes=p.timeline.scenes;
    assert.equal(scenes.length,3);
    const pages=inlineScreens(scenes,ctx.chat,new Set());
    assert.equal(pages.size,2);
    assert.equal(pages.get(0).length,1);
    assert.equal(pages.get(0)[0].who,p.main);
    assert.equal(pages.get(0)[0].items.length,2);
    assert.equal(pages.get(1)[0].route,'moments');
    assert.match(render('sms'), /影院/);
    const closed=new Set([pages.get(0)[0].id]);
    assert.ok(!inlineScreens(scenes,ctx.chat,closed).has(0));
    assert.equal(inlineScreens(scenes,ctx.chat,new Set(),false).get(0).length,2);
    assert.equal(inlineScreens(scenes,ctx.chat,closed,false).get(0)[0].event.channel,'短信');
    assert.equal(p.timeline.scenes.length,3);
});

test('微信转发卡片和原应用联动，正文只创建可以回复的微信界面',()=>{
    const {p,ctx,add,render}=fixture();
    add('他向你转发一篇笔记。\n'+tag({type:'xhs',title:'秋日野餐',text:'带上桌布',from:'梨子',share:true,sender:'角色'}));
    const selected=inlineScreens(p.timeline.scenes,ctx.chat,new Set()).get(0);
    assert.equal(selected.length,1);
    assert.equal(selected[0].who,p.main);
    assert.match(render('xhs'),/秋日野餐/);
    assert.equal(p.history(p.main).length,1);
});

test('世界书和内置规则都只要求一个事件，含手机事件的续写不再补一屏', () => {
    const {p,ctx,add}=fixture();
    add('他发来微信。\n'+tag({type:'msg',text:'早上好！'}));
    const send=(type,book)=>{
        p.intercept(structuredClone(ctx.chat),16000,type);
        const data={chat:[{content:book},{content:ctx.sent}]};
        ctx.eventSource.emit('ready',data);
        return data.chat.map(x=>x.content).join('\n');
    };
    for(const book of [entries[0].content,'']){
        const prompt=send('continue',book);
        assert.equal(prompt.match(/每楼最多一个手机事件/g)?.length,1);
        assert.match(prompt,/本楼已经显示手机事件/);
        assert.doesNotMatch(send('normal',book),/本楼已经显示手机事件/);
    }
    p.setup({singleStoryScreen:false});
    assert.doesNotMatch(send('continue',''),/每楼最多一个手机事件|本楼已经显示手机事件/);
});

test('高密度历史楼层在挂载前截住额外页面，不消耗原始记录', () => {
    const scenes=Array.from({length:5000},(_,i)=>({ix:Math.floor(i/50),id:'page'+i,event:{}}));
    const selected=inlineScreens(scenes,[],new Set());
    assert.equal(selected.size,100);
    assert.equal([...selected.values()].flat().length,100);
    assert.equal(scenes.length,5000);
    assert.equal(selected.get(99)[0].id,'page4950');
});
