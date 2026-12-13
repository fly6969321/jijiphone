import {
    actor,
    clean,
    uid,
    fresh,
    project,
    line,
    rules,
    replyPrompt,
    parseReply,
    stripTags,
    stamp,
} from './engine.js';

const KEY = 'jijiIPhone';
const blank = '请先进入一段角色聊天';
const isRoom = (e, who, owner) => e.kind === 'msg' && e.owner === owner && (e.from === who || e.to === who);
const newEvent = (kind, fields) => ({ id: uid(), kind, ...fields });

export class Phone {
    constructor(context, notify = () => {}) {
        this.ctx = context;
        this.notify = notify;
        this.serial = 0;
        this.generating = false;
        this.pending = null;
        this.writing = false;
        this.attach();
    }
    id(c = this.ctx()) {
        return JSON.stringify([
            c.groupId ?? null,
            c.characters?.[c.characterId]?.avatar || c.characterId,
            c.chatId ?? c.getCurrentChatId?.(),
        ]);
    }
    attach() {
        const c = this.ctx();
        this.serial++;
        this.pending = null;
        this.generating = false;
        this.chatKey = this.id(c);
        this.me = actor(c.name1) || '我';
        this.main = actor(c.name2) || '';
        this.ready = Boolean(c.chatMetadata && (c.chatId || c.getCurrentChatId?.()) && Array.isArray(c.chat));
        const db = c.chatMetadata?.[KEY];
        this.db =
            this.ready && db?.v === 1 && ['turns', 'contacts', 'drafts', 'read'].every((k) => Array.isArray(db[k]))
                ? db
                : fresh();
        this.prefs = c.extensionSettings[KEY] ??= { scene: true, auto: true, showText: false, wall: 0 };
        this.sessionOwner = this.me;
        this.refresh();
        this.clearPrompt();
        this.notify('reset');
    }
    current() {
        return this.chatKey === this.id();
    }
    get enabled() {
        return this.ready && this.db.on !== false;
    }
    get owner() {
        return this.sessionOwner;
    }
    get guest() {
        return this.owner !== this.me;
    }
    get canScene() {
        return this.prefs.scene && this.ctx().groupId == null && typeof this.ctx().saveReply === 'function';
    }
    refresh() {
        this.timeline = project(this.ctx().chat || [], this.db, this.me, this.main);
        if (this.guest && this.timeline.device !== this.owner) this.sessionOwner = this.me;
        this.read = new Set(this.db.read);
    }
    save() {
        if (!this.ready || !this.current()) return;
        const c = this.ctx();
        c.chatMetadata[KEY] = this.db;
        if (c.saveMetadataDebounced) c.saveMetadataDebounced();
        else Promise.resolve(c.saveMetadata?.()).catch(() => this.notify('tip', '存档失败，请检查连接'));
    }
    time() {
        return this.timeline.sceneTime || stamp();
    }
    setup(opts) {
        Object.assign(this.prefs, opts);
        this.ctx().saveSettingsDebounced?.();
    }
    enable(on) {
        if (!this.ready) return this.notify('tip', blank);
        if (this.pending) return this.notify('tip', '请等待本次回复完成');
        this.db.on = on;
        this.save();
        this.clearPrompt();
        this.notify('redraw');
    }
    switchDevice() {
        this.sessionOwner = this.guest ? this.me : this.timeline.device;
        this.notify('device');
    }
    unbox() {
        const o = this.owner;
        return this.timeline.stream.filter(
            (e) =>
                e.owner === o && (e.kind === 'msg' || e.kind === 'moment') && e.from !== o && !this.read.has(e.id),
        );
    }
    seen(events) {
        const ids = events.filter((e) => !this.read.has(e.id) && e.from !== this.owner).map((e) => e.id);
        if (!ids.length) return;
        ids.forEach((id) => this.read.add(id));
        this.db.read = [...this.read];
        this.save();
    }
    history(who) {
        return this.timeline.stream.filter((e) => isRoom(e, who, this.owner));
    }
    contacts() {
        const set = new Set();
        if (!this.guest && this.main && this.ctx().groupId == null) set.add(this.main);
        for (const entry of this.db.contacts) if (entry.owner === this.owner) set.add(entry.name);
        for (const e of this.timeline.stream) {
            if (e.owner !== this.owner) continue;
            if (e.kind === 'msg') set.add(e.to === this.owner ? e.from : e.to);
            if (e.kind === 'moment') set.add(e.from);
        }
        set.delete(this.owner);
        set.delete('');
        return [...set];
    }
    addContact(raw) {
        const name = actor(raw);
        if (!name || name === this.owner || this.guest || !this.enabled) return false;
        if (!this.contacts().includes(name)) {
            this.db.contacts.push({ owner: this.owner, name });
            this.save();
        }
        return true;
    }
    draft(who) {
        let d = this.db.drafts.find((x) => x.who === who && x.owner === this.owner);
        if (!d) {
            d = { who, owner: this.owner, text: '', queue: [] };
            this.db.drafts.push(d);
        }
        return d;
    }
    stage(who, value) {
        if (!this.enabled || this.guest || !clean(value) || !who) return;
        const d = this.draft(who);
        if (d.queue.length >= 20) return this.notify('tip', '这组已有 20 条，先确认发送吧');
        if (Number.isInteger(d.editAt)) d.queue.splice(d.editAt, 0, clean(value));
        else d.queue.push(clean(value));
        delete d.editAt;
        d.text = '';
        this.save();
        this.notify('stage', who);
    }
    unstage(who, index) {
        if (this.pending?.who === who) return;
        const d = this.draft(who);
        if (d.text.trim()) return this.notify('tip', '请先暂存输入框里的内容');
        d.editAt = index;
        d.text = d.queue.splice(index, 1)[0] || '';
        this.save();
        this.notify('stage', who);
    }
    record(items, base = '') {
        this.db.turns.push({ at: this.timeline.last, owner: this.owner, base, items });
        this.refresh();
        this.save();
    }
    social(kind, raw, post) {
        if (this.guest || !this.enabled || this.pending) return false;
        const text = clean(raw);
        if (kind !== 'like' && !text) return false;
        const info = { from: this.me, owner: this.me, text, time: this.time() };
        if (post) {
            info.post = post.id;
            info.author = post.from;
            if (kind === 'like') info.on = !this.liked(post);
        }
        this.record([newEvent(kind, info)], post?.at);
        return true;
    }
    liked(post) {
        return this.timeline.stream.findLast((e) => e.kind === 'like' && e.post === post.id)?.on;
    }
    clearPrompt() {
        this.ctx().setExtensionPrompt?.(KEY, '', 1, 0);
    }
    // Called by SillyTavern on a temporary prompt array. Do not touch chat[].mes.
    intercept(chat, size, type) {
        this.clearPrompt();
        if (!this.current() || !this.enabled) return;
        const phoneTurn = type === 'quiet' && this.pending && !this.pending.otherRequest;
        const story = !['quiet', 'impersonate'].includes(type);
        const c = this.ctx();
        this.refresh();
        if (story) {
            const mode =
                type === 'swipe' ? project(c.chat.slice(0, -1), this.db, this.me, this.main) : this.timeline;
            c.setExtensionPrompt?.(KEY, rules(this.me, this.main, mode.device), 1, 0, false, 0);
        }
        const originals = c.chat
            .map((m, i) => ({ m, i }))
            .filter((x) => !x.m.is_system || x.m.extra?.tool_invocations?.length);
        const read = this.read,
            tl = this.timeline;
        // When past floors have fallen outside the chat window, carry over a small,
        // dated excerpt of this contact's last exchange, without adding it twice.
        const carry = new Set();
        if (phoneTurn && this.pending.excerpt) for (const e of this.pending.excerpt) carry.add(e.id);
        let remaining = Math.min(4800, Math.max(550, Math.floor((Number(size) || 8192) * 0.3)));
        for (let k = chat.length - 1; k >= 0; k--) {
            const msg = chat[k],
                orig = originals[msg.index ?? k];
            const raw = String(msg.mes ?? '');
            const base = stripTags(raw);
            let note = '';
            if (
                orig &&
                remaining > 0 &&
                (story || phoneTurn) &&
                orig.m.send_date === msg.send_date &&
                orig.m.name === msg.name
            ) {
                const records = tl.byKey.get(tl.floors[orig.i]) || [];
                const entries = [];
                for (const e of [...records].reverse()) {
                    if (carry.has(e.id)) continue;
                    if (phoneTurn && e.kind === 'msg' && !isRoom(e, this.pending.who, this.me)) continue;
                    if (phoneTurn && e.owner !== this.me) continue;
                    const item = line(e, this.me, read);
                    if (!item) continue;
                    if (item.length > remaining && entries.length) break;
                    entries.unshift(item.slice(0, remaining));
                    remaining -= item.length + 1;
                    if (remaining <= 0) break;
                }
                if (entries.length)
                    note =
                        '\n【本段剧情发生时及之后的手机记录，按先后排列】\n' +
                        entries.join('\n') +
                        '\n【记录结束】';
            }
            if (note || base !== raw.trim()) chat[k] = { ...msg, mes: base + note };
        }
    }
    sync(index, live = false) {
        if (!this.current()) return;
        const old = this.timeline;
        if (!this.writing && this.pending) this.pending.outdated = true;
        this.refresh();
        if (!this.enabled) return;
        this.notify('sync');
        if (!live || !this.prefs.auto || !Number.isInteger(index)) return;
        const at = this.timeline.floors[index];
        const events = (this.timeline.byKey.get(at) || []).filter(
            (e) => e.source && !this.read.has(e.id) && !old.stream.some((x) => x.id === e.id),
        );
        for (const e of events) {
            if (e.kind === 'invalid') this.notify('tip', '手机标记不完整，可编辑原楼层修正');
            else if (e.kind === 'borrow' || (e.owner === this.owner && ['msg', 'moment'].includes(e.kind)))
                this.notify('incoming', e);
        }
    }
    async send(who) {
        if (!this.enabled || !this.current())
            return this.notify('tip', this.ready ? '请先开启本聊天的手机' : blank);
        if (this.guest || this.pending || !who) return;
        const c = this.ctx(),
            d = this.draft(who);
        if (!d.queue.length || d.text.trim()) return;
        if (c.onlineStatus === 'no_connection') return this.notify('tip', '酒馆还没连接模型，待发消息已保留');
        if (this.generating || (c.streamingProcessor && !c.streamingProcessor.isFinished))
            return this.notify('tip', '正文正在生成，草稿已保留');
        if (!c.generateQuietPrompt) return this.notify('tip', '请升级酒馆以支持后台生成');
        this.refresh();
        const job = { who, serial: this.serial, batch: [...d.queue], last: this.timeline.last };
        this.pending = job;
        this.notify('busy', who);
        const allowScene = this.canScene;
        let committed = false;
        try {
            const recent = this.history(who).slice(-6);
            job.excerpt = recent.filter((e) => e.ix < c.chat.length - 8);
            let prompt = replyPrompt(this.me, who, job.batch, allowScene);
            if (job.excerpt.length) {
                const memory = job.excerpt.map(
                    (e) => '#' + e.ix + ' ' + line(e, this.me, this.read).slice(0, 180),
                );
                prompt += '\n【较早的往来，发生在本轮之前，楼层编号以 # 标明】\n' + memory.join('\n');
            }
            job.prompt = prompt;
            const raw = await c.generateQuietPrompt({ quietPrompt: prompt, skipWIAN: false });
            if (!this.current() || this.pending !== job || job.serial !== this.serial) return;
            this.refresh();
            if (job.outdated || this.timeline.last !== job.last) throw Error('剧情已变化，草稿保留，请重新确认');
            const reply = parseReply(raw, allowScene);
            if (!reply) throw Error('回复格式不完整，未写入剧情。请再点确认发送');
            const msg = (from, to, text) => newEvent('msg', { from, to, text, owner: this.me, time: this.time() });
            const batch = [
                ...job.batch.map((t) => msg(this.me, who, t)),
                ...reply.messages.map((t) => msg(who, this.me, t)),
            ];
            const source = this.history(who).findLast((e) => e.source);
            d.queue.splice(0, job.batch.length);
            delete d.editAt;
            this.record(batch, source?.at);
            committed = true;
            if (reply.scene) {
                this.writing = true;
                try {
                    await c.saveReply({ type: 'normal', getMessage: reply.scene, fromStreaming: false });
                    if (!this.current() || this.serial !== job.serial) return;
                    this.refresh();
                    this.save();
                    this.notify('scene', reply.scene);
                } finally {
                    this.writing = false;
                }
            }
            this.notify('answered', { who, last: batch.at(-1), hasReply: Boolean(reply.messages.length) });
        } catch (error) {
            if (this.pending !== job) return;
            const reason = error?.message || '';
            this.notify(
                'tip',
                committed
                    ? '微信已记录，请检查正文是否成功写入'
                    : /^(剧情已变化|回复格式不完整)/.test(reason)
                      ? reason
                      : '请求失败，已保留气泡。请检查酒馆连接再试',
            );
        } finally {
            if (this.pending === job) {
                this.pending = null;
                this.generating = false;
                this.clearPrompt();
                this.notify('idle', who);
            }
        }
    }
}
