import { groupKnown, screenContext } from './inbox.js';
import { rule } from './prompt-book.js';
import { historyDefaults, PhoneApiError } from './api.js';
import { line, storyText, stripTags, uid } from './engine.js';
import { appContext, socialRound } from './world.js';

function count(p, key) {
    const n = p.prefs.api?.[key];
    return Number.isSafeInteger(n) && n >= 0 ? n : historyDefaults[key];
}

function names(text, p) {
    return String(text || '').replace(/\{\{\s*(char|user)\s*\}\}/gi, (_, key) =>
        key.toLowerCase() === 'user' ? p.me : p.main,
    );
}
function fieldData(p) {
    const c = p.ctx();
    const card = c.characters?.[c.characterId] || {};
    const data = card.data || {};
    let fields = {};
    try {
        fields = c.getCharacterCardFields?.({ chid: c.characterId }) || {};
    } catch {
        /* Older hosts may expose only the raw card. */
    }
    return { c, card, data, fields };
}
function cardParts(p) {
    const { c, card, data, fields } = fieldData(p);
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

// Independent requests and generateRaw bypass the host's normal prompt builder.
// Scan actual dialogue only, never the JSON schema or reply instructions.
export function scanLore(p, who, current, story = recentStory(p), app = '') {
    const c = p.ctx();
    const scan = c.getWorldInfoPrompt ?? p.worldInfo?.getWorldInfoPrompt;
    if (!scan) {
        if (p.worldInfo || c.loadWorldInfo) throw new PhoneApiError('酒馆世界书扫描不可用，请刷新后重试');
        return [];
    }
    const byFloor = new Map();
    for (const row of recordsFor(p, who, story, p.timeline, app)) {
        const name = p.worldInfo?.world_info_include_names !== false && row.name ? row.name + ': ' : '';
        const text = name + row.text;
        const prev = byFloor.get(row.ix);
        byFloor.set(row.ix, prev ? prev + '\n' + text : text);
    }
    const chat = [...byFloor.values()].reverse();
    if (current) chat[0] = [chat[0], current].filter(Boolean).join('\n');
    const { card, data, fields } = fieldData(p);
    const globals = {
        personaDescription: fields.persona || c.powerUserSettings?.persona_description || '',
        characterDescription: fields.description || card.description || data.description || '',
        characterPersonality: fields.personality || card.personality || data.personality || '',
        characterDepthPrompt: fields.charDepthPrompt || data.extensions?.depth_prompt?.prompt || '',
        scenario: fields.scenario || c.chatMetadata?.scenario || card.scenario || data.scenario || '',
        creatorNotes: fields.creatorNotes || data.creator_notes || '',
        trigger: 'normal',
    };
    const budget = p.getPromptTokens?.() ?? c.maxContext;
    if (!Number.isFinite(budget) || budget <= 0) throw new PhoneApiError('请检查酒馆的上下文和回复长度设置');
    return readScan(p, c, scan, chat, budget, globals);
}

async function readScan(p, c, scan, chat, budget, globals) {
    const serial = p.serial;
    const noteKey = '2_floating_prompt';
    const prompts = c.extensionPrompts;
    const note = prompts?.[noteKey];
    let result;
    try {
        result = await scan(chat, budget, true, globals);
        if (!result) throw new Error();
    } catch {
        throw new PhoneApiError('酒馆世界书扫描失败，请检查世界书设置');
    } finally {
        // Some hosts append AN-position entries even in a dry run. Undo only
        // that exact modification and never overwrite an edit made in flight.
        if (note && result && p.serial === serial && p.current() && prompts[noteKey] !== note) {
            const expected = [...(result.anBefore || []), note.value, ...(result.anAfter || [])]
                .join('\n')
                .replace(/(^\n)|(\n$)/g, '');
            if (prompts[noteKey]?.value === expected) prompts[noteKey] = note;
        }
    }
    if (!p.current() || p.serial !== serial) throw new PhoneApiError('聊天已切换');
    // The combined string already contains before/after. Keep the other slots
    // (depth, sample dialogue and Author's Note) once each.
    const texts = [
        result.worldInfoString || [result.worldInfoBefore, result.worldInfoAfter].filter(Boolean).join('\n'),
        ...(result.worldInfoExamples || []).map((e) => e.content),
        ...(result.worldInfoDepth || []).flatMap((e) => e.entries),
        ...(result.anBefore || []),
        ...(result.anAfter || []),
        ...Object.values(result.outletEntries || {}).flat(),
    ];
    return texts.filter((s) => typeof s === 'string' && s.trim()).map((text) => ({ label: '世界书', text }));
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
        if (text) rows.push({ ix: i, name: m.name, label: '正文 #' + i + ' ' + (m.name || ''), text });
    }
    return rows.reverse();
}

