// Replay both sides on the current story branch. A block and a deletion are
// independent, and lifting a block never accepts a friend request.
export const relationshipOps = new Map([
    ['friendDelete', 'delete'], ['friendBlock', 'block'], ['friendUnblock', 'unblock'],
    ['friendDeclined', 'decline'],
]);

export function relationChange(state = {}, op, mine) {
    const next = { ...state };
    const blocked = mine ? 'blocked' : 'blockedMe';
    const deleted = mine ? 'deleted' : 'deletedMe';
    if (op === 'block' && !state[blocked]) {
        next[blocked] = true;
        delete next.request;
        delete next.note;
    } else if (op === 'unblock' && state[blocked]) {
        delete next[blocked];
    } else if (op === 'delete' && !state[deleted]) {
        next[deleted] = true;
        delete next.request;
        delete next.note;
    } else if (mine && op === 'restore' && state.deleted && !state.blocked) {
        delete next.deleted;
    } else if (mine && op === 'request' && state.deletedMe && !state.request &&
        !state.blockedMe && !state.blocked && !state.deleted) {
        next.request = true;
    } else if (!mine && op === 'decline' && state.request) {
        delete next.request;
        delete next.note;
    } else return;
    return next;
}

export function relationLabel(s) {
    if (s?.blocked) return '你已将对方加入黑名单';
    if (s?.deleted) return '你已删除对方';
    if (s?.blockedMe) return '对方已将你加入黑名单';
    if (s?.request) return '好友申请已发送，等待对方验证';
    if (s?.deletedMe) return '对方已删除你，需重新验证好友';
    return '';
}

export function relationText(e) {
    const action = { block: '加入了黑名单', unblock: '移出了黑名单', delete: '从通讯录中删除了' };
    if (e.op === 'request') return e.from + ' 向 ' + e.to + ' 发送了好友申请' +
        (e.text ? '，验证消息为 ' + JSON.stringify(e.text) : '');
    if (e.op === 'decline') return e.from + ' 拒绝了 ' + e.to + ' 的好友申请';
    if (e.op === 'restore') return e.from + ' 重新添加了 ' + e.to;
    return e.from + ' 把 ' + e.to + ' ' + action[e.op];
}

export const relationshipRule =
    '仅当对方确实在微信对玩家操作时才写 JJPHONE 注释。type 用 friendDelete（删除好友）、friendBlock（拉黑）或 friendUnblock（解除拉黑），from 填操作者姓名。禁止替玩家操作。说气话、打算、假设或回忆都不执行。';

export function relationPrompt(timeline, me) {
    if (!timeline?.relations?.size) return '';
    const rows = [];
    let applying = false;
    for (const [name, s] of timeline.relations) {
        const facts = [];
        if (s.deleted) facts.push(me + '已删除对方');
        if (s.deletedMe) facts.push('对方已删除' + me);
        if (s.blocked) facts.push(me + '已拉黑对方');
        if (s.blockedMe) facts.push('对方已拉黑' + me);
        if (s.request) {
            applying = true;
            facts.push(me + '已发好友申请' + (s.note ? '，附言 ' + s.note : ''));
        }
        rows.push([name, ...facts]);
    }
    return '【当前微信关系】' + JSON.stringify(rows) +
        '。双方暂停私聊和朋友圈互动。删除或拉黑没有通知，未察觉的人不凭空知情，不影响线下和群聊。' +
        '各自只能解除自己的拉黑，拉黑期间不能加好友。删除后对方可以用 friendRequest 重新申请，等玩家通过。' +
        (applying
            ? '玩家已申请时，只有对方实际同意或拒绝才写 friendAccepted 或 friendDeclined，from 填对方姓名。' : '');
}
