import { rule, joinRules } from './prompt-book.js';
import { contextParts, scanLore, recentStory, storyLinked, renderContext } from './context.js';
import { chartTitles, chartPrompt, topicKey } from './social.js';
import { feedRule } from './feed-count.js';
import { groupDraft, groupThread, groupPrompt, inboxRecord, publicTopics } from './inbox.js';
import { FeedBatch, readBatch, response, participant } from './feed.js';
import { actor, clean, uid, storyText, stripTags } from './engine.js';
import { apps, isApp, market, localItems, parseApp, orderFinished, orderGroup } from './world.js';
import { fileUrl } from './attachments.js';
import { independent, resolveApi, requestReply, PhoneApiError } from './api.js';
import { wallet } from './ledger.js';

const compact = (s, n) =>
    clean(
        stripTags(s)
            .replace(/<(think|thinking|reasoning|analysis|script|style)\b[^>]*>[\s\S]*?(?:<\/\1>|$)/gi, '')
            .replace(/<!--[\s\S]*?-->|<[^>]+>|data:[^\s]+;base64,\S+/gi, ' ')
            .replace(/\s+/g, ' '),
        n,
    );
// Random feeds can use excerpts. Prefer details that distinguish this world
// over a fixed cut from the beginning of a character biography.
function surroundings(text, size) {
    const lines = compact(String(text || '').replace(/\n+/g, '。'), Infinity)
        .split(/(?<=[。！？；.!?])/u)
        .filter(Boolean);
    const local =
        /世界|时代|城市|年历|年代|地理|街|市|镇|区|路|校|港|站|院|大学|行业|公司|集团|联盟|公会|风俗|习俗|法律|货币|职业|交通|气候|星球|族群|门派|居民|背景|物价|物产|地铁|渡船|阶层|禁令|历法|节日|穿着|种族|大陆|王国|魔法|星际|local|setting|region|city|town|society/i;
    const ordered = [...new Set([...lines.filter((line) => local.test(line)), ...lines])];
    return ordered.join(' ').slice(0, size);
}
function recommendation(p, lore = [], feed = false) {
    const c = p.ctx();
    const active = c.characters?.[c.characterId] || {};
    let fields;
    try {
        fields = c.getCharacterCardFields?.({ chid: c.characterId });
    } catch {}
    const recent = c.chat
        .filter((m) => !m.is_system)
        .slice(-4)
        .map((m) => compact(storyText(m), 580))
        .filter(Boolean);
    const mentions = p.timeline.stream
        .filter((e) => e.kind === 'post' && e.owner === p.me && !e.background && e.from !== p.me)
        .slice(-5)
        .map((e) => [e.from, compact(e.title || e.text, 55)]);
    const scene = fields?.scenario || c.chatMetadata?.scenario || active.scenario || active.data?.scenario;
    const role = fields?.description || active.description || active.data?.description;
    const personality = fields?.personality || active.personality || active.data?.personality;
    return [
        '玩家 ' + p.me + '，角色 ' + p.main,
        '场景 ' + surroundings(scene, 700),
        '人物与环境 ' + surroundings(role, 960),
        feed && personality && '角色性格 ' + compact(personality, 480),
        lore.length ? '世界书中的环境资料 ' + surroundings(lore.map((x) => x.text).join('。'), 1550) : '',
        '本世界的联系人' + JSON.stringify(p.contacts().slice(0, 10)),
        '本世界公开动态 ' + JSON.stringify(mentions),
        '最近剧情\n' + recent.join('\n').slice(-1650),
    ]
        .filter(Boolean)
        .join('\n');
}

