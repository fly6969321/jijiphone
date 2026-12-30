// A character's screen is a snapshot in this story, never a switch of the
// player's account. Parse only the fields used by the read-only renderers.
import { readMoment, momentKind } from './moments.js';
import { appRecord } from './story-apps.js';
import { parseApp, canUpdateOrder, apps } from './world.js';

export const isDeviceChat = e => !!e.deviceName && (e.channel === '微信群' || e.channel === '微信私聊');

const deviceKey = e => JSON.stringify([e.deviceName, e.channel, e.title]);
const person = name => name.normalize('NFKC').trim().replace(/\s+/gu, ' ').toLowerCase();
const anonymous = /^(?:我|自己|你|他|她|角色|用户|玩家|群主|群友|群成员|成员|某人|陌生人|匿名|匿名用户|系统|系统消息|群通知|微信团队|管理员|发言人|微信用户|char|user|npc|\{\{.*\}\})(?:\s*[a-z\d一二三四五六七八九十甲乙丙丁戊己庚辛壬癸]+)?$/u;

// Collect evidence across all appearances of one title, including old replies.
// This index lives only for this projection. Never annotate a cached floor.
export function noteDeviceGroup(index, e) {
    if (!e.deviceName || e.channel !== '微信群') return;
    const key = deviceKey(e);
    let group = index.get(key);
    if (!group) {
        group = { key, device: e.deviceName, peers: new Set(), listed: false };
        index.set(key, group);
    }
    const self = person(e.deviceName), owner = person(e.owner);
    const add = name => {
        const peer = person(name);
        if (peer && peer !== self && peer !== owner && !anonymous.test(peer)) group.peers.add(peer);
    };
    if (e.members?.length) {
        group.listed = true;
        for (const name of e.members) add(name);
    }
    add(e.from);
}

// Only the character's read-only history uses these aliases. A single
// mutual friend, the device owner or a similar title is insufficient.
export function deviceGroupAliases(index) {
    if (index.size < 2) return;
    const aliases = new Map(), rosters = new Map(), byPeer = new Map();
    for (const group of index.values()) {
        if (group.peers.size < 2) continue;
        const names = [...group.peers].sort();
        const key = JSON.stringify([group.device, names]);
        let roster = rosters.get(key);
        if (!roster) {
            roster = { ...group, titles: [] };
            rosters.set(key, roster);
            for (const name of names) {
                if (!byPeer.has(name)) byPeer.set(name, []);
                byPeer.get(name).push(roster);
            }
        }
        roster.listed ||= group.listed;
        roster.titles.push(group.key);
    }
    for (const roster of rosters.values()) {
        const { peers, device, titles } = roster;
        let match = roster;
        // A short exchange may only show part of a known group. Require
        // a unique roster containing every speaker and at least 2/3 coverage.
        // Never chain partial matches or merge two unequal member lists.
        if (!roster.listed) {
            const names = [...peers];
            // Start with the least common participant on long chat histories.
            const pool = names.map(name => byPeer.get(name)).reduce((a, b) => a.length < b.length ? a : b);
            const candidates = pool.filter(other =>
                other.device === device && other.peers.size > peers.size &&
                names.every(name => other.peers.has(name)));
            if (candidates.length > 1) continue;
            if (candidates[0]?.listed &&
                peers.size * 3 >= candidates[0].peers.size * 2) match = candidates[0];
        }
        for (const title of titles) aliases.set(title, match.key);
    }
    return aliases;
}

// Keep the first ID for navigation. The latest event supplies both the
// list label and the conversation header. Preserve the original scene key.
export function appendDeviceChat(pages, e, aliases) {
    const original = deviceKey(e);
    const key = aliases?.get(original) ?? original;
    const thread = pages.get(key)?.[0];
    if (!thread) {
        pages.set(key, [{ id: e.id, key, at: e.at, ix: e.ix, event: e, items: [e] }]);
    } else {
        thread.items.push(e);
        thread.at = e.at;
        thread.ix = e.ix;
        thread.event = e;
    }
    return original;
}

export function characterScreen(d, me, name, from, to, time, anchor) {
    if (!name || name === me) return;
    let item;
    if (d.type === '微信私聊' || (['screen', 'app', '微信', 'wechat'].includes(d.type) &&
        ['微信', 'wechat', '微信私聊'].includes(d.app))) {
        // A bystander's conversation stays in the screen list. A real msg
        // belongs to the interactive account and is never inferred here.
        item = appRecord({ ...d, type: 'app', app: '微信私聊' }, me, from, time);
        if (item) item.title ||= from !== name ? from : d.to && to !== name ? to : '聊天记录';
    } else if (d.type === 'screen' && ['微信群', '微信群聊', '群聊', 'group'].includes(d.app)) {
        item = appRecord({ ...d, type: 'group' }, me, from, time);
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
