// Local text matching only. Neither imported URLs nor the catalogue are model inputs.
const families = [
    '委屈 可怜 巴巴 泪汪汪 哭唧唧 呜呜 啜泣 🥺 😢',
    '撒娇 卖萌 娇嗔 嘤嘤',
    '抱抱 拥抱 求抱 贴贴 蹭蹭 贴近 依偎 🫂',
    '亲亲 亲吻 么么 啵啵 飞吻 😘',
    '开心 好耶 高兴 快乐 兴奋 欢呼 太棒 耶耶 🎉',
    '哈哈 大笑 爆笑 笑死 狂笑 🤣 😂',
    '生气 气鼓鼓 气愤 愤怒 炸毛 气呼呼 恼火 😡 😤',
    '伤心 难过 不开心 难受 大哭 流泪 😭',
    '安慰 摸摸头 摸头 安抚 哄哄 别哭 别生气',
    '想你 想念 思念 好想你',
    '晚安 睡觉 睡啦 困困 睡了 😴',
    '收到 明白 好的 知道啦 知道了 没问题 ok 👌',
    '震惊 吃惊 吓一跳 惊讶 目瞪口呆 😱',
    '求求 拜托 恳求 请求 🙏',
    '围观 吃瓜 看戏 🍿',
    '害羞 脸红 羞涩 捂脸 😳',
    '无语 白眼 无奈 🙄',
    '感谢 谢谢 多谢 感激',
    '道歉 对不起 错了 抱歉 认错',
    '疑惑 疑问 问号 不解 不懂 🤔',
    '加油 鼓励 打气 支持 💪',
    '再见 拜拜 挥手 👋',
].map(line => line.split(' '));

// Keep negation attached to its feeling. In particular 不开心 must not match 开心.
function terms(value) {
    return String(value || '').normalize('NFKC').toLowerCase()
        .replace(/(?:微信)?(?:表情动图|动态表情|表情包|表情图|动图|表情贴纸)|\.(?:gif|webp|png|jpe?g)\b/gu, ' ')
        .replace(/不开心/g, '难过').replace(/(?:别|不要)生气/g, '安抚').replace(/别哭/g, '安慰')
        .split(/[\s\p{P}|+~]+/u).filter(Boolean);
}
function includesTerm(text, word) {
    if (text === word) return true;
    if (word.length < 2) return false;
    if (/^[a-z]+$/.test(word)) return false;
    const pos = text.indexOf(word);
    return pos >= 0 && !/(不|别|没|不要|不是|拒绝)$/.test(text.slice(0, pos));
}
function overlap(a, b) {
    return a.some(x => b.some(y => includesTerm(x, y) || includesTerm(y, x)));
}
export function selectSticker(intent, items, seed = 0) {
    const query = [...new Set(terms(intent))];
    if (!query.length) return;
    const related = families.filter(group => group.some(word => query.some(q => includesTerm(q, word))));
    let best = 0;
    const choices = [];
    for (const [name, item] of items) {
        const words = [...terms(name), ...terms(item.meaning), ...terms(item.builtin)];
        let score = 0;
        for (const q of query) {
            if (words.includes(q)) score += 4;
            else if (overlap([q], words)) score += 3;
        }
        for (const group of related)
            if (group.some(word => words.some(w => includesTerm(w, word)))) score += 2;
        if (!score) continue;
        // Prefer an imported sticker when it conveys the same feeling.
        if (!item.builtin) score += 1.5;
        if (score < best) continue;
        if (score > best) choices.length = 0;
        best = score;
        choices.push(item);
    }
    if (choices.length) return choices[seed % choices.length];
}

// Also restore selections in the read-only projections used for swiping and
// retrying. The original intent stays in the event source, never in the UI.
export function restoreSticker(e, link) {
    if (!link || link.name !== e.note || link.from !== e.from || link.owner !== e.owner ||
        (link.to ?? link.owner) !== e.to || !!link.intent !== !!e.intent) return false;
    if (link.fallback) {
        delete e.format;
        delete e.note;
        e.text = link.fallback;
    } else {
        if (link.selected) {
            e.note = link.selected;
            e.text = '[表情包] ' + e.note;
        }
        if (link.media) {
            if (/^https?:\/\//i.test(link.media)) e.stickerUrl = link.media;
            else e.media = link.media;
        }
        if (link.meaning) e.meaning = link.meaning;
        if (link.builtin) e.builtin = link.builtin;
    }
    delete e.intent;
    delete e.fallback;
    return true;
}