// Count messages separately. A long run of music, receipts, or Moments activity
// must not push the last actual messages with this contact out of the window.
export function recentPhone(p, who, timeline = p.timeline, publicFeed = false) {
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
        } else if (e.channel === '微信群') {
            if (publicFeed || !groupKnown(e, who)) continue;
        } else if (e.app) {
            if (!appContext(e, who, p.me)) continue;
        } else if (
            !['msg', 'music', 'action', 'moment', 'record', 'song', 'friendRequest', 'friendAccept'].includes(e.kind) ||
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

function recordsFor(p, who, story, timeline, app) {
    // Lightweight local recommendations must not trigger lore from private chats.
    if (app === 'environment') return story;
    const records = [...story, ...recentPhone(p, who, timeline, !!app)];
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
    return records.sort((a, b) => a.ix - b.ix);
}
export function characterContext(p, timeline, owner = p.me) {
    const limit = count(p, 'storyFloors');
    const chat = p.ctx().chat;
    let start = timeline.floors?.length || 0;
    for (let n = 0; start > 0 && (!limit || n < limit);) {
        if (!chat[--start]?.is_system) n++;
    }
    return screenContext(p, timeline, owner, start);
}

export function contextParts(p, who, lore, story = recentStory(p), timeline = p.timeline, app = '') {
    // A spectator reading a vignette is not a chat event or a lore trigger.
    const parts = [...cardParts(p), ...lore];
    const screen = !app && who === p.main && characterContext(p, timeline);
    if (screen) parts.push({ label: '小剧场', text: screen, screen: true });
    return [...parts, ...recordsFor(p, who, story, timeline, app)];
}
export function renderContext(parts, p, who = p?.main) {
    return (
        rule(p, 'context', { char: who }) +
        '\n' +
        parts.map(({ label, text }) => '【' + label + '】' + text).join('\n')
    );
}
export function conversationContext(
    p,
    who,
    lore = [],
    social = who === p.main ? socialRound(p.timeline, p.me) : null,
) {
    return renderContext(contextParts(p, who, lore), p, who) + (social?.text || '');
}

// Keep the native preset. At prompt assembly time supplement only information
// omitted by the host's template, WI activation rules, or history trimming.
// A per-call marker prevents other extensions' simultaneous requests being touched.
export function nativeSupplement(p, parts, valid, task = '') {
    const c = p.ctx();
    const bus = c.eventSource,
        types = c.eventTypes || c.event_types;
    const event =
        c.mainApi === 'openai' ? types?.CHAT_COMPLETION_PROMPT_READY : types?.GENERATE_AFTER_COMBINE_PROMPTS;
    if (!event || !bus?.on || !bus?.removeListener)
        return { marker: renderContext(parts, p, p.pending?.who) + task, close: () => {} };
    const marker = '【咕叽Phone资料 ' + uid() + '】';
    const replace = (original, existing) => {
        if (!original.includes(marker)) return original;
        if (!p.current() || !valid()) return original.replace(marker, '');
        const missing = parts.filter((row) => !existing.includes(row.text));
        return original.replace(marker, () => renderContext(missing, p, p.pending?.who) + task);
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
    return { marker, hooked: true, close: () => bus.removeListener(event, complete) };
}
export async function nativeReply(p, job, parts, prompt, quietImage, current) {
    const context = nativeSupplement(
        p,
        parts,
        () => p.pending === job && !job.outdated && job.serial === p.serial,
        '\n' + prompt,
    );
    // The host scans the quiet prompt too. Defer the instructions until the
    // prompt-ready event so examples such as 红包 never activate a keyword.
    job.packed = true;
    job.prompt = context.marker;
    if (context.hooked) {
        job.scan = current;
        job.byFloor = new Map();
        for (const row of parts)
            if (row.phone) {
                const list = job.byFloor.get(row.ix) || [];
                list.push(row.text);
                job.byFloor.set(row.ix, list);
            }
    }
    try {
        return await p.ctx().generateQuietPrompt({ quietPrompt: job.prompt, skipWIAN: false, quietImage });
    } finally {
        context.close();
        if (job.scan && p.pending === job && !job.otherRequest && p.current()) p.clearPrompt();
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
