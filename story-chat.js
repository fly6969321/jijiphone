import { Interface } from './ui.js';

// Reuse the regular dialogue, draft, message tools and payment sheets, but
// keep navigation and the lifetime of this view local to its story card.
export class StoryChat extends Interface {
    constructor(ui, host, scene) {
        const lifetime = new AbortController();
        const story = {
            who: scene.who || '', scene, signal: lifetime.signal,
            payment(e) {
                return this.scene.unsettled?.has(e.id) ? { ...e, receipt: undefined } : e;
            },
            includes(e) {
                const { ix, through } = this.scene;
                return e.ix < ix || (e.ix === ix && (!through || through.has(e.id)));
            },
        };
        super(ui.p, null, host, story);
        this.ui = ui;
        this.lifetime = lifetime;
        this.draftChanged = ui.draftChanged;
        const read = (event) => {
            if (!event.target.closest('.page') || !host.isConnected || !this.p.current()) return;
            if (scene.post) this.p.seen(this.p.timeline.stream.filter((e) => e.id === scene.post || e.post === scene.post));
            else if (scene.route === 'newFriends') this.p.seen(scene.items);
            else this.p.seen(this.p.history(this.who).filter((e) => story.includes(e)));
            ui.updateLauncher();
        };
        this.root.addEventListener('click', read, true);
        this.root.addEventListener('focusin', read);
    }
    clock() {
        this.$('[data-clock]').textContent = this.story.scene.event.time || this.p.time();
    }
    hide() {
        this.$('.island').click();
    }
    silence() {
        // Notification banners live on the main phone, including when a
        // friend request is accepted from its inline verification sheet.
        this.ui.silence();
    }
    updateLauncher() {
        // The main UI updates the badge on notifications and explicit reads.
    }
    go(route, arg) {
        // Cross-app navigation uses the real phone, never a second player.
        if (this.host.hasAttribute('data-enlarged')) this.$('.phone-zoom').click();
        this.dismiss();
        this.ui.openDevice();
        if (this.story.scene.route) {
            this.ui.go(this.story.scene.route);
            if (route !== this.story.scene.route) this.ui.go(route, arg);
        } else {
            this.ui.go('chat', this.who);
            if (route !== 'chat' || (arg && arg !== this.who)) this.ui.go(route, arg);
        }
    }
    act(action, arg, button) {
        if (!this.host.isConnected || !this.p.current() || this.story.signal.aborted) return;
        if (action === 'openShare' || action === 'music' || action.startsWith('m-')) {
            this.go('chat', this.who);
            return this.ui.act(action, arg, button);
        }
        return super.act(action, arg, button);
    }
    destroy() {
        this.lifetime.abort();
        this.device.hidden = true;
        clearTimeout(this.timer);
        this.stopPage();
        this.tools.reset();
    }
}
