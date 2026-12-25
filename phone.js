import { nextVoiceState } from './calls.js';
import { relationChange, relationLabel } from './relations.js';
import { groupKnown } from './inbox.js';
import { pendingPayments } from './story-payments.js';
import { replyTurn, retryContext, replaceReply } from './reroll.js';
import { appShare } from './shares.js';
import { bindStickers, migrateStickers } from './sticker-library.js';
import { rule, migrateWeChatRules, migrateStoryRules, migrateStickerRules } from './prompt-book.js';
import { storyTopics } from './prompt-topics.js';
import { onlinePrompt, storyPrompt } from './online-rules.js';
import { publishingRequest, referencesPhoto, acknowledged, askedThread, momentRef, momentNotice } from './moments.js';
import { renderedClock, variableClock, mergeClocks, storyDate } from './scene-clock.js';
import { isNotice, canUpdateOrder, appContext, parseApp, socialRound } from './world.js';
import { momentResponses } from './social-reply.js';
import { World } from './world-service.js';
import { Studio } from './studio.js';
import { independent, resolveApi, requestReply, PhoneApiError, historyDefaults } from './api.js';
import {
    scanLore,
    characterContext,
    contextParts,
    renderContext,
    measureInput,
    phoneProse,
    nativeReply,
    nativeSupplement,
    recentStory,
} from './context.js';
import { summary, cash, applyAction, asMessage, quoteSnapshot } from './messages.js';
import { visionInput } from './attachments.js';
import {
    actor,
    clean,
    uid,
    fresh,
    restarted,
    floorsChanged,
    project,
    migrateAnchors,
    line,
    parseReply,
    stripTags,
    stamp,
} from './engine.js';

const KEY = 'jijiIPhone';
const blank = '请先进入一段角色聊天';
const isRoom = (e, who, owner) => e.kind === 'msg' && e.owner === owner && (e.from === who || e.to === who);
const newEvent = (kind, fields) => ({ id: uid(), kind, ...fields });

function postedWith(timeline, photoId) {
    return [...timeline.moments.values()].filter((post) => post.photoId === photoId).map((post) => post.id);
}

