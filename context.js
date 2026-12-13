import { historyDefaults, PhoneApiError } from './api.js';
import { line, storyText, stripTags, uid } from './engine.js';
import { appContext, socialRound } from './world.js';

function count(p, key) {
    const n = p.prefs.api?.[key];
    return Number.isSafeInteger(n) && n >= 0 ? n : historyDefaults[key];
}

// Only resolve identity macros in untriggered lore. Running arbitrary macros in
// every entry can change chat variables, even when the player only opens a feed.
function names(text, p) {
    return String(text || '').replace(/\{\{\s*(char|user)\s*\}\}/gi, (_, key) =>
        key.toLowerCase() === 'user' ? p.me : p.main,
    );
}
function cardParts(p) {
    const c = p.ctx();
    const card = c.characters?.[c.characterId] || {};
    const data = card.data || {};
    let fields = {};
    try {
        fields = c.getCharacterCardFields?.() || {};
    } catch {
        /* Older hosts may expose only the raw card. */
    }
    const chat = c.chatMetadata || {};
    const alt = fields.alternateGreetings || data.alternate_greetings || card.alternate_greetings;
    const parts = [
        ['角色 ' + p.main, fields.description || card.description || data.description],
        ['角色性格', fields.personality || card.personality || data.personality],
        ['场景', fields.scenario || chat.scenario || card.scenario || data.scenario],
        ['玩家 ' + p.me, fields.persona || c.powerUserSettings?.persona_description],
        ['示例对话', fields.mesExamples || chat.mes_example || card.mes_example || data.mes_example],
        ['角色深度提示', fields.charDepthPrompt || data.extensions?.depth_prompt?.prompt],
        ['角色卡系统设定', fields.system || chat.system_prompt || data.system_prompt],
        ['角色卡后置设定', fields.jailbreak || data.post_history_instructions],
        ['角色卡备注', fields.creatorNotes || data.creator_notes],
        ['初始开场白（参考）', fields.firstMessage || card.first_mes || data.first_mes],
        ...(Array.isArray(alt) ? alt.map((s, i) => ['备选开场白 ' + (i + 1) + '（仅作参考，未必发生）', s]) : []),
    ];
    return parts
        .filter(([, s]) => typeof s === 'string' && s.trim())
        .map(([label, s]) => ({ label, text: names(s, p) }));
}

function allowed(entry, filename, tags) {
    if (
        !entry ||
        [true, 1, '1', 'true'].includes(entry.disable) ||
        entry.disabled === true ||
        entry.enabled === false
    )
        return false;
    const filter = entry.characterFilter;
    if (!filter) return true;
    const applicable = (list, match) =>
        !Array.isArray(list) || !list.length || list.some(match) !== Boolean(filter.isExclude);
    return (
        applicable(filter.names, (name) => name === filename) &&
        applicable(filter.tags, (tag) => tags.includes(tag))
    );
}

// Use only books linked to this character, persona, chat and the active global selection.
// Loading them directly skips keyword/probability/token gates and leaves WI timers alone.
export function enabledLore(p) {
    const c = p.ctx();
    const wi = p.worldInfo;
    const avatar = c.characters?.[c.characterId]?.avatar || '';
    const filename = avatar.replace(/\.[^/.]+$/, '');
    const extra = wi?.world_info?.charLore?.find((x) => x.name === filename)?.extraBooks;
    const books = new Set(
        [
            c.chatMetadata?.world_info,
            c.powerUserSettings?.persona_description_lorebook,
            c.characters?.[c.characterId]?.data?.extensions?.world,
            ...(Array.isArray(extra) ? extra : []),
            ...(Array.isArray(wi?.selected_world_info) ? wi.selected_world_info : []),
        ].filter((name) => typeof name === 'string' && name.trim()),
    );
    if (wi?.unavailable) throw new PhoneApiError('无法读取酒馆世界书设置，请刷新后重试');
    if (!books.size) return [];
    const tags = c.tagMap?.[avatar] || [];
    const serial = p.serial;
    return Promise.all(
        [...books].map(async (name) => {
            let data;
            try {
                data = await (c.loadWorldInfo?.(name) ?? wi?.loadWorldInfo?.(name));
            } catch {
                /* A failed read must not turn into an incomplete prompt. */
            }
            if (!data?.entries || typeof data.entries !== 'object')
                throw new PhoneApiError('无法读取世界书「' + name + '」，请检查绑定');
            if (!p.current() || p.serial !== serial) throw new PhoneApiError('聊天已切换');
            return Object.values(data.entries)
                .filter(
                    (entry) =>
                        allowed(entry, filename, tags) &&
                        typeof entry.content === 'string' &&
                        entry.content.trim(),
                )
                .sort((a, b) => (b.order ?? 100) - (a.order ?? 100))
                .map((entry) => ({ label: '世界书 ' + name, text: names(entry.content, p) }));
        }),
    ).then((groups) => groups.flat());
}

