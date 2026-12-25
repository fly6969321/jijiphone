import test from 'node:test';
import assert from 'node:assert/strict';
import { Phone } from '../phone.js';
import { scenePage, view, banner } from '../views.js';
import { recentPhone } from '../context.js';
import { storyPrompt } from '../online-rules.js';

const tag = data => '<!--JJPHONE ' + JSON.stringify(data) + '-->';
const invite = {type:'call', from:'顾远', text:'微信语音来电', time:'18:14'};
function setup() {
    const ctx = { name1:'小迟', name2:'顾远', chatId:'A', chatMetadata:{}, extensionSettings:{}, chat:[] };
    const alerts = [];
    const p = new Phone(() => ctx, (kind, item) => { if (kind === 'incoming') alerts.push(item); });
    function add(data) {
        const ix = ctx.chat.length;
        ctx.chat.push({name:ctx.name2, mes:typeof data === 'string' ? data : tag(data), send_date:'s' + ix});
        p.sync(ix, true);
        return p.timeline.scenes.at(-1);
    }
    return { p, ctx, add, alerts };
}

test('旧版来电、标题和状态都能识别，图标仅供展示', () => {
    for (const data of [invite, {...invite,title:'微信语音来电',text:''},
        {...invite,title:'微信语音通话',text:'等待接听'}, {...invite,app:'微信',text:'来电'},
        {...invite,title:'微信',text:'邀请你进行语音通话'}, {...invite,text:'微信语音通话邀请'}]) {
        const {p,add,alerts} = setup();
        const scene = add(data);
        assert.equal(scene.route, undefined, 'uses a read-only story snapshot');
        const html = scenePage(p, scene);
        assert.match(html,/voice-person[^]*顾远[^]*邀请你语音通话/);
        assert.match(html,/voice-key decline[^]*拒绝[^]*voice-key answer[^]*接听/);
        assert.doesNotMatch(html,/call-log|service-head|<audio|<video|<button|data-act|tabindex|onclick/);
        assert.equal(p.unbox().length, 1);
        assert.equal(alerts.length, 1);
        assert.match(banner(alerts[0],p),/邀请你语音通话/);
    }
});
test('未接、已结束、普通电话和旁观画面保留原记录，语音气泡不变', () => {
    for (const data of [
        {text:'来电'}, {text:'未接来电'}, {text:'微信语音来电', title:'已拒绝'},
        {title:'微信语音来电',text:'对方已取消'}, {text:'微信语音通话',title:'通话时长 02:18'},
        {text:'微信语音来电', title:'通话已结束'}, {text:'微信语音来电', action:'browse'},
        {text:'微信视频来电'}, {device:'char',from:'同事'}, {from:'小迟'}, {to:'小满'},
    ]) {
        const {p,add} = setup();
        const page = add({...invite, ...data});
        const html = scenePage(p, page);
        assert.match(html, /call-log/);
        assert.doesNotMatch(html, /voice-invite/);
    }
    const {p,add} = setup();
    add({...invite,type:'voice',text:'你收到微信语音来电了吗'});
    assert.equal(p.history(p.main)[0].format,'voice');
    assert.equal(p.timeline.stream.some(e=>e.channel==='电话'), false);
});
test('查看通知和记录不产生通话操作，也不要求模型等待点击', () => {
    const {p,ctx,add} = setup();
    const {id} = add(invite);
    const data = structuredClone(ctx.chat);
    assert.match(view({p,route:'records',channel:'电话'}),/voiceCall/);
    assert.match(view({p,route:'voiceCall',callId:id}),/邀请你语音通话/);
    assert.equal(p.db.turns.length,0);
    assert.equal(p.history(p.main).length,0);
    assert.equal(p.timeline.stream.length,1);
    assert.doesNotMatch(storyPrompt(p, p.me, null, '', p.timeline, new Set()),/等待本人决定|已经接通|正在呼叫/);
    assert.deepEqual(ctx.chat,data);
});
test('结果取自当前楼层，重抽或切换聊天后不会串台', () => {
    const {p,ctx,add} = setup();
    const {id} = add(invite);
    const saved = ctx.chat[0].mes;
    ctx.chat[0].mes = tag({...invite,status:'已接听'});
    p.sync();
    assert.match(scenePage(p,p.timeline.scenes[0]),/call-log[^]*已接听/);
    assert.doesNotMatch(view({p,route:'voiceCall',callId:id}), /voice-invite/);
    ctx.chat[0].mes = saved;
    p.sync();
    assert.match(scenePage(p,p.timeline.scenes[0]),/voice-invite/);
    ctx.chatId = 'B';
    ctx.chatMetadata = {};
    ctx.chat = [];
    p.attach();
    assert.doesNotMatch(view({p,route:'voiceCall',callId:id}),/voice-invite/);
});
test('黑名单拦截微信语音邀请，不影响普通电话', () => {
    const {p,add,alerts} = setup();
    assert.ok(p.manageFriend(p.main,'block'));
    alerts.length = 0;
    add(invite);
    assert.equal(alerts.length,0);
    add({...invite,text:'来电'});
    assert.equal(alerts.length,1);
});
test('同一句来电和注释只显示一次，提议、引用和语音消息不会生成来电画面', () => {
    for (const line of ['他给你打来了一通微信语音电话。','他给你打来微信语音通话。']) {
        const {p,add} = setup();
        add(line + tag(invite));
        assert.equal(p.timeline.scenes.length,1);
        assert.match(scenePage(p,p.timeline.scenes[0]), /voice-invite/);
    }
    const {p,add} = setup();
    add('他打算给你打来微信语音电话。');
    add('他说：“他给你打来了微信语音电话。”');
    add('他给你发了一条微信语音。');
    assert.equal(p.timeline.stream.some(e=>e.channel==='电话'), false);
    assert.match(scenePage(p,add('他给你打来了一通微信语音电话。')), /voice-invite/);
});
test('不从后续楼层推断未接，旧楼层仍是当时的来电画面', () => {
    const {p,add} = setup();
    add(invite);
    add('他把手机收了起来。');
    assert.match(scenePage(p,p.timeline.scenes[0]), /voice-invite/);
    assert.doesNotMatch(view({p,route:'records',channel:'电话'}), /未接|接通|拒接|通话已结束/);
    for (const status of ['已接听', '已拒接', '未接听', '通话已结束']) {
        const page = add({...invite,status});
        assert.match(scenePage(p,page), new RegExp('call-log[^]*' + status));
        assert.match(scenePage(p,p.timeline.scenes[0]), /voice-invite/);
    }
});
test('升级后忽略 0.21.21 本地操作，不删存档也不向正文回传决定', () => {
    const {p,ctx,add} = setup();
    const {id,at} = add(invite);
    p.record([{id:'old',kind:'voiceDecision',op:'answer',target:id,from:p.me,to:p.main,owner:p.me,silent:true}],at);
    ctx.chatMetadata = structuredClone(ctx.chatMetadata);
    p.attach();
    assert.equal(p.db.turns.length,1);
    assert.equal(p.timeline.stream.some(e=>e.kind==='voiceDecision'), false);
    assert.equal(recentPhone(p,p.main).some(e=>e.text.includes('接听了')),false);
    const copy = structuredClone(ctx.chat);
    p.intercept(copy,8000,'normal');
    assert.doesNotMatch(copy[0].mes,/接听了顾远|已经接通|等待本人决定|正在呼叫/);
    assert.match(scenePage(p,p.timeline.scenes[0]), /voice-invite/);
});