export class Phone {
    constructor(context, notify = () => {}) {
        this.ctx = context;
        this.notify = notify;
        this.serial = 0;
        this.generating = false;
        this.pending = null;
        this.studio = new Studio(this);
        this.world = new World(this);
        this.attach();
    }
    id(c = this.ctx()) {
        return JSON.stringify([
            c.groupId ?? null,
            c.characterId ?? null,
            c.characters?.[c.characterId]?.avatar ?? null,
            c.chatId ?? c.getCurrentChatId?.(),
        ]);
    }
    attach() {
        const c = this.ctx();
        this.pending?.controller?.abort();
        this.world.cancelInbox();
        this.studio.reset();
        this.writing = false;
        this.storyBatch = null;
        this.storyRound = null;
        this.serial++;
        this.lastInput = null;
        this.pending = null;
        this.generating = false;
        this.chatKey = this.id(c);
        this.me = actor(c.name1) || '我';
        // Resolve the card only through the host's selection. The displayed name is
        // never a key into the character library or another chat's metadata.
        const currentCard = c.groupId == null ? c.characters?.[c.characterId] : null;
        this.main = actor(currentCard?.name) || actor(c.name2) || '';
        this.storySender = c.groupId == null ? this.main : '';
        this.ready = Boolean(c.chatMetadata && (c.chatId || c.getCurrentChatId?.()) && Array.isArray(c.chat));
        const db = c.chatMetadata?.[KEY];
        this.db =
            this.ready && db?.v === 1 && ['turns', 'contacts', 'drafts', 'read'].every((k) => Array.isArray(db[k]))
                ? db
                : fresh();
        this.prefs = c.extensionSettings[KEY] ??= {
            scene: true, auto: true, showText: false, wall: 0, embeddedPhone: true,
        };
        if (!Array.isArray(this.prefs.stickers)) this.prefs.stickers = [];
        if (this.db === db) {
            migrateWeChatRules(this);
            migrateStickers(this);
        }
        for (const k of ['stars', 'profiles', 'drawn', 'deletedMessages'])
            if (!Array.isArray(this.db[k])) this.db[k] = [];
        migrateStoryRules(this);
        migrateStickerRules(this);
        this.sessionOwner = this.me;
        this.refresh();
        // Older saves didn't record which posts predated a deletion. Resolve
        // their existing links once, before any new floor can reuse that image.
        const legacy = this.db.deletedMessages.filter((e) =>
            e.owner === this.me && e.from !== this.me && !Array.isArray(e.momentIds));
        if (legacy.length) {
            const before = project(c.chat || [], { ...this.db, deletedMessages: [] }, this.me, this.storySender);
            for (const e of legacy) e.momentIds = postedWith(before, e.id);
            this.refresh();
            this.save();
        }
        // A timeline refresh (for example MESSAGE_UPDATED) may run before
        // MESSAGE_RECEIVED. Track live delivery separately from rendering.
        this.receivedFloors = new Set(this.timeline.floors);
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
        return this.me;
    }
    get guest() {
        // Refuse stale actions if the persona changed underneath an open sheet.
        return this.sessionOwner !== this.me;
    }
    get canScene() {
        return this.prefs.scene && this.ctx().groupId == null && typeof this.ctx().saveReply === 'function';
    }
    refresh() {
        this.timeline = project(this.ctx().chat || [], this.db, this.me, this.storySender);
        if (migrateAnchors(this.db, this.timeline.aliases)) {
            this.timeline = project(this.ctx().chat || [], this.db, this.me, this.storySender);
            this.save();
        }
        // A draft waiting for a story send must not be delivered automatically
        // when the two people reconnect. Keep its text for manual review.
        if (this.timeline.relations.size) {
            if (this.storyBatch && this.relation(this.storyBatch.who)) this.storyBatch = null;
            let changed = false;
            for (const draft of this.db.drafts)
                if (draft.owner === this.me && draft.withStory && this.relation(draft.who)) {
                    draft.withStory = false;
                    changed = true;
                }
            if (changed) this.save();
        }
        bindStickers(this);
        this.read = new Set(this.db.read);
        this.updateClock();
    }
    save(immediate = false) {
        if (!this.ready || !this.current()) return;
        const c = this.ctx();
        c.chatMetadata[KEY] = this.db;
        if (c.saveMetadataDebounced && !(immediate && c.saveMetadata)) c.saveMetadataDebounced();
        else Promise.resolve(c.saveMetadata?.()).catch(() => this.notify('tip', '存档失败，请检查连接'));
    }
    restart(serial) {
        const c = this.ctx();
        if (
            serial !== this.serial ||
            !this.enabled ||
            !this.current() ||
            this.guest ||
            this.pending ||
            this.writing ||
            this.generating ||
            !c.chatMetadata ||
            !Array.isArray(c.chat) ||
            (c.chatMetadata[KEY] && c.chatMetadata[KEY] !== this.db)
        )
            return false;
        c.chatMetadata[KEY] = restarted(c.chat, this.db, this.storySender, this.me);
        this.world.index = null;
        this.attach();
        this.save(true);
        return true;
    }
    updateClock() {
        const { lastActor, lastHeader } = this.timeline;
        const variables = variableClock(this.ctx().chat?.[lastActor]);
        const clock = mergeClocks(variables, lastHeader, renderedClock(lastActor));
        this.clockState = { ...clock, date: storyDate(clock) };
    }
    time() {
        return this.clockState?.time || this.timeline.sceneTime || stamp();
    }
    date() {
        return this.clockState?.date || this.timeline.sceneDate;
    }
    setup(opts) {
        Object.assign(this.prefs, opts);
        this.ctx().saveSettingsDebounced?.();
    }
    enable(on) {
        if (!this.ready) return this.notify('tip', blank);
        if (this.pending) return this.notify('tip', '请等待本次回复完成');
        if (!on) {
            this.world.cancelInbox();
            this.studio.reset();
            this.storyBatch = null;
            this.storyRound = null;
        }
        this.db.on = on;
        this.save();
        this.clearPrompt();
        this.notify('redraw');
    }
    relation(who) {
        return this.timeline.relations.get(who);
    }
    canMessage(who) {
        return !!who && who !== this.me && !this.relation(who) && !this.needsVerification(who);
    }
    visibleNotice(e) {
        if (e.kind === 'friendRequest')
            return !e.accepted && this.timeline.friends.get(e.from)?.id === e.id;
        if (e.kind === 'msg') {
            const s = this.relation(e.from);
            return !s?.blocked && !s?.deleted;
        }
        return !momentNotice(e) || (!this.relation(e.from) && !this.relation(e.author));
    }
    unbox() {
        const o = this.owner;
        return this.timeline.stream.filter(
            (e) =>
                e.owner === o &&
                (e.kind === 'msg' || (e.kind === 'friendRequest' && !e.accepted) ||
                    e.kind === 'record' || momentNotice(e) || isNotice(e)) &&
                (!(e.kind === 'record' || isNotice(e)) || this.timeline.currentIds.has(e.reaction ? e.post : e.id)) &&
                !e.silent && this.visibleNotice(e) &&
                e.from !== o &&
                !this.read.has(e.id),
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
        return (this.timeline.dialogues.get(who) || []).filter((e) => isRoom(e, who, this.owner));
    }
    needsVerification(who) {
        const request = !this.guest && this.timeline.friends.get(who);
        return Boolean(request && !request.accepted);
    }
    acceptFriend(id) {
        if (!this.enabled || !this.current() || this.guest || this.pending || this.generating || this.writing)
            return false;
        this.refresh();
        const request = [...this.timeline.friends.values()].find((e) => e.id === id);
        if (!request || request.accepted || request.owner !== this.me) return false;
        this.record([newEvent('friendAccept', {
            owner: this.me, from: this.me, to: request.from, target: request.id, time: this.time(),
        })], request.at);
        this.notify('wechat');
        return request.from;
    }
    // Contact choices for transfers, shares and listening only include
    // reachable friends. Keep a read-only thread when the peer cut contact.
    contacts(includeRestricted = false) {
        const set = new Set();
        if (!this.guest && this.main && this.ctx().groupId == null) set.add(this.main);
        for (const entry of this.db.contacts) if (entry.owner === this.owner) set.add(entry.name);
        for (const [peer, entries] of this.timeline.dialogues)
            if (entries.some((e) => e.kind === 'msg' && e.owner === this.owner)) set.add(peer);
        for (const e of this.timeline.stream) {
            if (e.owner !== this.owner) continue;
            if (e.kind === 'moment') set.add(e.from);
            // A verified friend may not have sent their first message yet.
            if (e.kind === 'relationship' && e.op === 'restore' && e.from === this.owner) set.add(e.to);
        }
        if (!this.guest) {
            for (const request of this.timeline.friends.values()) {
                if (request.accepted) set.add(request.from);
                else set.delete(request.from);
            }
        }
        for (const [name, s] of this.timeline.relations) {
            if (includeRestricted && !s.deleted && !s.blocked && !this.needsVerification(name)) set.add(name);
            else set.delete(name);
        }
        set.delete(this.owner);
        set.delete('');
        return [...set];
    }
    answerCall(id, op) {
        const c = this.ctx();
        if (!id || !this.enabled || this.guest || !this.current() || this.pending || this.generating ||
            this.writing || (actor(c.name1) || '我') !== this.me ||
            (c.chatMetadata?.[KEY] && c.chatMetadata[KEY] !== this.db)) return false;
        this.refresh();
        const call = this.timeline.activeCall;
        if (call?.id !== id || !this.canMessage(call.from) || !nextVoiceState(call.callState, op)) return false;
        this.seen([call]);
        this.record([newEvent('voiceDecision', {
            target: id, op, from: this.me, to: call.from, owner: this.me, time: this.time(), silent: true,
        })], call.at);
        this.notify('wechat', call.from);
        return true;
    }
    manageFriend(who, op, note = '', expectedFloor) {
        const c = this.ctx();
        if (!who || who === this.me || !this.enabled || this.guest || !this.current() ||
            this.pending || this.generating || this.writing || (actor(c.name1) || '我') !== this.me ||
            (c.chatMetadata?.[KEY] && c.chatMetadata[KEY] !== this.db)) return false;
        this.refresh();
        if (expectedFloor && expectedFloor !== this.timeline.last) return false;
        const state = this.relation(who);
        if (this.needsVerification(who) || !['block', 'delete', 'unblock', 'restore', 'request'].includes(op) ||
            !relationChange(state, op, true)) return false;
        if (['delete', 'block'].includes(op)) {
            if (!this.contacts(true).includes(who)) return false;
            this.seen(this.history(who));
            if (op === 'delete')
                this.db.drafts = this.db.drafts.filter((d) => d.owner !== this.me || d.who !== who);
        }
        this.record([newEvent('relationship', {
            op, from: this.me, to: who, owner: this.me, time: this.time(), silent: true,
            ...(op === 'request' && { text: clean(note, 160) }),
        })]);
        this.notify('wechat', who);
        return true;
    }
    addContact(raw) {
        const name = actor(raw);
        if (!name || name === this.owner || this.guest || !this.enabled || !this.current() || this.needsVerification(name)) return false;
        const state = this.relation(name);
        if (state) {
            if (state.deleted && !state.blocked && !state.deletedMe && !state.blockedMe)
                return this.manageFriend(name, 'restore') && name;
            return false;
        }
        if (!this.contacts().includes(name)) {
            this.db.contacts.push({ owner: this.owner, name });
            this.save();
        }
        return name;
    }
    draft(who) {
        let d = this.db.drafts.find((x) => x.who === who && x.owner === this.owner);
        if (!d) {
            d = { who, owner: this.owner, text: '', queue: [] };
            this.db.drafts.push(d);
        }
        return d;
    }
    profile(who, create = false) {
        let config = this.db.profiles.find((x) => x.name === who && x.owner === this.owner);
        if (!config && create && !this.guest) {
            config = { name: who, owner: this.owner };
            this.db.profiles.push(config);
        }
        return config || {};
    }
    stage(who, value) {
        if (!this.canMessage(who)) return false;
        if (!this.enabled || this.guest || this.pending || !this.current() || !who || !clean(summary(value)))
            return false;
        const d = this.draft(who),
            rich = typeof value !== 'string';
        if (d.queue.length >= 20) return this.notify('tip', '这组已有 20 条，先确认发送吧');
        let item = rich ? value : clean(value);
        if (d.quote) {
            const ref = this.history(who).find((e) => e.id === d.quote);
            if (!ref || ref.recalled) {
                delete d.quote;
                this.notify('redraw');
                return this.notify('tip', '原消息已变化，请重新引用');
            }
            item = { ...(rich ? item : { text: item }), quote: d.quote, ...quoteSnapshot(ref, this.me) };
            delete d.quote;
        }
        if (!rich && Number.isInteger(d.editAt)) d.queue.splice(d.editAt, 0, item);
        else d.queue.push(item);
        // false marks a batch explicitly confirmed for WeChat alone, even
        // if it failed and the player is still adding messages before retry.
        for (const other of this.db.drafts)
            if (other.owner === this.me && other !== d && other.withStory) delete other.withStory;
        if (this.ctx().groupId == null && d.withStory !== false) d.withStory = true;
        if (!rich) {
            delete d.editAt;
            d.text = '';
        }
        this.save();
        this.notify(rich ? 'attachment' : 'stage', who);
        return true;
    }
    // Capture the visible queue at the start of a normal user turn. Quiet
    // jobs, swipes, previews and continuations never send a waiting draft.
    prepareStoryBatch(type, opts, input) {
        this.storyBatch = null;
        const c = this.ctx();
        if (![undefined, 'normal'].includes(type) || opts?.automatic_trigger || opts?.quiet_prompt ||
            this.pending || this.writing || !this.current() || !this.enabled || this.guest || c.groupId != null ||
            c.onlineStatus === 'no_connection' || (input != null && (!input.trim() || input.trimStart().startsWith('/'))))
            return;
        const d = this.db.drafts.find((entry) => entry.owner === this.me && entry.withStory && entry.queue.length);
        if (!d) return;
        if (d.queue.some((item) => item.vision))
            return this.notify('tip', '看图消息仍在待发区，请在微信里确认发送');
        this.refresh();
        if (!this.canMessage(d.who)) return;
        this.storyBatch = { serial: this.serial, index: c.chat.length, last: this.timeline.last,
            who: d.who, time: this.time(), batch: [...d.queue] };
    }
    // Commit only once the host appends a real user floor. Host macros and
    // regexes may change its text. Never write to the host input or transcript.
    commitTogether(index) {
        const job = this.storyBatch;
        if (!job || job.index !== index || !this.current() || !this.enabled || this.pending ||
            job.serial !== this.serial || this.guest) return;
        const c = this.ctx(), m = c.chat[index];
        if (!m?.is_user || m.is_system || actor(m.name) !== this.me || !m.mes?.trim() ||
            c.chat.length !== index + 1) return;
        this.storyBatch = null;
        this.refresh();
        if ((this.timeline.floors[index - 1] || 'start') !== job.last || !this.canMessage(job.who)) return;
        const d = this.draft(job.who);
        if (!d.withStory || job.batch.some((item, i) => item !== d.queue[i])) return;
        if (job.batch.some((item) => item.quote && !this.timeline.messages.has(item.quote)))
            return this.notify('tip', '引用已变化，微信仍在待发区');
        const items = job.batch.map((item) => newEvent('msg', {
            ...(typeof item === 'string' ? { text: item } : item),
            owner: this.me, from: this.me, to: job.who, time: job.time, together: true,
        }));
        d.queue.splice(0, items.length);
        if (!d.queue.length) delete d.withStory;
        if (Number.isInteger(d.editAt)) d.editAt = Math.max(0, d.editAt - items.length);
        this.record(items, '', this.timeline.friends.get(job.who)?.accepted);
    }
    unstage(who, index) {
        if (this.pending || this.guest) return;
        const d = this.draft(who),
            item = d.queue[index];
        if (!item) return;
        if (!item.format && (d.text.trim() || d.quote)) return this.notify('tip', '请先暂存输入框里的内容');
        d.queue.splice(index, 1);
        if (!d.queue.length) delete d.withStory;
        if (item.format) {
            if (index < d.editAt) d.editAt--;
        } else {
            d.editAt = index;
            d.text = summary(item);
            d.quote = item.quote;
        }
        this.save();
        this.notify(item.format ? 'attachment' : 'stage', who);
    }
    change(who, id, op, icon = '') {
        if (!this.enabled || this.guest || (this.pending && op !== 'listen') || !this.current()) return false;
        if (op !== 'listen' && !this.canMessage(who)) return false;
        const target = this.history(who).find((x) => x.id === id);
        if (!target || target.recalled || (op === 'recall' && target.from !== this.me)) return false;
        const e = newEvent('action', {
            op,
            icon,
            target: id,
            from: this.me,
            to: who,
            owner: this.me,
            time: this.time(),
        });
        if (!applyAction(e, { ...target })) return false;
        this.record([e], target.at);
        if (op === 'recall') {
            this.db.stars = this.db.stars.filter((x) => x !== id);
            const draft = this.draft(who);
            if (draft.quote === id) delete draft.quote;
            this.save();
        }
        this.notify('wechat');
        return true;
    }
    deleteIncoming(who, id) {
        return this.deleteMessage(who, id, true);
    }
    deleteMessage(who, id, incomingOnly = false) {
        if (!this.enabled || !this.current() || this.guest || this.pending) return false;
        this.refresh();
        const msg = this.timeline.messages.get(id);
        if (!msg || msg.owner !== this.me || !who || who === this.me) return false;
        const incoming = msg.to === this.me && msg.from === who;
        const outgoing = msg.from === this.me && msg.to === who;
        if (!incoming && (incomingOnly || !outgoing)) return false;
        const momentIds = msg.format === 'photo' ? postedWith(this.timeline, id) : [];
        this.db.deletedMessages.push({ owner: this.me, from: msg.from, to: msg.to, id, momentIds });
        this.db.stars = this.db.stars.filter((x) => x !== id);
        this.db.read = this.db.read.filter((x) => x !== id);
        const d = this.draft(who);
        if (d.quote === id) delete d.quote;
        for (const item of d.queue)
            if (item.quote === id) {
                delete item.quote;
                delete item.quotePreview;
            }
        this.refresh();
        this.save();
        this.notify('wechat');
        return true;
    }
    toggleStar(who, id) {
        if (this.guest || !this.history(who).some((x) => x.id === id && !x.recalled)) return;
        const arr = this.db.stars;
        if (arr.includes(id)) arr.splice(arr.indexOf(id), 1);
        else arr.push(id);
        this.save();
        this.notify('wechat');
    }
    record(items, base = '', verifiedBy = '', socialIds) {
        this.db.turns.push({
            at: this.timeline.last, owner: this.owner, base, items,
            ...(verifiedBy ? { verifiedBy } : {}),
            ...(socialIds?.size ? { socialIds: [...socialIds] } : {}),
        });
        this.refresh();
        this.save();
    }
    social(kind, raw, post, replyId = '') {
        if (this.guest || !this.enabled || this.pending || !this.current()) return false;
        if (kind === 'like' || kind === 'comment') {
            this.refresh();
            post = this.timeline.moments.get(post?.id);
            if (!post || post.owner !== this.me || this.relation(post.from)) return false;
        }
        const text = clean(raw);
        if (kind !== 'like' && !text) return false;
        const info = { from: this.me, owner: this.me, text, time: this.time() };
        if (kind === 'moment') info.nextSocial = true;
        if (post) {
            info.post = post.id;
            info.author = post.from;
            if (kind === 'like') info.on = !this.liked(post);
            info.nextSocial = true;
            if (kind === 'comment' && replyId) {
                const parent = this.timeline.stream.find(
                    (e) => e.kind === 'comment' && e.post === post.id && e.id === replyId,
                );
                if (!parent || parent.from === this.me || this.relation(parent.from)) return false;
                info.parent = parent.id;
                info.replyTo = parent.from;
            }
        }
        this.record([newEvent(kind, info)], post?.at);
        this.notify('wechat');
        return true;
    }
    liked(post) {
        return this.timeline.stream.findLast((e) => e.kind === 'like' && e.from === this.me && e.post === post.id)
            ?.on;
    }
    completeSocial(round) {
        if (!round) return;
        // Only acknowledge events included when the successful request began.
        // Clicks during generation are for the next reply.
        for (const turn of this.db.turns)
            for (const item of turn.items) {
                if (item.nextSocial && round.ids.has(item.id)) delete item.nextSocial;
            }
        for (const item of this.timeline.stream)
            if (item.nextSocial && round.ids.has(item.id)) delete item.nextSocial;
    }
    clearPrompt() {
        this.storySupplement?.close();
        this.storySupplement = null;
        this.storyTicket = null;
        this.ctx().setExtensionPrompt?.(KEY, '', 1, 0);
    }
    // Called by SillyTavern on a temporary prompt array. Do not touch chat[].mes.
    intercept(chat, size, type) {
        this.clearPrompt();
        if (!this.current() || !this.enabled) return;
        const phoneTurn =
            type === 'quiet' &&
            this.pending?.who &&
            !this.pending.packed &&
            !this.pending.separate &&
            !this.pending.otherRequest;
        const story = !['quiet', 'impersonate'].includes(type);
        const c = this.ctx();
        if (this.storyBatch && [undefined, 'normal'].includes(type)) this.commitTogether(c.chat.length - 1);
        this.refresh();
        const native = type === 'quiet' && this.pending?.storyRows && !this.pending.otherRequest
            && this.pending.serial === this.serial && !this.pending.outdated && chat !== c.chat ? this.pending : null;
        // NONE + scan=true exposes only this confirmed batch to the host WI scanner.
        if (native?.scan) c.setExtensionPrompt?.(KEY, native.scan, -1, 0, true, 0);
        const mode =
            type === 'swipe'
                ? project(c.chat.slice(0, -1), this.db, this.me, this.storySender)
                : this.timeline;
        const screen = chat.length && (story || (phoneTurn && this.pending.who === this.main))
            ? characterContext(this, mode, this.me)
            : '';
        const background = screen ? '\n【小剧场】' + screen + '\n【小剧场结束】' : '';
        if (story) {
            this.storyRound = chat.length ? socialRound(mode, this.me) : null;
            // The player's own post may have been typed directly into the last
            // user floor. Give the model its stable ID so replies land on the right post.
            if (chat.length && c.chat[mode.floors.length - 1]?.is_user) {
                for (const event of mode.byKey.get(mode.last) || []) {
                    if (event.kind !== 'moment' || event.from !== this.me || !event.prose) continue;
                    this.storyRound ??= { text: '', ids: new Set(), refs: new Map() };
                    const ref = momentRef(event);
                    this.storyRound.refs.set(ref, event.id);
                    this.storyRound.ownPost = true;
                    this.storyRound.text += '\n本楼玩家已发的朋友圈 ' + ref + ' ' + JSON.stringify(event.text);
                }
            }
            if (this.storyRound) {
                // Keep the pre-request floor even when MESSAGE_UPDATED refreshes
                // the timeline before the actual MESSAGE_RECEIVED notification.
                this.storyRound.baseline = {
                    index: this.timeline.floors.length - 1,
                    key: this.timeline.last,
                    swipe: c.chat.at(-1)?.swipe_id ?? 0,
                };
            }
            const live = type === 'swipe' ? '' : this.listening?.();
            const rows = recentStory(this, mode.floors.length);
            const topics = storyTopics(mode, this.me, rows, this.storyRound, live);
            const together = (mode.byKey.get(mode.last) || []).find((e) => e.together && e.from === this.me);
            const round = this.storyRound;
            const instructions = (existing) => storyPrompt(this, this.me, round, live, mode, topics, existing) + background +
                (together ? '\n本楼动作和发给' + JSON.stringify(together.to) + '的微信同时发生。微信已发出，不重复转述。照常推进正文，对方回微信时紧跟回复动作所在段落写 JJPHONE 隐藏注释，随后继续正文。' : '');
            if (c.setExtensionPrompt) {
                const ticket = (this.storyTicket = {});
                const serial = this.serial;
                const valid = () =>
                    this.storyTicket === ticket && this.serial === serial && this.current() && this.enabled;
                const parts = chat.length && (topics.has('social') || topics.has('hot'))
                    ? contextParts(this, this.main, [], rows, mode).filter((row) => !row.screen) : [];
                this.storySupplement = nativeSupplement(this, parts, valid, instructions);
                c.setExtensionPrompt(KEY, this.storySupplement.marker, 1, 0, false, 0);
            }
        }
        if (phoneTurn && background) c.setExtensionPrompt?.(KEY, background, 1, 0, false, 0);
        // Only rewrite the prompt copy. Stripping the original annotations would
        // also invalidate the source keys of the user's saved WeChat turns.
        if (chat === c.chat) return;
        const lastInput = chat.at(-1);
        const discussion = phoneTurn ? this.pending.momentDiscussion
            : story && lastInput?.is_user
                ? askedThread(mode, this.me, this.main, stripTags(lastInput.mes || ''))
                : undefined;
        const originals = c.chat
            .map((m, i) => ({ m, i }))
            .filter((x) => !x.m.is_system || x.m.extra?.tool_invocations?.length);
        // The host passes the *entire* temporary transcript to a quiet
        // generation before scanning WI. Limit only identified story rows
        // of this phone request. Preserve tools and other extensions' rows.
        if (native) {
            let write = 0;
            for (let i = 0; i < chat.length; i++) {
                const msg = chat[i];
                const index = msg.index ?? i;
                const row = originals[index];
                if (!row || row.m.is_system || msg.is_system || row.m.name !== msg.name ||
                    row.m.send_date !== msg.send_date || (msg.index == null && row.m.mes !== msg.mes)) {
                    chat[write++] = msg;
                    continue;
                }
                if (native.storyRows.has(row.i)) {
                    chat[write++] = { ...msg, index, mes: phoneProse(msg) };
                } else if (native.byFloor?.has(row.i)) {
                    // A private conversation may outlive its source paragraph.
                    // Do not carry that paragraph's media, files or reasoning.
                    const { name, is_user, send_date } = msg;
                    chat[write++] = { name, is_user, send_date, index, mes: '' };
                }
            }
            chat.length = write;
        }
        const read = this.read,
            tl = mode;
        // Quiet phone requests already carry their own contact-specific history.
        // For ordinary narration keep whole messages, never a character prefix.
        const limit = this.prefs.api?.phoneMessages ?? historyDefaults.phoneMessages;
        let messages = 0,
            events = 0,
            firstFloor = tl.floors.length;
        // Match the end of a trimmed prompt in one backward pass. If an explicit
        // index is present, prefer it over a guess based on repeated text.
        let cursor = originals.length - 1;
        const sameFloor = (row, msg) =>
            row && row.i < firstFloor && row.m.send_date === msg.send_date && row.m.name === msg.name;
        for (let k = chat.length - 1; k >= 0; k--) {
            const msg = chat[k];
            let orig = originals[msg.index ?? k];
            if (story) {
                if (msg.index == null || !sameFloor(orig, msg)) {
                    let at = cursor;
                    while (at >= 0 && !sameFloor(originals[at], msg)) at--;
                    orig = originals[at];
                    if (orig) cursor = at - 1;
                }
                if (orig) firstFloor = orig.i;
            }
            const raw = String(msg.mes ?? '');
            const base = stripTags(raw);
            let note = '';
            if (
                orig &&
                (!limit || messages < limit || events < limit) &&
                (story || phoneTurn) &&
                orig.m.send_date === msg.send_date &&
                orig.m.name === msg.name
            ) {
                const records = tl.byKey.get(tl.floors[orig.i]) || [];
                const entries = [];
                for (const e of [...records].reverse()) {
                    const message = e.kind === 'msg';
                    const currentBatch = story && e.together && e.at === tl.last;
                    if (!currentBatch && limit && (message ? messages : events) >= limit) continue;
                    if (
                        (story && this.storyRound?.ids.has(e.id)) ||
                        (phoneTurn && this.pending.social?.ids.has(e.id))
                    )
                        continue;
                    if (phoneTurn && e.kind === 'msg' && !isRoom(e, this.pending.who, this.me)) continue;
                    if (
                        phoneTurn &&
                        ['music', 'action', 'friendRequest', 'friendAccept', 'relationship', 'voiceDecision'].includes(e.kind) &&
                        ![e.from, e.to].includes(this.pending.who)
                    )
                        continue;
                    if (phoneTurn && e.owner !== this.me) continue;
                    if (phoneTurn && ['record', 'song'].includes(e.kind)) {
                        const who = this.pending.who;
                        if (e.channel === '微信群' ? !groupKnown(e, who) : e.from !== who) continue;
                    }
                    if (phoneTurn && e.kind === 'moment' && ![this.pending.who, this.me].includes(e.from))
                        continue;
                    if (phoneTurn && e.app && !appContext(e, this.pending.who, this.me)) continue;
                    const item = line(e, this.me, read, discussion);
                    if (!item) continue;
                    entries.unshift(item);
                    if (message) messages++;
                    else events++;
                }
                if (entries.length)
                    note =
                        '\n【本段剧情发生时及之后的手机记录，按先后排列】\n' +
                        entries.join('\n') +
                        '\n【记录结束】';
            }
            if (native?.byFloor && orig && orig.m.send_date === msg.send_date && orig.m.name === msg.name) {
                const rows = native.byFloor.get(orig.i);
                if (rows) note += '\n【手机记录】\n' + rows.join('\n');
            }
            if (k === chat.length - 1) {
                // Older hosts without extension prompts get the same isolated background once.
                if (!c.setExtensionPrompt) note += background;
                if (story && this.storyRound) note += this.storyRound.text;
            }
            if (note || base !== raw.trim()) chat[k] = { ...msg, mes: base + note };
        }
        // WeChat history has its own limit. Keep confirmed earlier conversations when
        // their original floor was pruned, without duplicating the in-line records.
        if (
            story &&
            chat.length &&
            firstFloor < tl.floors.length &&
            (!limit || messages < limit) &&
            (firstFloor > 0 || tl.byKey.has('start'))
        ) {
            const earlier = [];
            for (let i = tl.stream.length - 1; i >= 0 && (!limit || messages < limit); i--) {
                const e = tl.stream[i];
                if (e.kind !== 'msg' || e.owner !== this.me || (e.at !== 'start' && e.ix >= firstFloor))
                    continue;
                const text = line(e, this.me, read);
                if (!text) continue;
                earlier.push(text);
                messages++;
            }
            if (earlier.length)
                chat[0] = {
                    ...chat[0],
                    mes:
                        '【更早的微信记录】\n' +
                        earlier.reverse().join('\n') +
                        '\n【记录结束】\n' +
                        chat[0].mes,
                };
        }
    }
    syncLoaded() {
        const rows = this.ctx().chat;
        if (this.current() && Array.isArray(rows) &&
            floorsChanged(rows, this.timeline.floors, this.me, this.storySender)) this.sync();
    }
    sync(index, live = false) {
        if (!this.current()) return;
        const old = this.timeline;
        this.refresh();
        if (
            !this.writing &&
            this.pending &&
            (old.floors.length !== this.timeline.floors.length ||
                old.floors.some((at, i) => this.timeline.floors[i] !== at))
        )
            this.pending.outdated = true;
        if (!this.enabled) return;
        const received = live && Number.isInteger(index) && this.ctx().chat[index];
        const before = this.storyRound?.baseline;
        if (
            before &&
            !this.writing &&
            received &&
            (index > before.index || (index === before.index &&
                (this.timeline.floors[index] !== before.key || (received.swipe_id ?? 0) !== before.swipe))) &&
            !this.ctx().streamingProcessor?.abortController?.signal?.aborted &&
            !this.ctx().streamingProcessor?.isStopped &&
            !received.is_user &&
            !received.is_system &&
            received.mes?.trim() && received.mes.trim() !== '...'
        ) {
            this.completeSocial(this.storyRound);
            this.storyRound = null;
            this.save();
        }
        this.notify('sync', received ? index : undefined);
        if (!live || !Number.isInteger(index)) return;
        const at = this.timeline.floors[index];
        if (!at || this.receivedFloors.has(at)) return;
        this.receivedFloors.add(at);
        const events = (this.timeline.byKey.get(at) || []).filter((e) => e.source);
        this.studio.automatic(events);
        if (!this.prefs.auto) return;
        for (const e of events) {
            if (this.read.has(e.id) || e.silent || e.from === this.owner || !this.visibleNotice(e)) continue;
            if (
                e.owner === this.owner &&
                !this.profile(e.from).muted &&
                (e.kind === 'msg' || e.kind === 'friendRequest' || e.kind === 'record' || momentNotice(e) || isNotice(e))
            )
                this.notify('incoming', e);
        }
    }
    reroll(who, id = '') {
        if (this.pending || this.generating || this.writing) return this.notify('tip', '请等本次回复完成');
        if (!this.current() || !this.enabled || this.guest) return;
        this.refresh();
        const plan = replyTurn(this, who, id);
        if (!plan) return this.notify('tip', '当前没有可重新生成的微信回复');
        return this.send(who, '', plan);
    }
    async send(who, music = '', retry = null) {
        if (!this.enabled || !this.current())
            return this.notify('tip', this.ready ? '请先开启本聊天的手机' : blank);
        if (this.guest || this.pending || !who) return;
        this.refresh();
        if (!this.canMessage(who)) return this.notify('tip', relationLabel(this.relation(who)) || '先在通讯录的「新的朋友」通过验证');
        const c = this.ctx(),
            d = this.draft(who);
        if (!music && !retry && (!d.queue.length || d.text.trim())) return;
        // Confirming in WeChat opts out before any connection checks. A
        // failed private send must never become a later story submission.
        if (!music && !retry && d.withStory !== false) {
            d.withStory = false;
            if (this.storyBatch?.who === who) this.storyBatch = null;
            this.save();
            this.notify('redraw');
        }
        const separate = independent(this);
        if (!separate && c.onlineStatus === 'no_connection')
            return this.notify('tip', '酒馆还没连接模型，待发消息已保留');
        if (this.generating || (c.streamingProcessor && !c.streamingProcessor.isFinished))
            return this.notify('tip', '正文正在生成，草稿已保留');
        if (!separate && !c.generateQuietPrompt) return this.notify('tip', '请升级酒馆以支持后台生成');
        const live = this.listening?.(who, music);
        if (
            music &&
            (!live || !this.timeline.stream.some((e) => e.kind === 'music' && e.id === music && e.to === who))
        )
            return this.notify('tip', '这首歌的共听已经结束');
        if (!music && !retry && d.queue.some((item) => item.quote && !this.timeline.messages.has(item.quote)))
            return this.notify('tip', '剧情已切换，请编辑待发引用后再确认');
        const job = {
            who,
            separate,
            controller: separate ? new AbortController() : null,
            serial: this.serial,
            music,
            batch: retry ? retry.sent : music ? [] : [...d.queue],
            last: this.timeline.last,
        };
        this.world.cancelInbox();
        this.pending = job;
        this.notify('busy', who);
        const allowScene = !retry && !music && this.canScene;
        let committed = false;
        try {
            const snapshot = retry && retryContext(this, retry);
            const context = snapshot ? snapshot.context : this;
            const recent = context.history(who).filter((e) => !e.historyOnly).slice(-6);
            const inputs = job.batch.map((x) => asMessage(who, x, context.timeline.messages));
            const visionIds = job.batch.flatMap((x, n) => (x.vision ? [n + 1] : []));
            const gifts = retry ? [] : job.batch.flatMap((x, n) => (cash(x) ? [n + 1] : []));
            const pendingCash = retry || music ? [] : pendingPayments(context.timeline, this.me, who);
            const social = retry ? snapshot.social : !music && who === this.main ? socialRound(this.timeline, this.me) : null;
            job.social = social;
            job.momentDiscussion = askedThread(context.timeline, this.me, who, inputs.join(' '));
            const prompt = onlinePrompt(context, who, {
                retry: !!retry,
                inputs,
                allowScene,
                live,
                music,
                visionIds,
                gifts,
                pendingCash,
                social,
            });
            const api = separate ? resolveApi(c, this.prefs.api) : null;
            const quietImage = visionIds.length ? await visionInput(job.batch) : null;
            if (!this.current() || this.pending !== job || job.outdated) throw Error('剧情已变化，待发消息已保留');
            const current = [inputs.join('\n'), live, social?.text].filter(Boolean).join('\n');
            const lore = separate ? scanLore(context, who, current) : [];
            const entries = Array.isArray(lore) ? lore : await lore;
            if (!this.current() || this.pending !== job || job.serial !== this.serial) return;
            this.refresh();
            if (job.outdated || this.timeline.last !== job.last || !this.enabled || this.guest || !this.canMessage(who))
                throw Error('剧情已变化，待发消息已保留');
            const parts = contextParts(context, who, entries);
            const instruction = separate ? rule(this, 'chatSystem', { char: who, indices: gifts.join('、') }) + '\n' : '';
            const content = separate ? renderContext(parts, context, who) : '';
            if (separate) this.lastInput = measureInput(parts, prompt, instruction.length + content.length + prompt.length,
                api.mode === 'profile' ? '酒馆连接档案' : '自定义 API');
            const raw = separate
                ? await requestReply(
                      c,
                      api,
                      content,
                      prompt,
                      quietImage,
                      job.controller,
                      false,
                      instruction,
                      this.lastInput,
                  )
                : await nativeReply(this, job, parts, prompt, quietImage, current);
            if (!this.current() || this.pending !== job || job.serial !== this.serial) return;
            this.refresh();
            if (job.outdated || this.timeline.last !== job.last || !this.canMessage(who))
                throw Error('剧情已变化，草稿保留，请重新确认');
            if (music && (!this.listening?.(who, music) || !this.timeline.stream.some((e) => e.id === music))) {
                this.notify('tip', '本次共听已结束');
                return;
            }
            const reply = parseReply(raw, allowScene);
            if (!reply) throw Error('回复格式不完整，未写入剧情。请再点确认发送');
            if (retry) {
                const last = replaceReply(this, retry, reply.messages);
                committed = true;
                this.notify('answered', { who, last, hasReply: true });
                return;
            }
            const msg = (from, to, value) =>
                newEvent('msg', {
                    ...(typeof value === 'string' ? { text: value } : value),
                    from,
                    to,
                    owner: this.me,
                    time: this.time(),
                });
            const batch = job.batch.map((t) => {
                const outgoing = msg(this.me, who, t);
                // A card sent directly to the main character is already in this request.
                if (who !== this.main && ['weibo', 'xhs'].includes(outgoing.share?.app))
                    outgoing.nextSocial = true;
                return outgoing;
            });
            const receipts = new Set();
            for (const t of reply.messages) {
                const cmd = typeof t === 'string' && /^\[(领取|退回)\]\s*([\w-]+)$/.exec(t);
                if (!cmd) {
                    const incoming = msg(who, this.me, t);
                    if (music) incoming.musicId = music;
                    batch.push(incoming);
                    continue;
                }
                const n = Number(cmd[2]) - 1;
                const target = cash(job.batch[n]) ? batch[n].id : pendingCash.find((e) => e.id === cmd[2])?.id;
                if (!target || receipts.has(target)) continue;
                receipts.add(target);
                batch.push(
                    newEvent('action', {
                        target,
                        op: cmd[1] === '领取' ? 'accept' : 'refund',
                        from: who,
                        to: this.me,
                        owner: this.me,
                        time: this.time(),
                    }),
                );
            }
            const attached = momentResponses(this, social, reply.interactions);
            // The same reply can carry a post or order. No secondary model request.
            if (!music) {
                const explicit = reply.moment;
                const post = explicit
                    ? newEvent('moment', {
                          ...explicit,
                          owner: this.me,
                          from: who,
                          time: this.time(),
                          source: true,
                      })
                    : acknowledged(batch, this.me);
                if (post) {
                    const text = job.batch.map((t) => (typeof t === 'string' ? t : t.text)).join(' ');
                    const quote = job.batch
                        .map((t) => this.timeline.messages.get(t.quote))
                        .find((e) => e?.format === 'photo' && e.from === who && !e.recalled);
                    const sameTurn = batch.some((e) => e.from === who && /^[【\[](?:图片|照片)/.test(e.text));
                    const hasPhoto =
                        sameTurn || recent.some((e) => e.from === who && e.format === 'photo' && !e.recalled);
                    if (
                        !post.note &&
                        publishingRequest(text) &&
                        (hasPhoto || quote) &&
                        referencesPhoto(text, quote, sameTurn)
                    )
                        post.reuse = true;
                    if (post.reuse && quote) post.quote = quote.id;
                    if (post.text || post.note || (post.reuse && (hasPhoto || quote))) attached.push(post);
                    else if (!attached.length && !reply.messages.length && !reply.scene)
                        throw Error('回复格式不完整，未找到可分享的照片');
                }
            }
            for (const data of music ? [] : reply.apps) {
                if (!data || typeof data !== 'object') continue;
                const entry = parseApp(data, this.me, who, this.time());
                if (!entry) continue;
                if (entry.orderKey) {
                    // Only a participant can report delivery or after-sales progress.
                    const order = this.world.orders(entry.app).find((e) => (e.orderKey || e.id) === entry.orderKey);
                    if (
                        !order ||
                        !appContext(order, who, this.me) ||
                        !canUpdateOrder(order, entry) ||
                        entry.status === order.status ||
                        attached.some((e) => e.orderKey === entry.orderKey)
                    )
                        continue;
                    entry.origin = order.id;
                }
                const item = newEvent(entry.kind, { ...entry, source: true });
                // Only a deliberate forward belongs in the private conversation.
                // An ordinary post, order or update stays in its own application.
                if (data.share === true && ['post', 'product', 'order'].includes(item.kind)) {
                    const origin = item.origin && this.world.find(item.app, item.origin);
                    const snapshot = origin
                        ? { ...item, title: origin.title, store: origin.store, cents: origin.cents }
                        : item;
                    batch.push(msg(who, this.me, appShare(snapshot)));
                    item.silent = true;
                }
                attached.push(item);
            }
            // A deliberate action can end a private exchange, including
            // one with no final bubble. Never infer it from the dialogue.
            const action = !music && reply.friendAction;
            if (!action && batch.length === job.batch.length && !reply.scene && !attached.some((e) => !e.app))
                throw Error('回复格式不完整，请重新确认');
            batch.push(...attached);
            if (action) batch.push(newEvent('relationship', {
                op: action, owner: this.me, from: who, to: this.me, time: this.time(), silent: true,
            }));
            const source = this.history(who).findLast((e) => e.source);
            if (!music) {
                d.queue.splice(0, job.batch.length);
                if (!d.queue.length) delete d.withStory;
                delete d.editAt;
            }
            this.completeSocial(social);
            this.record(
                batch,
                music ? this.timeline.stream.find((e) => e.id === music)?.at : source?.at,
                this.timeline.friends.get(who)?.accepted,
                social?.ids,
            );
            committed = true;
            if (action) this.notify('wechat', who);
            this.studio.automatic(
                batch.map(
                    (event) =>
                        this.timeline.messages.get(event.id) ||
                        this.timeline.appItems.get(event.id) ||
                        this.timeline.moments.get(event.id),
                ),
            );
            if (reply.scene) {
                this.writing = true;
                try {
                    await c.saveReply({ type: 'normal', getMessage: reply.scene, fromStreaming: false });
                    if (!this.current() || this.serial !== job.serial) return;
                    this.refresh();
                    this.save();
                    this.notify('scene', reply.scene);
                } finally {
                    if (this.serial === job.serial) this.writing = false;
                }
            }
            const last = this.timeline.messages.get(batch.findLast((e) => e.kind === 'msg' && e.from === who)?.id);
            this.notify('answered', { who, last, hasReply: Boolean(last) });
            if (this.prefs.auto) {
                for (const item of attached) {
                    const current = this.timeline.stream.find((e) => e.id === item.id);
                    if (current && !current.silent && this.visibleNotice(current) && !this.profile(current.from).muted)
                        this.notify('incoming', current);
                }
            }
        } catch (error) {
            if (this.pending !== job) return;
            const reason = error?.message || '';
            if (retry && !committed) {
                const problem = error instanceof PhoneApiError ? reason :
                    reason.startsWith('剧情已变化') ? '剧情已变化' : '重新生成失败';
                this.notify('tip', problem + '，原回复已保留');
                return;
            }
            if (music && !committed) {
                if (this.listening?.(who, music))
                    this.notify('tip', error instanceof PhoneApiError ? reason : '共听回复失败，可在播放器里再试');
                return;
            }
            this.notify(
                'tip',
                committed
                    ? '微信已记录，请检查正文是否成功写入'
                    : error instanceof PhoneApiError
                      ? reason + '，待发已保留'
                      : /^(剧情已变化|回复格式不完整)/.test(reason)
                        ? reason
                        : '请求失败，已保留气泡。请检查酒馆连接再试',
            );
        } finally {
            if (this.pending === job) {
                this.pending = null;
                if (!separate) {
                    this.generating = false;
                    this.clearPrompt();
                }
                this.notify('idle', who);
            }
        }
    }
}
