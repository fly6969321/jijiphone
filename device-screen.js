// A character's screen is a snapshot in this story, never a switch of the
// player's account. Parse only the fields used by the read-only renderers.
import { readMoment, momentKind } from './moments.js';
import { appRecord } from './story-apps.js';
import { parseApp, canUpdateOrder, apps } from './world.js';

export function characterScreen(d, me, name, from, to, time, anchor) {
    if (!name || name === me) return;
    let item;
    if (d.type === 'screen' && ['微信', 'wechat', '微信私聊'].includes(d.app)) {
        // A bystander's conversation stays in the screen list. A real msg
        // belongs to the interactive account and is never inferred here.
        item = appRecord({ ...d, type: 'app', app: '微信私聊' }, me, from, time);
        if (item) item.title ||= from !== name ? from : '聊天记录';
    } else if (momentKind(d.type) || (d.type === 'screen' && momentKind(d.app))) {
        const post = readMoment(d);
        if (post) item = { ...post, kind: 'record', channel: '朋友圈', from, time, owner: me };
    } else if (d.type === 'screen') {
        item = appRecord({ ...d, type: 'app', app: '屏幕记录',
            title: [d.app, d.title].filter((s) => typeof s === 'string').join(' · ') }, me, from, time);
    } else if (['music', 'song', '音乐', '网易云'].includes(d.type)) {
        item = appRecord({ type: 'app', app: '音乐', title: d.title || d.song || d.text, text: d.artist }, me, from, time);
        if (item) item.artist = item.text;
    } else {
        item = appRecord(d, me, from, time) || parseApp(d, me, from, time);
    }
    if (!item) return;
    if (item.channel === '短信' && from === name) {
        if (!d.to || !to || to === name) return;
        item.to = to;
    }
    if (item.channel === '微信群') item.member = false;
    if (item.channel === '邮件') item.recipient = d.to ? to : name;
    if (item.kind === 'order' && d.recipient) item.recipient = d.recipient;
    return { ...item, deviceName: name, silent: true, anchor };
}

export function screenLabel(e) {
    return e.kind === 'trend' ? '微博热搜' : apps[e.app] || e.channel;
}

// These IDs are meaningful only inside a single character and branch.
// Rebuilding a swipe discards all status updates whose source is gone.
export function updateScreenOrder(orders, item) {
    const key = JSON.stringify([item.deviceName, item.app, item.orderKey || item.id]);
    const previous = orders.get(key);
    if (previous) {
        if (!canUpdateOrder(previous, item)) return;
        for (const field of ['from', 'recipient', 'store', 'title', 'cents']) item[field] = previous[field];
        for (const field of ['estimate', 'rider', 'note', 'text', 'photoQuery'])
            if (previous[field]) item[field] ||= previous[field];
    } else if (!item.title) return;
    orders.set(key, item);
    return item;
}