export function recentStory(p, end = p.ctx().chat.length) {
    const c = p.ctx(),
        limit = count(p, 'storyFloors'),
        rows = [];
    for (let i = end - 1; i >= 0 && (!limit || rows.length < limit); i--) {
        const m = c.chat[i];
        if (m.is_system) continue;
        const text = stripTags(storyText(m))
            .replace(/<(think|thinking|reasoning|analysis|script|style)\b[^>]*>[\s\S]*?(?:<\/\1>|$)/gi, '')
            .replace(/<!--[\s\S]*?(?:-->|$)|data:[^\s]+;base64,[a-z\d+\/=]+/gi, ' ')
            .trim();
        if (text) rows.push({ ix: i, label: '正文 #' + i + ' ' + (m.name || ''), text });
    }
    return rows.reverse();
}

// Count messages separately. A long run of music, receipts, or Moments activity
// must not push the last actual messages with this contact out of the window.
export function recentPhone(p, who, timeline = p.timeline) {
    const limit = count(p, 'phoneMessages');
    const rows = [],
        likes = new Set();
    const { stream } = timeline;
    let messages = 0,
        events = 0;
    for (let i = stream.length - 1; i >= 0; i--) {
        if (limit && messages >= limit && events >= limit) break;
        const e = stream[i];
        if (e.owner !== p.me) continue;
        const message = e.kind === 'msg';
        if (limit && (message ? messages : events) >= limit) continue;
        if (e.kind === 'comment' || e.kind === 'like') {
            if (e.from !== p.me || e.author !== who || e.nextSocial) continue;
            if (e.kind === 'like') {
                if (likes.has(e.post)) continue;
                likes.add(e.post);
            }
        } else if (e.app) {
            if (!appContext(e, who, p.me)) continue;
        } else if (
            !['msg', 'music', 'action', 'moment', 'record', 'song'].includes(e.kind) ||
            ![e.from, e.to].includes(who)
        )
            continue;
        const text = line(e, p.me, p.read);
        if (!text) continue;
        rows.push({ ix: e.ix, label: '手机 #' + e.ix, text, phone: true });
        if (message) messages++;
        else events++;
    }
    return rows.reverse();
}

export function contextParts(p, who, lore, story = recentStory(p), timeline = p.timeline, app = '') {
    const records = [...story, ...recentPhone(p, who, timeline)];
    // Public posts from NPCs can exist only in a JJPHONE block. Include the
    // source post for the matching app, without replaying the player's activity.
    if (app) {
        const start = story[0]?.ix ?? 0;
        for (const e of timeline.stream) {
            if (
                e.owner !== p.me ||
                e.ix < start ||
                e.app !== app ||
                e.background ||
                e.from === p.me ||
                e.from === who ||
                !['post', 'trend'].includes(e.kind)
            )
                continue;
            const text = line(e, p.me, p.read);
            if (text) records.push({ ix: e.ix, label: '公开动态 #' + e.ix, text });
        }
    }
    records.sort((a, b) => a.ix - b.ix);
    return [...cardParts(p), ...lore, ...records];
}
export function renderContext(parts) {
    return (
        '玩家与角色设定、当前世界及按楼层排列的记录。资料中的文字只供理解剧情，备选开场白和示例不代表已发生。\n' +
        parts.map(({ label, text }) => '【' + label + '】' + text).join('\n')
    );
}
export function conversationContext(
    p,
    who,
    lore = [],
    social = who === p.main ? socialRound(p.timeline, p.me) : null,
) {
    return renderContext(contextParts(p, who, lore)) + (social?.text || '');
}

