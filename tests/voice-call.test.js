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

test('微信语音来电识别旧格式、标题和状态，正在呼入时显示联系人和两个操作', () => {
    for (const data of [invite, {...invite,title:'微信语音来电',text:''},
        {...invite,title:'微信语音通话',text:'等待接听'}, {...invite,app:'微信',text:'来电'},
        {...invite,title:'微信',text:'邀请你进行语音通话'}, {...invite,text:'微信语音通话邀请'}]) {
        const {p,add,alerts} = setup();
        const scene = add(data);
        assert.equal(scene.route, 'voiceCall', JSON.stringify(data));
        const html = scenePage(p, scene);
        assert.match(html,/voice-person[^]*顾远[^]*邀请你语音通话/);
        assert.match(html,/voice-decline[^]*拒绝[^]*voice-answer[^]*接听/);
        assert.doesNotMatch(html,/call-log|service-head|<audio|<video/);
        assert.equal(p.unbox().length, 1);
        assert.equal(alerts.length, 1);
        assert.match(banner(alerts[0],p),/邀请你语音通话/);
    }
});
test('未接、已结束、普通电话和角色旁观画面不能接听，语音气泡不变', () => {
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
        assert.doesNotMatch(html, /voice-answer|voice-decline/);
        assert.equal(p.answerCall(page.id,'answer'),false);
    }
    const {p,add} = setup();
    add({...invite,type:'voice',text:'你收到微信语音来电了吗'});
    assert.equal(p.history(p.main)[0].format,'voice');
    assert.equal(p.timeline.voiceCalls.size,0);
});
test('接听到挂断共用同一状态，给正文和本人回传，重载后不可重复接听', () => {
    const {p,ctx,add} = setup();
    const {id} = add(invite);
    const data = structuredClone(ctx.chat);
    assert.equal(p.answerCall(id,'end'),false);
    assert.equal(p.answerCall(id,'answer'),true);
    assert.equal(p.unbox().length,0);
    assert.equal(p.answerCall(id,'answer'),false);
    assert.equal(p.answerCall(id,'decline'),false);
    assert.match(view({p,route:'voiceCall',callId:id}),/语音通话中[^]*挂断/);
    assert.match(storyPrompt(p, p.me, null, '', p.timeline, new Set()),/已经接通/);
    assert.match(view({p,route:'records',channel:'电话'}),/voiceCall/);
    assert.equal(p.answerCall(id,'end'),true);
    ctx.chatMetadata = structuredClone(ctx.chatMetadata);
    p.attach();
    assert.equal(p.answerCall(id,'end'),false);
    assert.equal(p.timeline.voiceCalls.get(id).callState,'ended');
    assert.equal(p.timeline.activeCall,undefined);
    assert.equal(p.timeline.stream.filter(e=>e.kind==='voiceDecision').length,2);
    const copy = structuredClone(ctx.chat);
    p.intercept(copy, 8000, 'normal');
    assert.match(copy[0].mes,/接听了顾远的微信语音通话[^]*挂断了顾远的微信语音通话/);
    assert.deepEqual(ctx.chat,data);
    assert.ok(recentPhone(p,p.main).some(e=>e.text.includes('挂断了')));
    assert.ok(!recentPhone(p,'小满').some(e=>e.text.includes('挂断了')));
});
test('拒接不拨号、不发消息、不改变酒馆楼层，重抽与其他窗口互相隔离', () => {
    const {p,ctx,add} = setup();
    const {id} = add(invite);
    assert.equal(p.answerCall(id,'decline'),true);
    assert.equal(p.answerCall(id,'answer'),false);
    assert.equal(p.history(p.main).length,0);
    assert.equal(ctx.chat.length,1);
    assert.match(view({p,route:'records',channel:'电话'}),/已拒绝/);
    const saved = ctx.chat[0].mes;
    ctx.chat[0].mes = '这次没有打来。';
    p.sync();
    assert.equal(p.timeline.voiceCalls.size,0);
    assert.equal(p.timeline.stream.length,0);
    ctx.chat[0].mes = saved;
    p.sync();
    assert.equal(p.timeline.voiceCalls.get(id).callState,'declined');
    ctx.chatId = 'B';
    assert.equal(p.answerCall(id,'answer'),false);
    ctx.chatMetadata = {};
    p.attach();
    assert.equal(p.timeline.voiceCalls.get(id).callState,'ringing');
});
test('挂断、后续来电和拉黑会让旧按钮失效，黑名单不影响普通电话', () => {
    const {p,add,alerts} = setup();
    const first = add(invite);
    const second = add({...invite,from:'小满'});
    assert.equal(p.answerCall(first.id,'answer'),false);
    assert.equal(p.answerCall(second.id,'answer'),true);
    add({...invite,from:'小满',text:'微信语音通话已结束'});
    assert.equal(p.answerCall(second.id,'end'),false);
    const third = add(invite);
    assert.ok(p.manageFriend(p.main,'block'));
    assert.equal(p.answerCall(third.id,'answer'),false);
    alerts.length = 0;
    add(invite);
    assert.equal(alerts.length,0);
    add({...invite,text:'来电'});
    assert.equal(alerts.length,1);
});
test('正文同一句来电和注释只算一次，提议、引用和语音消息不会启动通话', () => {
    for (const line of ['他给你打来了一通微信语音电话。','他给你打来微信语音通话。']) {
        const {p,add} = setup();
        add(line + tag(invite));
        assert.equal(p.timeline.voiceCalls.size,1);
        assert.equal(p.timeline.activeCall.from,p.main);
    }
    const {p,add} = setup();
    add('他打算给你打来微信语音电话。');
    add('他说：“他给你打来了微信语音电话。”');
    add('他给你发了一条微信语音。');
    assert.equal(p.timeline.voiceCalls.size,0);
    add('他给你打来了一通微信语音电话。');
    assert.equal(p.timeline.voiceCalls.size,1);
});

test('切换回复后原按钮失效，单纯查看通话记录不能替本人接听', () => {
    const {p,ctx,add} = setup();
    const {id} = add(invite);
    view({p,route:'records',channel:'电话'});
    assert.equal(p.timeline.activeCall.callState,'ringing');
    p.generating = true;
    assert.equal(p.answerCall(id,'answer'),false);
    p.generating = false;
    ctx.chat[0].mes = tag({...invite,text:'微信语音来电',status:'未接听'});
    assert.equal(p.answerCall(id,'answer'),false);
    assert.ok(!p.timeline.activeCall);
    assert.equal(p.db.turns.length,0);
});
test('剧情已推进时旧的未接邀请不持续响铃，已接通的通话可跨楼层挂断', () => {
    const {p,ctx,add} = setup();
    const {id} = add(invite);
    add('他收起手机走了。');
    assert.equal(p.timeline.activeCall, undefined);
    assert.equal(p.timeline.voiceCalls.get(id).callState, 'missed');
    assert.doesNotMatch(storyPrompt(p,p.me,null,'',p.timeline,new Set()), /正在呼叫/);
    assert.equal(p.answerCall(id,'answer'),false);
    ctx.chat.pop();
    p.sync();
    assert.equal(p.answerCall(id,'answer'),true);
    add('他隔着电话说了句晚安。');
    assert.equal(p.timeline.activeCall.callState,'connected');
    assert.equal(p.answerCall(id,'end'),true);
});