function promptFor(p, app, query, seen, post, comments) {
    if (post)
        return joinRules(
            '【' +
                apps[app] +
                '原帖与已有评论】' +
                JSON.stringify({
                    author: post.from,
                    title: post.title,
                    post: post.text,
                    comments: comments.map(({ from, replyTo, text, liked }) => ({
                        from,
                        replyTo,
                        text,
                        liked,
                    })),
                }),
            rule(p, app + 'Comments', { count: '1 至 3' }),
            rule(p, app + 'Reply', { count: '1 至 3' }),
        );
    const vars = { count: 4, time: [p.date(), p.time()].filter(Boolean).join(' ') };
    return joinRules(
        rule(p, query ? app + 'Search' : app, vars),
        query && '搜索词 ' + JSON.stringify(query),
        '已有条目 ' + JSON.stringify(seen),
        rule(p, 'photoDetail', vars),
        rule(p, 'gallery', vars),
        rule(p, app + 'Format', vars),
    );
}
export class World {
    constructor(p) {
        this.p = p;
    }
    get writable() {
        const p = this.p;
        return p.current() && p.enabled && !p.guest && !p.pending;
    }
    events(app) {
        return this.p.timeline.stream.filter((e) => e.owner === this.p.owner && e.app === app);
    }
    catalog(app) {
        const items = this.events(app)
            .filter((e) => e.kind === 'post' || e.kind === 'product')
            .reverse();
        return this.p.guest ? items : [...items, ...localItems(app, this.p.owner)];
    }
    find(app, id) {
        if (!id || !isApp(app)) return;
        const x = this.p.timeline.appItems.get(id);
        if (x?.app === app && x.owner === this.p.owner) return x;
        return this.p.guest ? undefined : localItems(app, this.p.owner).find((e) => e.id === id);
    }
    event(app, kind, data) {
        const p = this.p;
        return { id: uid(), app, kind, owner: p.me, from: p.me, time: p.time(), ...data };
    }
    publish(app, title, text, media = '', repostId = '') {
        if (!this.writable || !isApp(app) || market(app) || (!clean(text) && !fileUrl(media))) return false;
        const original = repostId && app === 'weibo' && this.find(app, repostId);
        if (repostId && original?.kind !== 'post') return false;
        this.p.record([
            this.event(app, 'post', {
                nextSocial: true,
                ...(original ? { repost: original.id } : {}),
                title: clean(title, 60),
                text: clean(text, 1000),
                media: fileUrl(media),
            }),
        ]);
        return true;
    }
    state(post) {
        // A new projection replaces the timeline. Index its actions once per owner,
        // even when sorting a long feed or rendering each post in multiple tabs.
        const { timeline, owner } = this.p;
        if (this.index?.timeline !== timeline || this.index.owner !== owner) {
            const posts = new Map(),
                following = new Set();
            for (const e of timeline.stream) {
                if (e.kind !== 'activity' || e.owner !== owner) continue;
                const key = e.app + '|' + e.author;
                if (e.op === 'follow') {
                    if (e.on) following.add(key);
                    else following.delete(key);
                    continue;
                }
                if (!posts.has(e.post)) posts.set(e.post, { comments: [], liked: false, saved: false });
                const state = posts.get(e.post);
                if (e.op === 'comment') state.comments.push({ ...e });
                if (e.op === 'heart') {
                    const row = state.comments.find((x) => x.id === e.target);
                    if (row) row.liked = e.on;
                }
                if (e.op === 'like') state.liked = e.on;
                if (e.op === 'save') state.saved = e.on;
            }
            this.index = { timeline, owner, posts, following };
        }
        return {
            ...(this.index.posts.get(post.id) || { comments: [], liked: false, saved: false }),
            followed: this.index.following.has(post.app + '|' + post.from),
        };
    }
    interaction(post, op, text = '', from = this.p.me) {
        return this.event(post.app, 'activity', {
            op,
            post: post.id,
            author: post.from,
            subject: (post.title || post.text).slice(0, 90),
            text,
            from,
        });
    }
    act(app, id, op, value = '', replyId = '', media = '') {
        const post = this.find(app, id);
        if (!this.writable || post?.kind !== 'post' || !['like', 'save', 'follow', 'comment'].includes(op))
            return false;
        const text = clean(value, 400);
        if (op === 'comment' && !text) return false;
        const action = this.interaction(post, op, text);
        if (op === 'comment' && app === 'xhs' && media) {
            const src = fileUrl(media) || fileUrl(media, true);
            if (!src) return false;
            action.media = src;
        }
        action.nextSocial = true;
        if (op === 'comment' && replyId) {
            const target = this.state(post).comments.find((c) => c.id === replyId);
            const prefix = target && '回复 @' + target.from;
            if (prefix && (text === prefix || text.startsWith(prefix + ' '))) {
                action.text = text.slice(prefix.length).trim();
                if (!action.text) return false;
                action.parent = target.id;
                action.replyTo = target.from;
            }
        }
        if (op !== 'comment')
            action.on = !this.state(post)[{ like: 'liked', save: 'saved', follow: 'followed' }[op]];
        this.p.record([action], post.at);
        return true;
    }
    likeComment(post, id) {
        if (!this.writable || post?.kind !== 'post') return;
        const comment = this.state(post).comments.find((x) => x.id === id);
        if (!comment) return;
        this.p.record(
            [
                {
                    ...this.interaction(post, 'heart'),
                    target: id,
                    on: !comment.liked,
                    background: true,
                    nextSocial: true,
                },
            ],
            comment.at,
        );
    }
    cart(app) {
        const counts = new Map();
        for (const e of this.events(app)) if (e.kind === 'cart') counts.set(e.product, e.qty);
        const items = [];
        let total = 0,
            count = 0;
        for (const [id, qty] of counts) {
            const product = this.find(app, id);
            if (!qty || !product?.cents || product.kind !== 'product') continue;
            items.push({ product, qty });
            count += qty;
            total += qty * product.cents;
        }
        return {
            items,
            count,
            total,
            signature: JSON.stringify(items.map(({ product: x, qty }) => [x.id, x.cents, qty])),
        };
    }
    adjust(app, id, by) {
        const product = this.find(app, id);
        if (!this.writable || product?.kind !== 'product' || !product.cents || ![1, -1].includes(by)) return false;
        const qty = (this.cart(app).items.find((x) => x.product.id === id)?.qty || 0) + by;
        if (qty < 0 || qty > 99) return false;
        this.p.record([this.event(app, 'cart', { product: id, qty })], product.at);
        return true;
    }
    // Reordering edits the cart only. Validate every line before adding any.
    repeatOrder(app, id) {
        if (!market(app) || !this.writable) return false;
        this.p.refresh();
        const order = this.orders(app).find((x) => x.id === id);
        if (!order?.lines?.length || !orderFinished(order)) return false;
        const counts = new Map(this.cart(app).items.map(({ product, qty }) => [product.id, qty]));
        const changes = [];
        for (const line of order.lines) {
            const product = this.find(app, line.id);
            const qty = (counts.get(line.id) || 0) + line.qty;
            if (
                product?.kind !== 'product' ||
                !product.cents ||
                product.cents !== line.cents ||
                !Number.isInteger(line.qty) ||
                line.qty < 1 ||
                qty > 99
            )
                return false;
            counts.set(line.id, qty);
            changes.push(this.event(app, 'cart', { product: line.id, qty }));
        }
        this.p.record(changes, order.at);
        return true;
    }
    checkout(app, signature, recipient, place, memo, payment = 'story') {
        if (!market(app) || !this.writable || !['story', 'wallet'].includes(payment)) return false;
        this.p.refresh();
        if (!this.writable) return false;
        const cart = this.cart(app);
        if (!cart.count || cart.signature !== signature || !Number.isSafeInteger(cart.total) || cart.total <= 0)
            return false;
        const name = actor(recipient).trim();
        if (recipient && !name) return false;
        if (payment === 'wallet' && wallet(this.p).balance < cart.total) return false;
        const lines = cart.items.map(({ product: x, qty }) => ({
            title: x.title,
            store: x.store,
            qty,
            cents: x.cents,
            id: x.id,
            at: x.at,
        }));
        const order = this.event(app, 'order', {
            title: lines.map((x) => x.title + ' ×' + x.qty).join('、'),
            lines,
            store: [...new Set(lines.map((x) => x.store))].join('、'),
            cents: cart.total,
            payment,
            status: '已下单',
            recipient: name || this.p.me,
            place: clean(place, 80),
            memo: clean(memo, 100),
        });
        order.text = [order.recipient, order.place, order.memo].filter(Boolean).join(' · ');
        this.p.record([order, ...lines.map((x) => this.event(app, 'cart', { product: x.id, qty: 0 }))]);
        return order.id;
    }
    orders(app) {
        const result = new Map();
        for (const e of this.events(app)) {
            if (e.kind !== 'order') continue;
            const key = e.orderKey || e.id;
            const old = result.get(key);
            if (old && orderFinished(old)) continue;
            result.delete(key);
            result.set(
                key,
                old
                    ? {
                          ...old,
                          ...e,
                          title: old.title,
                          store: old.store,
                          from: old.from,
                          cents: old.cents || e.cents,
                          text: e.text || old.text,
                      }
                    : e,
            );
        }
        return [...result.values()].reverse();
    }
    orderActions(order) {
        if (!order || order.privateOrder || orderFinished(order)) return [];
        const group = orderGroup(order);
        if (group === 'moving') return ['确认收货'];
        if (group === 'pay' || ['已下单', '待接单', '待发货', '等待卖家发货'].includes(order.status))
            return ['取消订单'];
        return [];
    }
    update(app, id, action) {
        const order = this.orders(app).find((e) => e.id === id);
        if (!this.writable || !this.orderActions(order).includes(action)) return false;
        const { title, store, cents, text } = order;
        const status = action === '取消订单' ? '已取消' : '已收货';
        this.p.record(
            [
                this.event(app, 'order', {
                    orderKey: order.orderKey || order.id,
                    origin: order.id,
                    title,
                    store,
                    cents,
                    text,
                    status,
                }),
            ],
            order.at,
        );
        return true;
    }
    chart() {
        const p = this.p;
        const events = this.events('weibo');
        const lastRefresh = events.findLastIndex((e) => e.kind === 'ranking');
        const board = events[lastRefresh] || { ...chartTitles('', this.catalog('weibo'), p.chatKey), time: p.time() };
        const trends = events.slice(lastRefresh + 1).filter((e) => e.kind === 'trend');
        const latest = trends.at(-1);
        if (!latest) return board;
        // Keep the visible order within one floor. A newer story list supersedes
        // the last one. The rest of the chart comes from local or cached titles.
        const storyTitles = trends.filter((e) => e.ix === latest.ix).flatMap((e) => e.titles || [e.title]);
        const titles = new Map();
        for (const title of [...storyTitles, ...board.titles]) {
            const key = topicKey(title);
            if (key && !titles.has(key)) titles.set(key, title);
        }
        return {
            ...board,
            id: latest.id,
            time: latest.time || board.time,
            fromStory: true,
            titles: [...titles.values()].slice(0, 50),
        };
    }
    discussion(topic) {
        const key = topicKey(topic);
        return this.catalog('weibo')
            .filter((e) => e.topic === topic || (!e.topic && topicKey([e.title, e.text].join(' ')).includes(key)))
            .sort((a, b) => (b.likes || 0) - (a.likes || 0));
    }
    // Only a confirmed message to a joined group can request a group reply.
    // Read-only scenes are supplied by the story, never generated here.
    cancelInbox() {
        this.inboxJob?.controller.abort();
        this.inboxJob = null;
    }
    async fillInbox(channel, group = '') {
        const p = this.p,
            c = p.ctx();
        if (channel !== '微信群' || !group || p.guest || !p.enabled || !p.current()) return;
        const draft = groupDraft(p, group);
        if (!draft?.queue.length || draft.text.trim()) return;
        if (this.inboxJob) return p.notify('tip', '请稍候，正在生成群聊回复');
        const busy = () =>
            p.pending ||
            p.writing ||
            p.generating ||
            (c.streamingProcessor && !c.streamingProcessor.isFinished);
        if (busy()) return p.notify('tip', '等本轮回复结束再生成吧');
        const separate = independent(p);
        if (!separate && (c.onlineStatus === 'no_connection' || !c.generateRaw))
            return p.notify('tip', '请先在手机设置中连接可用的 API');
        p.refresh();
        if (groupDraft(p, group) !== draft) return;
        const queue = draft.queue.slice();
        const history = groupThread(p, group);
        const { serial, timeline } = p;
        const job = { channel, group, controller: new AbortController() };
        this.inboxJob = job;
        p.notify('inbox');
        const valid = () => {
            if (this.inboxJob !== job || serial !== p.serial || !p.current() || p.guest || !p.enabled || busy())
                return false;
            p.refresh();
            return (
                timeline.floors.length === p.timeline.floors.length &&
                timeline.floors.every((at, i) => at === p.timeline.floors[i]) &&
                groupDraft(p, group) === draft && JSON.stringify(draft.queue) === JSON.stringify(queue)
            );
        };
        try {
            const lore =
                c.getWorldInfoPrompt || p.worldInfo?.getWorldInfoPrompt
                    ? await scanLore(
                          p,
                          p.main,
                          group + '\n' + queue.join('\n'),
                          recentStory(p),
                          'environment',
                      )
                    : [];
            if (!valid()) {
                if (this.inboxJob === job && p.current()) p.notify('tip', '剧情已变化，群消息未发送');
                return;
            }
            const system = '扮演群聊里除' + p.me + '之外的群友。';
            const context = joinRules(
                recommendation(p, lore, true),
                '剧情时间 ' + [p.date(), p.time()].filter(Boolean).join(' '),
                publicTopics(p),
            );
            const prompt = groupPrompt(group, history, queue, p.me);
            const tokens = Number(p.prefs.api?.socialTokens) || undefined;
            const raw = separate
                ? await requestReply(
                      c,
                      { ...resolveApi(c, p.prefs.api), tokens },
                      context,
                      prompt,
                      null,
                      job.controller,
                      false,
                      system,
                  )
                : await c.generateRaw({
                      systemPrompt: system + '\n' + context,
                      prompt,
                      ...(tokens ? { responseLength: tokens } : {}),
                      trimNames: false,
                  });
            if (!valid()) {
                if (this.inboxJob === job && p.current()) p.notify('tip', '剧情已变化，群消息未发送');
                return;
            }
            const entries = [],
                seen = new Set();
            for (const data of readBatch(raw, 6)) {
                const from = participant(data?.from === '角色' ? p.main : data?.from, p);
                if (!from || from === p.me || from === '你') continue;
                if (
                    history.at(-1).members.length &&
                    !history.at(-1).members.includes(from) &&
                    !history.some((e) => e.access === draft.access && e.from === from)
                )
                    continue;
                const record = { title: group, text: data.text };
                const item = inboxRecord(record, channel, p.me, from, p.time());
                if (!item?.title || !item.text) continue;
                const key = JSON.stringify([item.title, from, item.text]);
                if (seen.has(key)) continue;
                seen.add(key);
                entries.push({ ...item, id: uid() });
            }
            if (!entries.length) return p.notify('tip', '没有收到有效回复，待发消息已保留');
            const mine = queue.map((text) => ({
                ...inboxRecord({ title: group, text }, channel, p.me, p.me, p.time()),
                id: uid(),
            }));
            if (mine.some((e) => !e.text)) return p.notify('tip', '群消息只支持纯文字');
            draft.queue = [];
            p.record([...mine, ...entries], history.find((e) => e.id === draft.access)?.at);
            const last = entries.at(-1);
            if (p.prefs.auto && !p.read.has(last.id) && !p.profile(last.from).muted)
                p.notify('incoming', last);
            return entries;
        } catch (err) {
            if (this.inboxJob === job && p.current())
                p.notify('tip', err instanceof PhoneApiError ? err.message : '暂时没能生成，请稍后重试');
        } finally {
            if (this.inboxJob === job) {
                this.inboxJob = null;
                p.notify('inbox');
            }
        }
    }
    async generate(app, query = '', postId = '', { ranking = false, topic = '' } = {}) {
        const p = this.p,
            c = p.ctx();
        if (
            !isApp(app) ||
            !this.writable ||
            p.generating ||
            (c.streamingProcessor && !c.streamingProcessor.isFinished)
        )
            return p.notify('tip', '请稍后再试');
        const separate = independent(p);
        if (!separate && (c.onlineStatus === 'no_connection' || !c.generateRaw))
            return p.notify('tip', '请先在手机设置中连接可用的 API');
        p.refresh();
        const post = postId ? this.find(app, postId) : null;
        if (postId && post?.kind !== 'post') return;
        const job = {
            app,
            postId,
            ranking,
            topic,
            separate,
            otherRequest: true,
            controller: new AbortController(),
            last: p.timeline.last,
            serial: p.serial,
        };
        p.pending = job;
        p.notify('busy');
        try {
            const api = separate ? resolveApi(c, p.prefs.api) : null;
            const story = recentStory(p);
            const full = !market(app) && !!(post || topic || query.trim() || storyLinked(p, app, story));
            const batch =
                !ranking && !post && !market(app) ? new FeedBatch(this, app, clean(query, 80), topic) : null;
            const fullContext = (entries) =>
                renderContext(contextParts(p, p.main, entries, story, p.timeline, app), p) +
                '\n本世界可选联系人 ' +
                JSON.stringify(p.contacts()) +
                '\n' +
                rule(p, 'appContext');
            let context = null;
            const current = () => {
                if (p.pending !== job || !p.current() || p.serial !== job.serial) return false;
                p.refresh();
                if (
                    job.outdated ||
                    job.last !== p.timeline.last ||
                    p.guest ||
                    !p.enabled ||
                    (postId && !this.find(app, postId))
                ) {
                    p.notify('tip', '剧情已变化，已忽略旧结果');
                    return false;
                }
                return true;
            };
            const seen = this.catalog(app)
                .slice(0, 8)
                .map((e) => (e.title || e.text).slice(0, 38));
            const comments = post ? this.state(post).comments : [];
            const system = rule(p, 'appSystem') + '\n';
            const appTokens = Number(p.prefs.api?.socialTokens) || undefined;
            const ask = async (task, tokens) => {
                if (!full) {
                    let lore = [];
                    if (
                        (!market(app) || query.trim()) &&
                        (c.getWorldInfoPrompt || p.worldInfo?.getWorldInfoPrompt)
                    ) {
                        lore = await scanLore(p, p.main, query, story, 'environment');
                        if (!current()) return;
                    }
                    context = joinRules(rule(p, 'context'), recommendation(p, lore, !!batch));
                } else {
                    const scanText = [
                        query,
                        topic,
                        post?.from,
                        post?.title,
                        post?.text,
                        ...comments.map((r) => r.from + ' ' + r.text),
                    ]
                        .filter(Boolean)
                        .join('\n');
                    const lore = scanLore(p, p.main, scanText, story, app);
                    const entries = Array.isArray(lore) ? lore : await lore;
                    if (!current()) return;
                    context = fullContext(entries);
                }
                const prompt =
                    batch && !full && app === 'weibo'
                        ? joinRules(feedRule(p, 'weiboRandom', { count: batch.requested }), task)
                        : task;
                if (!market(app) && !post) context = joinRules(context, publicTopics(p));
                const raw = separate
                    ? await requestReply(
                          c,
                          { ...api, tokens },
                          context,
                          prompt,
                          null,
                          job.controller,
                          false,
                          system,
                      )
                    : await c.generateRaw({
                          systemPrompt: system + context,
                          prompt,
                          ...(tokens ? { responseLength: tokens } : {}),
                          trimNames: false,
                      });
                if (!current()) return;
                return String(raw || '');
            };
            if (batch) {
                const raw = await ask(batch.prompt(), appTokens);
                if (raw === undefined) return;
                batch.add(this, raw);
                return batch.commit();
            }
            const raw = await ask(
                ranking
                    ? chartPrompt(this.chart().titles, p)
                    : promptFor(p, app, clean(query, 80), seen, post, comments),
                market(app) ? api?.tokens : appTokens,
            );
            if (raw === undefined) return;
            if (ranking) {
                const rank = chartTitles(raw, this.catalog('weibo'), p.chatKey + job.last);
                if (!rank.generated) return p.notify('tip', '热搜生成失败，保留已有榜单');
                const item = this.event('weibo', 'ranking', { ...rank, background: true });
                p.record([item]);
                return [item.id];
            }
            const keys = new Set(this.catalog(app).map((e) => e.from + '|' + e.title));
            const out = [];
            for (const d of readBatch(raw)) {
                if (!d || typeof d !== 'object') continue;
                if (post) {
                    const r = response(post, d, [...comments, ...out], p);
                    if (r) {
                        const replyItem = { ...this.interaction(post, 'comment', r.text, r.from), ...r };
                        // Include the character's own reply with the user's pending comment,
                        // never a batch of bystander replies or an entry from passive browsing.
                        if (r.from === p.main && comments.some((e) => e.from === p.me && e.nextSocial)) {
                            replyItem.nextSocial = true;
                            replyItem.characterReply = true;
                        }
                        out.push(replyItem);
                    }
                    continue;
                }
                const from = actor(d.from || d.author || d.store);
                if (!from || [p.me, '我', '用户', '{{user}}', '玩家'].includes(from)) continue;
                const item = parseApp(d, p.me, from, p.time(), app);
                if (!item) continue;
                const key = item.from + '|' + item.title;
                if (keys.has(key)) continue;
                keys.add(key);
                out.push({ ...item, id: uid(), background: true });
            }
            if (!out.length) return p.notify('tip', '暂时没有新内容，原记录已保留');
            p.record(out, post?.at);
            return out.map((x) => x.id);
        } catch (err) {
            if (p.pending === job)
                p.notify('tip', err instanceof PhoneApiError ? err.message : '请求未完成，原记录已保留');
        } finally {
            if (p.pending === job) {
                p.pending = null;
                p.notify('idle');
            }
        }
    }
}