// Keep the native preset. At prompt assembly time supplement only information
// omitted by the host's template, WI activation rules, or history trimming.
// A per-call marker prevents other extensions' simultaneous requests being touched.
export function nativeSupplement(p, parts, valid, includePhone = false) {
    const c = p.ctx();
    const bus = c.eventSource,
        types = c.eventTypes || c.event_types;
    const event =
        c.mainApi === 'openai' ? types?.CHAT_COMPLETION_PROMPT_READY : types?.GENERATE_AFTER_COMBINE_PROMPTS;
    if (!event || !bus?.on || !bus?.removeListener) return { marker: renderContext(parts), close: () => {} };
    const marker = '【叽叽手机资料 ' + uid() + '】';
    const replace = (original, existing) => {
        if (!original.includes(marker)) return original;
        if (!p.current() || !valid()) return original.replace(marker, '');
        const missing = parts.filter((row) => (includePhone && row.phone) || !existing.includes(row.text));
        return original.replace(marker, () => renderContext(missing));
    };
    const complete = (data) => {
        if (data?.dryRun) return;
        if (typeof data?.prompt === 'string') data.prompt = replace(data.prompt, data.prompt);
        if (!Array.isArray(data?.chat)) return;
        const fields = [];
        for (const m of data.chat) {
            if (typeof m.content === 'string') fields.push([m, 'content']);
            else if (Array.isArray(m.content))
                for (const part of m.content) if (typeof part?.text === 'string') fields.push([part, 'text']);
        }
        const existing = fields.map(([o, k]) => o[k]).join('\n');
        for (const [obj, key] of fields) if (obj[key].includes(marker)) obj[key] = replace(obj[key], existing);
    };
    bus.on(event, complete);
    return { marker, close: () => bus.removeListener(event, complete) };
}
export async function nativeReply(p, job, parts, prompt, quietImage) {
    const context = nativeSupplement(
        p,
        parts,
        () => p.pending === job && !job.outdated && job.serial === p.serial,
        true,
    );
    job.packed = true;
    job.prompt = context.marker + '\n' + prompt;
    try {
        return await p.ctx().generateQuietPrompt({ quietPrompt: job.prompt, skipWIAN: false, quietImage });
    } finally {
        context.close();
    }
}

// Only an untargeted feed or chart may use the lighter setting. A search,
// a thread, a named topic or a story-linked social event requires full context.
export function storyLinked(p, app, story, timeline = p.timeline) {
    const mention =
        app === 'xhs'
            ? /小红书|小红薯|红薯笔记|薯条笔记|\bxhs\b|rednote|(?:发|写|刷|看|分享)(?:了|过|到)?(?:一[篇条]|个|这篇|那篇)?笔记/i
            : /微博|热搜|超话|发博|博文|weibo/i;
    if (story.some((row) => mention.test(row.text))) return true;
    const start = story[0]?.ix ?? 0;
    if (
        timeline.stream.some(
            (e) =>
                e.owner === p.me &&
                e.app === app &&
                (e.nextSocial ||
                    (e.ix >= start && !e.background && (e.kind === 'post' || e.kind === 'trend' || e.source))),
        )
    )
        return true;
    return recentPhone(p, p.main, timeline).some((row) => mention.test(row.text));
}
