import { Interface } from './ui.js';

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
                // Preserve the cut between story paragraphs. A confirmed
                // private send in an older card resumes the current thread.
                const { ix, through, latest } = this.scene;
                if (this.live || (latest && !e.source)) return true;
                return e.ix < ix || (e.ix === ix && (!through || through.has(e.id)));
            },
        };
        super(ui.p, null, host, story);
        this.ui = ui;
        this.serial = ui.p.serial;
        this.apps = ui.apps;
        this.lifetime = lifetime;
        this.draftChanged = ui.draftChanged;
        this.syncScene(scene);
        if (state && state.accepted === this.accepted) {
            this.stack = state.stack;
            this.restore(state);
        }
        const read = (event) => {
            if (!event.target.closest('.page') || !host.isConnected || !this.p.current()) return;
            const current = story.scene;
            if (this.route === 'moments' && current.post)
                this.p.seen(this.p.timeline.stream.filter((e) => e.id === current.post || e.post === current.post));
            else if (this.route === 'newFriends') this.p.seen(current.items);
            else if (this.route === 'chat') this.p.seen(this.p.history(this.who).filter((e) => story.includes(e)));
            ui.updateLauncher();
        };
        this.root.addEventListener('click', read, true);
        this.root.addEventListener('focusin', read);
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
        this.$('[data-clock]').textContent = this.story.scene.event.time || this.p.time();
    }
    hide() {
        this.$('.island').click();
    }
    silence() {
        this.ui.silence();
    }
    updateLauncher() {
        // The main UI updates the badge on notifications and explicit reads.
    }
    snapshot() {
        const { route, who, momentName, readerId, readerList, screenId, albumTarget, billFilter } = this;
        return { route, who, momentName, readerId, readerList, screenId, albumTarget, billFilter,
            live: this.story.live, top: this.$('main')?.scrollTop, partner: this.music?.target };
    }
    restore({ live, top, partner, ...page }) {
        Object.assign(this, page);
        this.story.live = live;
        if (this.route === 'music') {
            this.music ||= this.ui.music.forStory(this);
            this.music.target = partner;
        }
        this.restoreTop = top;
    }
    paint(...args) {
        super.paint(...args);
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
        if (contact && previous?.route === 'chat' && previous.who === contact) return this.back();
        if (!verifying && (route !== this.route || (contact && contact !== this.who)))
            this.stack.push(this.snapshot());
        if (contact && (verifying || contact !== this.who)) this.story.live = true;
        super.go(route, arg, true);
    }
    back() {
        if (this.readerList) return super.back();
        const previous = this.stack.pop();
        if (!previous) return;
        this.dismiss();
        this.tools.reset();
        this.cursor = undefined;
        this.restore(previous);
        this.paint();
    }
    act(action, arg, button) {
        if (!this.host.isConnected || !this.p.current() || this.story.signal.aborted) return;
        this.ui.activeStory = this;
        if (action === 'openShare' || action.startsWith('m-'))
            this.music ||= this.ui.music.forStory(this);
        return super.act(action, arg, button);
    }
    destroy() {
        if (this.ui.activeStory === this) this.ui.activeStory = null;
        this.lifetime.abort();
        this.device.hidden = true;
        clearTimeout(this.timer);
        this.music?.cancelSheet();
        this.stopPage();
        this.tools.reset();
    }
}
