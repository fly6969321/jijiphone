// Screens are snapshots of the narrative. A later paragraph or a tap
// cannot turn an incoming invitation into a decision by the player.
const wechatVoice = /微信(?:语音|电话)|语音(?:通话|来电|电话|呼叫|邀请)|邀请你(?:进行)?语音|wechat(?:voice|audio)/i;
const finished = /未接|未应答|未回应|没有接|无人|无应答|无响应|拒接|拒绝|挂断|挂掉|取消|超时|忙线|占线|结束|通话时长|响铃\d+秒|\d+分\d+秒|\d+:\d\d/;
const history = /已接|已经接|接听了|接通了|已通|通话中|正在通话|通话记录|来电记录|呼出|去电|拨出|拨给|回拨|已拨|未拨通/;
const ringing = /来电|来话|呼入|正在呼叫|响铃|邀请你|通话邀请|语音邀请|等待(?:你|对方)?接(?:听|通)|^微信语音通话$/;

export function isVoiceInvite(e) {
    if (e.channel !== '电话' || e.deviceName || !e.from || e.from === e.owner || e.browsing) return false;
    const text = [e.title, e.text, e.callStatus].join('').replace(/\s+/g, '');
    return (e.wechat || wechatVoice.test(text)) && !/视频|语音留言|语音消息/.test(text) &&
        !finished.test(text) && !history.test(text) && ringing.test(text);
}
