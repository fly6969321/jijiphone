import { Interface } from './ui.js';
import { StoryPosition } from './embedded-phone.js';
import { proseKey } from './reading.js';
import { storyBar } from './chat-view.js';

// Each paragraph owns its navigation. Only phone data and the audio
// player are shared with the launcher and with other story screens.
export class StoryChat extends Interface {
    constructor(ui, host, scene, state) {
        const lifetime = new AbortController();
        const story = {
            who: scene.who || '', scene, signal: lifetime.signal, live: false,
            payment(e) {
                return !this.live && this.scene.unsettled?.has(e.id) ? { ...e, receipt: undefined } : e;
            },
            includes(e) {
                // Only passive views of earlier paragraphs have a cutoff.
                // Open conversations and the newest card use the regular log.
                const { ix, through, latest } = this.scene;
                if (this.live || latest) return true;
                return e.ix < ix || (e.ix === ix && (!through || through.has(e.id)));
            },
        };
        super(ui.p, null, host, story);
        this.ui = ui;
        this.position = new StoryPosition();
        this.serial = ui.p.serial;
        this.apps = ui.apps;
        this.lifetime = lifetime;
        this.draftChanged = ui.draftChanged;
        this.initialPost = scene.post;
        this.syncScene(scene);
        if (state && state.accepted === this.accepted) {
            this.stack = state.stack;
            this.restore(state);
        }
        const read = (event) => {
            if (!event.target.closest('.page') || !host.isConnected || !this.p.current()) return;
            const current = story.scene;
            const post = event.target.closest('article[data-moment]')?.dataset.moment ||
                (this.route === 'moments' && current.post);
            if (['moments', 'profileMoments'].includes(this.route) && post)
                this.p.seen(this.p.timeline.stream.filter((e) => e.id === post || e.post === post));
            else if (this.route === 'newFriends' && current.route === 'newFriends') this.p.seen(current.items);
            else if (this.route === 'chat') {
                if (event.target.id === 'draft' || (event.type === 'click' &&
                    event.target.closest('.dialogue') && !event.target.closest('button,[data-act]')))
                    this.openConversation();
                else this.p.seen(this.p.history(this.who).filter((e) => story.includes(e)));
            }
            ui.updateLauncher();
        };
        this.root.addEventListener('pointerdown', () => this.activate(), true);
        this.root.addEventListener('click', read, true);
        this.root.addEventListener('focusin', read);
        this.root.addEventListener('focusout', () => {
            if (this.offscreen) queueMicrotask(() => {
                if (this.offscreen && !this.story.signal.aborted) this.suspend();
            });
        });
    }
    // A rendered paragraph is only a preview. Reading one conversation
    // must never clear the badges of the other phones in the story.
    get readingWeChat() {
        if (this.ui.activeStory !== this || !this.story.live || !this.host.isConnected ||
            this.host.inert || this.device.hidden || this.offscreen) return false;
        const box = this.device.getBoundingClientRect();
        const chat = this.host.closest('#chat')?.getBoundingClientRect();
        return box.height > 0 && box.top < Math.min(innerHeight, chat?.bottom ?? innerHeight) &&
            box.bottom > Math.max(0, chat?.top ?? 0);
    }
    activate() {
        this.ui.selectStory(this);
        if (this.route !== 'chat' || !this.p.current()) return;
        if (!this.readingStart) {
            // The paragraph that supplied this phone is not a new reply.
            const rows = this.p.ctx().chat;
            this.readingStart = { index: rows.length - 1, key: proseKey(rows.at(-1)) };
        }
    }
    holdPosition() {
        if (this.readingStart && this.story.live && this.route === 'chat') this.position.pin(this);
    }
    stopReading() {
        this.position.release();
        this.updateStoryBar(null);
        this.readingStart = null;
    }
    updateStoryBar(story) {
        if (!this.readingStart) return;
        const { index, key } = this.readingStart;
        const isNew = story && (story.index > index ||
            (story.index === index && proseKey(this.p.ctx().chat[index]) !== key));
        this.unread = isNew ? story : null;
        const label = this.unread?.preview || '';
        if (this.scene === label) return;
        if (label && !this.scene && this.story.live) this.holdPosition();
        this.scene = label;
        // Do not rebuild the focused composer or scroll a reader of old bubbles.
        const list = this.$('.dialogue');
        if (!list) return;
        const bottom = list.scrollHeight - list.clientHeight - list.scrollTop <= 2;
        this.$('button.story')?.remove();
        if (label) list.insertAdjacentHTML('afterend', storyBar(this));
        if (bottom) list.scrollTop = list.scrollHeight;
    }
    openConversation() {
        if (this.route !== 'chat' || this.story.signal.aborted || !this.p.current()) return;
        this.activate();
        const preview = !this.story.live && !this.story.scene.latest;
        this.story.live = true;
        if (preview) this.paint(false, true);
        this.p.seen(this.p.history(this.who));
        this.ui.updateLauncher();
    }
    syncScene(scene) {
        this.story.scene = scene;
        if (scene.route !== 'newFriends') return;
        const request = scene.items[0];
        const accepted = !!request.accepted;
        if (accepted === this.accepted) return;
        this.accepted = accepted;
        this.stack = [];
        this.route = accepted ? 'chat' : 'newFriends';
        this.who = accepted ? request.from : '';
        this.story.live = accepted;
        this.dismiss();
    }
    clock() {
        const desktop = this.route === 'home';
        const time = desktop ? this.p.time() : this.story.scene.event.time || this.p.time();
        this.root.querySelectorAll('[data-clock]').forEach(el => el.textContent = time);
    }
    show(route = 'home') {
        this.go(route);
    }
    closePhone() {
        this.ui.dismissScene(this.host);
    }
    hide() {
        if (this.host.hasAttribute('data-enlarged')) this.$('.phone-zoom').click();
        else this.root.activeElement?.blur();
    }
    silence() {
        this.ui.silence();
    }
    updateLauncher() {
        if (this.ui.activeStory === this) this.ui.updateLauncher();
    }
    snapshot() {
        const { route, who, momentName, readerId, readerList, screenId, albumTarget, billFilter,
            channel, inboxId, smsWho, group, callId } = this;
        const main = this.$('main');
        const atEnd = route === 'chat' && main && main.scrollHeight - main.clientHeight - main.scrollTop <= 2;
        return { route, who, momentName, readerId, readerList, screenId, albumTarget, billFilter,
            channel, inboxId, smsWho, group, callId,
            live: this.story.live, top: atEnd ? undefined : main?.scrollTop ?? this.restoreTop,
            log: route === 'chat' ? this.logWindow?.position() ?? this.restoreLog : undefined,
            query: this.$('#filter')?.value ?? this.restoreQuery, partner: this.music?.target };
    }
    restore({ live, top, log, query, partner, ...page }) {
        Object.assign(this, page);
        this.story.live = live;
        if (this.route === 'music') {
            this.music ||= this.ui.music.forStory(this);
            this.music.target = partner;
        }
        this.restoreTop = log ? undefined : top;
        this.restoreLog = log;
        this.restoreQuery = query;
    }
    // Keep navigation and editor state on the controller. Leaving the
    // viewport need not keep a whole conversation (or its images) in DOM.
    suspend() {
        if (this.sleeping || !this.sheet.hidden || this.host.hasAttribute('data-enlarged') ||
            this.tools.playing || this.tools.recorder || this.root.activeElement?.matches('input,textarea') ||
            this.page.querySelector('input:not(#filter), textarea:not(#draft), select')) return;
        const { log, top, query } = this.snapshot();
        this.restoreLog = log;
        this.restoreTop = log ? undefined : top;
        this.restoreQuery = query;
        this.sleeping = true;
        this.stopPage();
        this.page.replaceChildren();
    }
    paint(...args) {
        if (this.sleeping) {
            if (this.offscreen) return;
            this.sleeping = false;
        }
        // The original paragraph may survive a swipe while a contact
        // opened from its list disappears or needs verification again.
        if (this.story.live && this.who !== this.story.scene.who && this.syncChatRoute()) return;
        super.paint(...args);
        // Show the cited post first, without reducing Moments to one article.
        if (this.initialPost && this.route === 'moments' && this.restoreTop == null) {
            const feed = this.$('main');
            const article = Array.from(feed?.querySelectorAll('article[data-moment]') || [])
                .find(node => node.dataset.moment === this.initialPost);
            if (article) {
                const box = feed.getBoundingClientRect();
                if (box.height) feed.scrollTop += (article.getBoundingClientRect().top - box.top) * feed.offsetHeight / box.height;
            }
        }
        this.initialPost = null;
        if (this.restoreQuery && this.$('#filter')) {
            const field = this.$('#filter');
            field.value = this.restoreQuery;
            this.input(field);
        }
        this.restoreQuery = null;
        if (this.restoreTop != null && this.$('main')) {
            this.$('main').scrollTop = this.restoreTop;
            this.restoreTop = null;
        }
    }
    go(route, arg = '', replace = false) {
        const contact = route === 'chat' && (arg || this.who);
        const verifying = this.route === 'newFriends' && contact && replace;
        if (verifying && this.story.scene.route === 'newFriends' && !this.stack.length)
            this.accepted = true;
        if (route === 'music') this.music ||= this.ui.music.forStory(this);
        const previous = this.stack.at(-1);
        if (contact && previous?.route === 'chat' && previous.who === contact) {
            this.back();
            this.openConversation();
            return;
        }
        if (!replace && (route !== this.route || (contact && contact !== this.who)))
            this.stack.push(this.snapshot());
        if (['home', 'wechatPay', 'moments', 'profileMoments'].includes(route) ||
            (contact && (verifying || this.route !== 'chat' || contact !== this.who))) this.story.live = true;
        super.go(route, arg, true);
    }
    back() {
        if (this.readerList) return super.back();
        const previous = this.stack.pop();
        if (!previous && ['chat', 'moments', 'newFriends'].includes(this.route)) return this.go('list');
        if (!previous) return this.route === 'home' ? this.closePhone() : this.go('home');
        this.dismiss();
        this.tools.reset();
        this.cursor = undefined;
        this.restore(previous);
        this.paint();
    }
    act(action, arg, button) {
        if (!this.host.isConnected || !this.p.current() || this.story.signal.aborted) return;
        this.activate();
        if (action === 'story') return this.ui.floating.readStories(this);
        if (action === 'openShare' || action.startsWith('m-'))
            this.music ||= this.ui.music.forStory(this);
        return super.act(action, arg, button);
    }
    destroy() {
        if (this.ui.activeStory === this) this.ui.selectStory(null);
        this.lifetime.abort();
        this.device.hidden = true;
        clearTimeout(this.timer);
        this.music?.cancelSheet();
        this.stopPage();
        this.tools.reset();
    }
}
