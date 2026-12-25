import { Music } from './music.js';
import { ReaderImages, zoomPicture } from './reader.js';
import { isDiscussion, isInbox } from './inbox.js';
import { smsPeer } from './sms.js';
import { EmbeddedPhone } from './embedded-phone.js';
import { FloatingPhone } from './floating-phone.js';
import { fileUrl } from './attachments.js';
import { watchChatImages } from './photos.js';
import { actor } from './engine.js';
import { verifyFriend, manageFriendSheet, confirmFriendEdit } from './friends-view.js';
import { calendarLabel, watchClock } from './scene-clock.js';
import { isApp } from './world.js';
import { ChatTools } from './chat-tools.js';
import { badge, banner, status, homeButton, syncThreadPreview, view } from './views.js';
import { isWeChatPay } from './service-view.js';
import { btn, esc, icon, chick, walls } from './art.js';

export class Interface {
    constructor(p, css, container = document.body, story = null) {
        this.p = p;
        this.route = 'home';
        this.stack = [];
        this.noticeGroups = new Map();
        this.chatImageSizes = new Map();
        this.who = '';
        this.scene = '';
        // A story conversation needs the page controls only. The launcher,
        // viewport listeners, player and clock belong to the main phone.
        if (story) {
            this.story = story;
            this.route = story.scene.route || 'chat';
            this.who = story.who;
            this.host = container;
            this.root = container.shadowRoot;
            this.$ = (selector) => this.root.querySelector(selector);
            this.surface = this.$('.device');
            this.bindControls();
            this.gestures();
            return;
        }
        const host = document.createElement('div');
        this.host = host;
        host.id = 'jiji-iphone-host';
        this.root = host.attachShadow({ mode: 'open' });
        this.$ = (selector) => this.root.querySelector(selector);
        this.root.innerHTML =
            '<style></style>' +
            btn('open', '打开咕叽Phone', chick, '', 'launcher') +
            '<div class="phone-frame"><div class="phone-surface"><div class="device" hidden><div class="screen">' +
            status() +
            '<div class="page"></div>' +
            homeButton() +
            '<div class="sheet" hidden></div></div></div><div class="notices"></div><div class="toast" hidden role="status"></div></div></div>';
        this.$('style').textContent = css;
        container.appendChild(host);
        this.bindControls();
        this.launcher = this.$('.launcher');
        this.inline = new EmbeddedPhone(this);
        this.floating = new FloatingPhone(this);
        this.surface = this.$('.phone-surface');
        this.apps = new ReaderImages(p);
        this.music = new Music(this);
        this.launcherGestures();
        this.gestures();
        this.bindViewport();
        this.watchClock = watchClock(() => {
            if (!this.device.hidden) this.clock();
        });
        this.updateLauncher();
    }
    syncViewport() {
        const view = window.visualViewport;
        const height = (view?.height || innerHeight) + 'px';
        const top = (view?.offsetTop || 0) + 'px';
        const style = this.host.style;
        if (style.getPropertyValue('--vv') !== height) style.setProperty('--vv', height);
        if (style.getPropertyValue('--off') !== top) style.setProperty('--off', top);
    }
    bindViewport() {
        // The launcher uses CSS. A closed phone only needs viewport updates
        // while a banner is visible or an inline attachment is waiting.
        const notices = this.$('.notices'), toast = this.$('.toast');
        const needed = () => !this.device.hidden || this.inline.waiting || notices.childElementCount || !toast.hidden;
        let frame = null;
        const fit = () => {
            if (frame !== null || !needed()) return;
            frame = requestAnimationFrame(() => {
                frame = null;
                if (!needed()) return;
                this.syncViewport();
                if (this.inline.waiting) this.inline.schedule();
                if (this.device.hidden) return;
                this.floating.fit();
                if (!this.inline.active && this.root.activeElement?.id === 'draft') {
                    const m = this.$('.dialogue');
                    if (m) m.scrollTop = m.scrollHeight;
                }
            });
        };
        window.visualViewport?.addEventListener('resize', fit);
        window.visualViewport?.addEventListener('scroll', fit);
        window.addEventListener('resize', fit);
    }
    bindControls() {
        this.device = this.$('.device');
        this.page = this.$('.page');
        this.sheet = this.$('.sheet');
        this.root.addEventListener('click', (e) => {
            if (zoomPicture(e.target)) return;
            const b = e.target.closest('button[data-act]');
            if (b?.dataset.act === 'chat' && !this.p.guest && e.target.closest('.thread .withBadge')) {
                this.go('profileMoments', b.dataset.arg);
            } else if (b && !b.disabled) this.act(b.dataset.act, b.dataset.arg, b);
            else if (e.target === this.sheet) this.dismiss();
        });
        this.root.addEventListener('input', (e) => this.input(e.target));
        // Keep Enter local, including while Chinese input is composing.
        for (const key of ['keydown', 'keyup', 'keypress'])
            this.root.addEventListener(key, (e) => {
                e.stopPropagation();
                if (e.key === 'Escape' && key === 'keydown' && !e.isComposing) {
                    if (!this.sheet.hidden) this.dismiss();
                    else this.closePhone();
                }
            });
        this.tools = new ChatTools(this);
        this.root.addEventListener('focusout', (e) => {
            if (e.target.id === 'draft') this.cursor = e.target.selectionStart;
        });
        this.root.addEventListener('focusin', (e) => {
            if (e.target.id === 'draft' && this.panel) {
                this.panel = '';
                this.$('.tray')?.remove();
                const m = this.$('.dialogue');
                if (m) m.scrollTop = m.scrollHeight;
            }
        });
    }
    stopClock() {
        clearInterval(this.clockTimer);
        this.watchClock(-1);
    }
    clock() {
        this.p.updateClock();
        this.watchClock(this.device.hidden ? -1 : this.p.timeline.lastActor);
        const date = this.$('[data-date]');
        if (date) date.textContent = calendarLabel(this.p.date());
        this.root.querySelectorAll('[data-clock]').forEach((el) => (el.textContent = this.p.time()));
    }
    restLauncher() {
        const fab = this.launcher;
        clearTimeout(this.dockTimer);
        fab.classList.remove('docked');
        this.dockTimer = !fab.hidden && this.p.prefs.autoDockLauncher !== false
            ? setTimeout(() => fab.classList.add('docked'), 3000)
            : null;
    }
    launcherGestures() {
        let pos;
        const fab = this.launcher;
        fab.onpointerdown = (e) => {
            if (!e.isPrimary || e.button !== 0) return;
            clearTimeout(this.dockTimer);
            const { left, top, width, height } = fab.getBoundingClientRect();
            pos = { x: e.clientX, y: e.clientY, left, top, width, height, moved: false };
            fab.setPointerCapture(e.pointerId);
        };
        fab.onpointermove = (e) => {
            if (!pos || !fab.hasPointerCapture(e.pointerId)) return;
            const x = e.clientX - pos.x,
                y = e.clientY - pos.y;
            if (!pos.moved && Math.hypot(x, y) < 6) return;
            // Start from the visible edge, not the saved pre-dock position.
            if (!pos.moved) fab.classList.remove('docked');
            pos.moved = true;
            Object.assign(fab.style, {
                top: Math.max(8, Math.min(innerHeight - pos.height - 10, pos.top + y)) + 'px',
                left: Math.max(4, Math.min(innerWidth - pos.width - 6, pos.left + x)) + 'px',
                bottom: 'auto',
                right: 'auto',
            });
        };
        fab.onpointercancel = () => {
            pos = null;
            this.restLauncher();
        };
        fab.onpointerup = () => {
            if (pos?.moved) {
                this.dragged = true;
                setTimeout(() => (this.dragged = false), 240);
                this.p.setup({
                    position: [parseInt(fab.style.left) / innerWidth, parseInt(fab.style.top) / innerHeight],
                });
            }
            // Keep the exposed half under the finger until click is delivered.
            if (!fab.classList.contains('docked')) this.restLauncher();
            pos = null;
        };
    }
    gestures() {
        // The bottom indicator is a sibling of the page. Accept swipes there
        // too, but let a scrollable notification list own its vertical drags.
        let swipe;
        const begin = (point) => {
            swipe = null;
            if (!point || !this.sheet.hidden || (this.route === 'home' && this.p.enabled)) return;
            const unlock = this.route === 'lock' && this.p.enabled;
            if (point.target?.closest('.status')) return;
            const home = !unlock && !!point.target?.closest('.indicator');
            const { left, height } = this.page.getBoundingClientRect();
            if (!unlock && !home && point.clientX - left >= 29) return;
            const list = unlock && point.target?.closest('.lock-notices');
            swipe = {
                x: point.clientX,
                y: point.clientY,
                route: this.route,
                unlock,
                home,
                distance: Math.min(68, Math.max(42, height * 0.12)),
                scrolling: list && list.scrollHeight > list.clientHeight + 1,
            };
        };
        const finish = (point, touch) => {
            const start = swipe;
            swipe = null;
            if (!point || !start || start.route !== this.route || !this.sheet.hidden) return;
            const dx = point.clientX - start.x,
                dy = point.clientY - start.y;
            // A quick tap after a swipe may end without a
            // synthetic click on Android. Consume only a stationary tap on
            // an unlock control, never a scroll or a touch on the wallpaper.
            if (
                start.unlock &&
                touch?.cancelable &&
                !touch.defaultPrevented &&
                Math.hypot(dx, dy) <= 8 &&
                !start.moved &&
                touch.target.closest('[data-act="unlock"]')?.isConnected
            ) {
                touch.preventDefault();
                this.go('home');
                return;
            }
            if (start.home) {
                if (-dy >= Math.max(32, Math.abs(dx) * 1.4)) {
                    if (touch?.cancelable) touch.preventDefault();
                    this.go('home');
                }
            } else if (start.unlock) {
                if (start.scrolling) return;
                if (touch?.cancelable && (start.moved || Math.hypot(dx, dy) > 8)) touch.preventDefault();
                if (-dy >= Math.max(start.distance, Math.abs(dx) * 1.4)) this.go('home');
            } else if (dx > 64 && Math.abs(dy) < 55) this.back();
        };
        this.device.addEventListener('touchstart', (e) => begin(e.touches.length === 1 ? e.touches[0] : null), {
            passive: true,
        });
        this.device.addEventListener(
            'touchmove',
            (e) => {
                if (!swipe?.unlock || swipe.moved) return;
                const point = e.touches[0];
                if (point && Math.hypot(point.clientX - swipe.x, point.clientY - swipe.y) > 8)
                    swipe.moved = true;
            },
            { passive: true },
        );
        this.device.addEventListener('touchend', (e) => finish(e.changedTouches[0], e), { passive: false });
        this.device.addEventListener('touchcancel', () => {
            swipe = null;
        });
        this.device.addEventListener('pointerdown', (e) => {
            if (e.pointerType !== 'touch' && e.isPrimary && e.button === 0 && this.route === 'lock') begin(e);
        });
        this.device.addEventListener('pointerup', (e) => {
            if (e.pointerType !== 'touch' && e.isPrimary) finish(e);
        });
        this.device.addEventListener('pointercancel', (e) => {
            if (e.pointerType !== 'touch') swipe = null;
        });
    }
    updateLauncher() {
        const pos = this.p.prefs.position;
        if (pos)
            Object.assign(this.launcher.style, {
                left: 'clamp(4px,' + 100 * pos[0] + 'vw,100vw - var(--launcher-size) - 6px)',
                top: 'clamp(8px,' + 100 * pos[1] + 'vh,100vh - var(--launcher-size) - 10px)',
                right: 'auto',
                bottom: 'auto',
            });
        this.launcher.innerHTML = chick + badge(this.p.unbox().length);
        const embedded = this.inline.active && !this.floating.enlarged;
        const hidden = !this.device.hidden && !embedded;
        const changed = this.launcher.hidden !== hidden;
        this.launcher.hidden = hidden;
        // Updating an unread badge must not restart the idle interval.
        if (changed || this.dockTimer === undefined) this.restLauncher();
        this.launcher.setAttribute('aria-label', (this.launcher.title = embedded ? '收起咕叽Phone' : '打开咕叽Phone'));
    }
    openDevice(resume = false) {
        this.selectStory(null);
        const closed = this.device.hidden;
        if (closed) {
            this.syncViewport();
            this.clockTimer = setInterval(() => this.clock(), 15000);
        }
        this.device.hidden = false;
        this.host.setAttribute('data-open', '');
        if (closed) this.floating.open(resume);
        this.resumeChat = '';
    }
    show(route) {
        const resume = !route && this.resumeChat && this.p.enabled && this.p.contacts(true).includes(this.resumeChat);
        if (resume) route = 'chat';
        else if (this.device.hidden && this.p.enabled && (!route || route === 'home')) route = 'lock';
        this.openDevice(!!resume);
        this.silence();
        this.clock();
        if (route) this.go(route);
        else {
            this.paint();
        }
    }
    stopPage() {
        this.logWindow?.disconnect();
        this.logWindow = null;
        this.pageObserver?.disconnect();
        this.pageObserver = null;
        if (this.device.hidden || this.route !== 'chat') this.chatImageSizes.clear();
        if (this.device.hidden && this.$('.dialogue, .results')) this.page.replaceChildren();
    }
    closePhone() {
        // A deliberate close also dismisses the screen beneath this phone.
        // Internal remounts and navigation must leave other scenes alone.
        const card = this.inline?.active && this.inline.slot;
        this.hide();
        if (card) this.dismissScene?.(card);
    }
    hide() {
        if (this.noticeGroups.size) this.silence();
        this.tools.reset();
        this.device.hidden = true;
        this.floating.close();
        this.stopPage();
        this.stopClock();
        this.dismiss();
        this.host.removeAttribute('data-open');
        this.updateLauncher();
        this.p.save();
    }
    go(route, arg = '', replace = false) {
        if (route === 'characterPhone' && !this.p.generating && !this.p.writing) this.p.syncLoaded();
        if (route === 'chat' && this.p.needsVerification(arg || this.who)) route = 'newFriends';
        if (['home', 'lock', 'people', 'list', 'discover', 'me'].includes(route)) this.stack = [];
        else if (!replace && route !== this.route) this.stack.push(this.route);
        if (route === 'home' || route === 'lock') {
            this.noticesExpanded = false;
            this.silence();
        }
        if (route === 'inbox' && arg) {
            this.channel = arg;
            if (isDiscussion(arg)) {
                const unread = this.p.unbox().filter((e) => e.channel === arg);
                if (unread.length) {
                    route = 'inboxItem';
                    arg = unread.at(-1).id;
                }
            }
        }
        if (route === 'inboxItem') this.inboxId = arg;
        if (route === 'characterScreen') this.screenId = arg;
        if (route === 'voiceCall' && arg) this.callId = arg;
        if (route === 'groupThread' && arg) this.group = arg;
        if (route === 'smsThread') this.smsWho = arg;
        if (route === 'bills' && !replace) this.billFilter = 'all';
        this.route = route;
        this.albumTarget = route === 'album' && arg ? arg : null;
        this.readerId = isApp(route) ? arg : '';
        if (route === 'music') this.music.enter(arg);
        this.readerList = false;
        if (route === 'records' && arg) this.channel = arg;
        if (route === 'profileMoments' && arg) this.momentName = arg;
        if (route === 'chat') this.who = arg || this.who;
        this.tools.reset();
        this.cursor = undefined;
        this.dismiss();
        this.paint();
    }
    openThread(who) {
        // A fresh chat returns to the conversation list from either entry
        // point. The two phones use different types of history entries.
        this.stack = [];
        this.go('chat', who, true);
    }
    back() {
        if (this.route === 'lock') return this.go('home');
        if (this.readerList) {
            this.readerId = '';
            this.readerList = false;
            return this.paint();
        }
        if (!this.p.enabled || this.route === 'home') return this.closePhone();
        this.go(this.stack.pop() || (this.route === 'chat' ? 'list' : 'home'), '', true);
    }
    // Preserve the draft and cursor when replies arrive during composition.
    renderPage(html, preserve, keep) {
        const composer = preserve && this.route === 'chat' && this.$('.composer');
        if (!composer) {
            this.page.innerHTML = html;
            return;
        }
        const template = document.createElement('template');
        template.innerHTML = html;
        const next = template.content.querySelector('.composer');
        if (!next) {
            this.page.replaceChildren(template.content);
            return;
        }
        while (composer.previousSibling) composer.previousSibling.remove();
        while (composer.nextSibling) composer.nextSibling.remove();
        while (next.previousSibling) this.page.insertBefore(template.content.firstChild, composer);
        if (this.renderedPanel !== this.panel) {
            for (const selector of ['.face', '.extra'])
                composer.querySelector(selector).replaceWith(next.querySelector(selector));
        }
        next.remove();
        this.page.append(template.content);
        const input = composer.querySelector('#draft');
        const value = this.p.draft(this.who).text;
        // During IME composition the visible syllable can be ahead of the draft.
        if ((!keep || this.root.activeElement !== input) && input.value !== value) input.value = value;
    }
    centerMessage(el, behavior = 'instant') {
        const main = el.closest('.dialogue');
        if (!this.story || !main) return el.scrollIntoView({ block: 'center', behavior });
        // scrollIntoView would also scroll the outer story. The compact
        // phone is scaled, so translate viewport pixels to dialogue pixels.
        const box = main.getBoundingClientRect(), target = el.getBoundingClientRect();
        if (!box.height) return;
        const delta = (target.top + target.height / 2 - box.top - box.height / 2) * main.offsetHeight / box.height;
        main.scrollTo({ top: main.scrollTop + delta, behavior });
    }
    paint(keep = false, preserve = keep) {
        if (this.device.hidden) {
            this.stopPage();
            return this.updateLauncher();
        }
        const old = this.$('main');
        const tolerance = (this.story || this.inline?.active) && this.route === 'chat' ? 2 : 75;
        const pin = keep && old && old.scrollHeight - old.scrollTop - old.clientHeight > tolerance;
        const offset = old?.scrollTop || 0;
        this.logPosition = this.restoreLog || (pin && this.route === 'chat' && this.renderedWho === this.who
            ? this.logWindow?.position() : null);
        this.restoreLog = null;
        const query = keep && this.logWindow?.search && this.$('#filter')?.value;
        this.stopPage();
        this.device.classList.toggle('desktop', ['home', 'lock'].includes(this.route) && this.p.enabled);
        const { wall, wallpaper } = this.p.prefs;
        const custom = wall === 'custom' && fileUrl(wallpaper);
        // Avoid copying wallpaper assets into every story bubble on creation.
        if (!this.story || ['home', 'settings', 'me'].includes(this.route)) {
            if (!this.surface.style.getPropertyValue('--wall0'))
                walls.forEach((url, i) => this.surface.style.setProperty('--wall' + i, 'url("' + url + '")'));
            this.surface.style.setProperty('--wall', custom
                ? 'url("' + custom + '")' : 'var(--wall' + ([1, 2].includes(wall) ? wall : 0) + ')');
        }
        this.renderPage(view(this), preserve && this.renderedWho === this.who, keep);
        this.renderedWho = this.who;
        this.renderedPanel = this.panel;
        this.tools.reconnectPlayback();
        this.device.dataset.route = this.route;
        if (this.route === 'characterScreen') {
            const scene = [...this.p.timeline.characterPages.values()].flat().find((s) => s.id === this.screenId);
            if (scene) this.apps.watch(this.page, scene.items);
        }
        if (isApp(this.route)) this.apps.watch(this.page, [...this.p.timeline.appItems.values()]);
        if (['inbox', 'inboxItem'].includes(this.route) && isDiscussion(this.channel))
            this.apps.watch(this.page, this.p.timeline.screens);
        if (this.route === 'music') this.music.progress();
        this.clock();
        this.updateLauncher();
        const m = this.$('main');
        const draft = this.$('#draft');
        if (draft) this.compose(draft);
        if (m) {
            if (['smsThread', 'groupThread'].includes(this.route) ||
                (this.route === 'characterScreen' && m.matches('.group-messages, .dialogue')))
                m.scrollTop = pin ? offset : m.scrollHeight;
            else if (this.route === 'chat') {
                const watch = () => {
                    this.pageObserver?.disconnect();
                    this.pageObserver = watchChatImages(m, this.chatImageSizes);
                };
                // Reserve cached image heights before restoring the reading position.
                watch();
                if (!this.logPosition) m.scrollTop = pin ? offset : m.scrollHeight;
                this.logWindow?.mount(m, watch);
                // Keep the latest message or a quoted row in view while nearby
                // images finish loading. Manual scrolling takes priority.
                let bottom = !pin && !this.logPosition,
                    anchor;
                m.addEventListener(
                    'load',
                    ({ target }) => {
                        if (!target.dataset?.chatSrc) return;
                        if (bottom && this.logWindow?.start === this.logWindow?.last) m.scrollTop = m.scrollHeight;
                        else if (anchor?.isConnected) this.centerMessage(anchor);
                    },
                    true,
                );
                m.addEventListener('jjjump', (event) => {
                    bottom = false;
                    anchor = event.detail;
                });
                m.addEventListener('scroll', () => {
                    if (m.scrollHeight - m.clientHeight - m.scrollTop > 2) bottom = false;
                }, { passive: true });
                const release = () => {
                    bottom = false;
                    anchor = null;
                };
                for (const event of ['wheel', 'pointerdown', 'keydown'])
                    m.addEventListener(event, release, { passive: true });
            } else {
                if (this.logWindow?.search) {
                    this.logWindow.mount(m);
                    if (query) {
                        this.$('#filter').value = query;
                        this.logWindow.filter(query);
                    }
                }
                if (keep) m.scrollTop = offset;
            }
        }
    }
    compose(el) {
        el.style.height = 'auto';
        el.style.height = Math.min(102, el.scrollHeight) + 'px';
        const button = this.$('.send');
        const n = this.p.draft(this.who).queue.length,
            has = !!el.value.trim(),
            busy = !!this.p.pending;
        button.hidden = !has && !n && !busy;
        button.disabled = busy || !(has || n);
        button.classList.toggle('confirm', !has && !!n);
        button.textContent = busy ? '等待中' : has || !n ? '发送' : '确认发送';
        button.setAttribute('aria-label', button.textContent);
        button.title = button.textContent;
        el.placeholder = n && this.p.draft(this.who).withStory ? '待发微信可随正文发送' : '发消息…';
    }
    input(el) {
        if (el.id === 'draft') {
            this.cursor = el.selectionStart;
            const draft = this.p.draft(this.who);
            draft.text = el.value;
            if (!el.value) delete draft.editAt;
            this.p.save();
            this.compose(el);
            this.draftChanged?.(this);
        }
        if (el.id === 'filter') {
            if (this.logWindow?.search) return this.logWindow.filter(el.value);
            let count = 0;
            for (const item of this.root.querySelectorAll('[data-find]')) {
                item.hidden = !item.dataset.find.toLowerCase().includes(el.value.trim().toLowerCase());
                if (!item.hidden) count++;
            }
            this.$('#notfound').hidden = !!count || !el.value.trim();
        }
    }
    tip(text) {
        if (this.device.hidden && !this.story) this.syncViewport();
        const el = this.$('.toast');
        el.textContent = text;
        el.hidden = false;
        clearTimeout(this.timer);
        this.timer = setTimeout(() => (el.hidden = true), 3500);
    }
    dismiss() {
        this.music?.cancelSheet();
        this.tools.cleanup();
        this.sheet.hidden = true;
        this.friendEdit = null;
        this.sheet.innerHTML = '';
    }
    prompt(kind, arg = '', parent = null) {
        const title = parent
            ? '回复 ' + esc(parent.from)
            : { new: '添加联系人', publish: '发表朋友圈', comment: '评论' }[kind];
        this.replyComment = parent?.id;
        this.sheet.hidden = false;
        this.sheet.innerHTML = `<div><header>${btn('cancel', '取消', '取消')}<strong>${title}</strong>${btn('submit', '完成', '完成', kind)}</header>
         <textarea id="entry" maxlength="${kind === 'new' ? 40 : 1000}" placeholder="${kind === 'new' ? '请输入剧情中的姓名' : '说点什么…'}"></textarea></div>`;
        this.post = arg;
    }
    contactAction(who) {
        const p = this.p;
        if (p.needsVerification(who)) this.go('newFriends');
        else {
            const state = p.relation(who);
            if (!state) return false;
            if (state.blocked || state.deleted)
                manageFriendSheet(this, state.blocked ? 'unblock' : 'restore', who);
            else this.go('chat', who);
        }
        return true;
    }
    submit(kind) {
        const p = this.p,
            value = this.$('#entry').value.trim();
        if (!value) return this.tip('请先输入内容');
        if (kind === 'new') {
            if (this.contactAction(actor(value))) return;
            const name = p.addContact(value);
            if (!name) return this.tip('请输入其他角色的姓名');
            this.go('chat', name);
        } else {
            const post = p.timeline.stream.find((e) => e.id === this.post);
            if (kind === 'comment' && !post) return this.tip('这条动态已不在当前剧情');
            if (!p.social(kind === 'publish' ? 'moment' : 'comment', value, post, this.replyComment))
                return this.tip('请先等对方回复');
            this.dismiss();
            this.paint(kind === 'comment');
        }
    }
    alert(e) {
        if (!this.device.hidden && this.route === 'chat' && e.from === this.who && e.kind === 'msg') return;
        const active = this.activeStory;
        if (e.kind === 'msg' && active?.route === 'chat' && active.who === e.from && active.readingWeChat) return;
        if (!this.device.hidden && this.route === 'groupThread' && e.channel === '微信群' && e.title === this.group) return;
        if (e.silent || (e.id && this.p.read.has(e.id))) return;
        // A closed phone keeps its last route. Only a visible lock screen or
        // desktop already shows these notifications inside the phone.
        if (!this.device.hidden && (this.route === 'lock' || this.route === 'home')) return;
        const group =
            (e.channel === '微信群' ? 'group:' + e.title : e.channel) ||
            e.app ||
            (e.kind === 'msg' ? 'chat:' + e.from : e.kind === 'friendRequest' ? 'friends' : 'moments');
        this.noticeGroups.delete(group);
        this.noticeGroups.set(group, e.id);
        this.displayNotice(e);
    }
    displayNotice(e) {
        if (this.device.hidden) this.syncViewport();
        this.$('.notices').innerHTML =
            btn('openEvent', '查看新消息', banner(e, this.p), e.id, 'alert') +
            btn('ignore', '忽略通知', icon('X', 15), '', 'ignore');
        clearTimeout(this.noticeTimer);
        // One banner per app or chat. A burst of messages must not swallow
        // other notifications from the same floor.
        this.noticeTimer = setTimeout(
            () => {
                for (const [key, id] of this.noticeGroups) if (id === e.id) this.noticeGroups.delete(key);
                if (this.p.prefs.auto)
                    for (const id of this.noticeGroups.values()) {
                        const next = this.p.timeline.stream.find(
                            (item) => item.id === id && item.owner === this.p.owner,
                        );
                        if (next && this.p.visibleNotice(next) && !this.p.read.has(id) && !this.p.profile(next.from).muted)
                            return this.displayNotice(next);
                    }
                this.silence();
            },
            this.noticeGroups.size > 1 ? 3000 : 6000,
        );
    }
    silence() {
        clearTimeout(this.noticeTimer);
        this.noticeGroups.clear();
        this.$('.notices').innerHTML = '';
    }
    syncSheet(type, arg) {
        if (this.friendEdit && (this.friendEdit.at !== this.p.timeline.last ||
            (type === 'wechat' && arg === this.friendEdit.who))) return this.dismiss();
        const request = this.sheet.querySelector('[data-act="acceptFriend"]')?.dataset.arg;
        if (request && ![...this.p.timeline.friends.values()].some((e) => e.id === request && !e.accepted))
            return this.dismiss();
        const open = this.sheet.querySelector('.film')?.dataset.photoId;
        if (!open) return;
        const item = this.tools.photoItem(open);
        if (!item) return this.dismiss();
        if (type === 'studio' && (open === arg || item.photoId === arg)) this.tools.viewMedia(open, false);
    }
    selectStory(view) {
        if (this.activeStory === view) return;
        this.activeStory?.stopReading();
        this.activeStory = view;
    }
    syncChatRoute() {
        if (this.route !== 'chat') return false;
        const p = this.p;
        if (p.needsVerification(this.who)) this.go('newFriends', '', true);
        else if (!p.contacts(true).includes(this.who)) this.go('list');
        else if (this.$('#draft') && p.guest) this.go('home');
        else return false;
        return true;
    }
    notify(type, arg) {
        const p = this.p;
        switch (type) {
            case 'reset':
                this.selectStory(null);
                this.lastSceneId = null;
                this.music.reset();
                this.readerId = '';
                this.readerList = false;
                this.tools.cloudVoice.reset();
                this.momentName = '';
                this.channel = this.group = this.inboxId = this.smsWho = this.callId = '';
                this.dismiss();
                this.silence();
                this.stack = [];
                this.floating.resetStories();
                this.who = '';
                this.route = 'home';
                this.tools.reset();
                if (type === 'reset') {
                    this.device.hidden = true;
                    this.floating.close();
                    this.resumeChat = '';
                    this.stopClock();
                    this.host.removeAttribute('data-open');
                    this.$('.toast').hidden = true;
                }
                return this.paint();
            case 'inbox':
                this.updateLauncher();
                if (['inbox', 'groupThread', 'list', 'people'].includes(this.route)) this.paint(true);
                return;
            case 'tip':
                if (this.activeStory?.host.isConnected && !this.activeStory.offscreen)
                    return this.activeStory.tip(arg);
                return this.tip(arg);
            case 'incoming':
                return this.alert(arg);
            case 'sync': {
                this.inline.sync();
                if (this.readerId && !p.timeline.currentIds.has(this.readerId)) {
                    this.readerId = '';
                    this.readerList = false;
                }
                this.floating.updateStories(arg);
                this.music.player.sync();
                const notice = this.$('.notices .alert')?.dataset.arg;
                if (notice && !p.unbox().some((e) => e.id === notice)) this.silence();
                this.syncSheet(type, arg);
                if (this.route === 'characterScreen' && ![...p.timeline.characterPages.values()].flat()
                    .some((s) => s.id === this.screenId)) return this.back();
                if (this.route === 'inboxItem' && !p.timeline.screens.some(
                    (e) => e.id === this.inboxId && e.channel === this.channel && e.owner === p.owner,
                )) {
                    if (this.stack.at(-1) === 'inbox') this.stack.pop();
                    return this.go('inbox', this.channel, true);
                }
                if (this.syncChatRoute()) return;
                return this.paint(true);
            }
            case 'scene':
                this.floating.updateStories(p.ctx().chat.length - 1);
                if (this.activeStory?.route === 'chat' && this.activeStory.scene) return;
                if (this.device.hidden || this.route !== 'chat') this.tip('正文有了新回应');
                return;
            case 'answered': {
                const v = this.activeStory;
                if (arg.hasReply && v?.route === 'chat' && v.who === arg.who && v.readingWeChat) {
                    p.seen(p.history(arg.who));
                    return this.updateLauncher();
                }
                if (arg.hasReply && p.prefs.auto && !p.profile(arg.who).muted) this.alert(arg.last);
                return;
            }
            case 'studio':
                if (!this.device.hidden) {
                    this.paint(true);
                    this.syncSheet(type, arg);
                }
                return;
            case 'stickers':
                if (this.panel === 'custom' || this.panel === 'pack') this.paint(true);
                return;
            case 'stage':
            case 'attachment':
            case 'draft':
                if (this.route === 'list' && !this.device.hidden) {
                    if (this.offscreen) this.dirty = true;
                    else syncThreadPreview(this, arg);
                } else if (this.route === 'chat' && this.who === arg) {
                    if (type === 'stage') {
                        this.cursor = undefined;
                        this.panel = '';
                    }
                    if (this.offscreen) this.dirty = true;
                    else this.paint(type === 'draft', true);
                }
                return;
            case 'wechat':
                if (arg) {
                    this.music.player.sync();
                    if (this.resumeChat === arg && !p.contacts(true).includes(arg)) this.resumeChat = '';
                    const notice = this.$('.notices .alert')?.dataset.arg;
                    if (notice && !p.unbox().some((e) => e.id === notice)) this.silence();
                    if (this.syncChatRoute()) return;
                }
                if (!this.sheet.hidden) this.syncSheet(type, arg);
                this.paint(true);
                return;
            case 'busy':
                if (!this.activeStory?.position.chat) this.inline.hold();
                return this.paint(true);
            case 'idle':
                return this.paint(true);
            default:
                this.paint(true);
        }
    }
    act(action, arg, b) {
        if (!this.story) this.selectStory(null);
        if (action.startsWith('tts-') || action === 'sites-save') return;
        if (action.startsWith('m-')) return this.music.act(action, arg);
        if (/^(?:w-|groupSend|groupRemove)/.test(action)) return;
        if (action === 'friend-confirm') return confirmFriendEdit(this, arg, b);
        if (action.startsWith('friend-')) return manageFriendSheet(this, action.slice(7), arg);
        if (this.tools.act(action, arg, b)) return;
        const p = this.p;
        switch (action) {
            case 'readerItem':
                this.readerId = arg;
                this.readerList = true;
                return this.paint();
            case 'voice-answer':
            case 'voice-decline':
            case 'voice-end':
                if (this.route !== 'voiceCall' || !this.page.contains(b) ||
                    (this.callId || this.story?.scene.id) !== arg) return;
                if (p.pending || p.generating || p.writing) return this.tip('请等本轮生成结束');
                if (!p.answerCall(arg, action.slice(6))) {
                    this.paint(true);
                    this.tip('通话状态已变化');
                }
                return;
            case 'verifyFriend':
                return verifyFriend(this, arg);
            case 'acceptFriend': {
                if (this.route !== 'newFriends' || !this.sheet.contains(b)) return;
                if (p.pending || p.generating || p.writing) return this.tip('请等本次生成结束再通过验证');
                const who = p.acceptFriend(arg);
                this.dismiss();
                if (!who) {
                    this.paint();
                    return this.tip('好友申请已变化，请重新查看');
                }
                this.silence();
                this.go('chat', who, true);
                break;
            }
            case 'resetPhone': {
                if (this.route !== 'me' || !p.current() || !p.enabled || p.guest) return;
                if (p.pending || p.writing || p.generating) return this.tip('请等本次生成结束再重置');
                const c = p.ctx();
                const label = c.chatId || c.getCurrentChatId?.();
                this.tools.sheet(
                    '重置当前小手机',
                    '<div class="reset-phone"><b>' + esc(c.groupId == null ? p.main : '当前群聊') +
                        '</b><small>' + esc(label) + '</small>' +
                        '<p>清空这段聊天中所有人设的微信、联系人设置、草稿、收藏、朋友圈、钱包、订单和其他应用记录。旧楼层里的手机消息也不会重新导入。</p>' +
                        '<p>保留酒馆正文、其他聊天、插件设置、提示词和表情包。已上传的文件仍在酒馆服务器上。</p>' +
                        '<label><input type="checkbox" id="reset-understood">我知道清空后无法恢复</label>' +
                        '<div>' + btn('cancel', '取消', '取消') +
                        btn('confirmReset', '清空并重启', '清空并重启', String(p.serial)) + '</div></div>',
                );
                const submit = this.$('[data-act="confirmReset"]');
                submit.disabled = true;
                this.$('#reset-understood').onchange = (e) => (submit.disabled = !e.target.checked);
                break;
            }
            case 'confirmReset':
                if (this.route !== 'me' || !this.$('#reset-understood')?.checked || !this.sheet.contains(b)) return;
                if (!p.restart(Number(arg))) {
                    this.dismiss();
                    return this.tip('聊天已切换或正在生成，未清空记录');
                }
                this.show('home');
                this.tip('当前小手机已重置');
                break;
            case 'phoneLayout':
                (this.ui || this).floating.settings(this);
                break;
            case 'open':
                if (this.dragged) break;
                this.restLauncher();
                return this.inline.active ? this.closePhone() : this.show();
            case 'story':
                return this.floating.readStories();
            case 'close':
                this.closePhone();
                break;
            case 'toggleNotices':
                if (this.route !== 'lock') return;
                this.noticesExpanded = !this.noticesExpanded;
                this.paint();
                break;
            case 'unlock':
                if (this.route === 'lock') this.go('home');
                break;
            case 'home':
                if (this.route === 'home') this.closePhone();
                else this.go('home');
                break;
            case 'back':
                this.back();
                break;
            case 'cancel':
                this.dismiss();
                break;
            case 'new':
            case 'publish':
            case 'comment':
                this.prompt(action, arg);
                break;
            case 'replyMoment': {
                const parent = p.timeline.stream.find(
                    (e) => e.id === arg && e.kind === 'comment' && e.owner === p.owner,
                );
                if (parent && !p.guest) this.prompt('comment', parent.post, parent);
                break;
            }
            case 'submit':
                this.submit(arg);
                break;
            case 'ignore':
                this.silence();
                break;
            case 'openEvent': {
                const e = p.timeline.stream.find((x) => x.id === arg);
                this.silence();
                if (!e) break;
                if (e.owner !== p.owner) break;
                this.openDevice();
                if (e.kind === 'friendRequest') {
                    this.stack = ['people'];
                    this.go('newFriends', '', true);
                    if (!e.accepted) verifyFriend(this, arg);
                    break;
                }
                if (e.kind === 'record') {
                    if (e.callState === 'ringing' || e.callState === 'connected') {
                        this.stack = ['home'];
                        this.go('voiceCall', e.id, true);
                        break;
                    }
                    if (isWeChatPay(e)) {
                        this.stack = ['list'];
                        this.go('wechatPay', '', true);
                        break;
                    }
                    if (e.channel === '微信群') {
                        this.stack = ['list'];
                        this.go('groupThread', e.title, true);
                        break;
                    }
                    if (isInbox(e.channel)) {
                        this.channel = e.channel;
                        this.stack = isDiscussion(e.channel) ? ['home'] : ['home', 'inbox'];
                        this.go('inboxItem', e.id, true);
                        break;
                    }
                    if (e.channel === '短信') {
                        this.stack = ['home', 'sms'];
                        this.go('smsThread', smsPeer(e), true);
                        break;
                    }
                    this.stack = ['home'];
                    this.go('records', e.channel, true);
                    Array.from(this.root.querySelectorAll('[data-record]'))
                        .find((el) => el.dataset.record === e.id)
                        ?.scrollIntoView({ block: 'nearest' });
                    break;
                }
                if (isApp(e.app)) {
                    this.stack = ['home'];
                    this.go(e.app, e.reaction ? e.post : e.id, true);
                    break;
                }
                this.stack = ['list'];
                this.go(e.kind === 'msg' ? 'chat' : 'moments', e.from, true);
                if (e.post)
                    Array.from(this.root.querySelectorAll('[data-moment]'))
                        .find((x) => x.dataset.moment === e.post)
                        ?.scrollIntoView({ block: 'nearest' });
                break;
            }
            case 'send': {
                const text = this.$('#draft').value;
                if (text.trim()) p.stage(this.who, text);
                else p.send(this.who);
                break;
            }
            case 'emoji': {
                const el = this.$('#draft');
                const ix = this.cursor ?? el.value.length;
                el.setRangeText(arg, Math.min(ix, el.value.length), Math.min(ix, el.value.length), 'end');
                el.value = el.value.slice(0, 1200);
                this.cursor = Math.min(ix + arg.length, el.value.length);
                this.input(el);
                break;
            }
            case 'like': {
                const post = p.timeline.stream.find((e) => e.id === arg);
                if (post && p.social('like', '', post)) this.paint(true);
                else this.tip('请先等对方回复');
                break;
            }
            case 'toggle':
                if (arg === 'muted' || arg === 'pin') {
                    const profile = p.profile(this.who, true);
                    profile[arg] = !profile[arg];
                    p.save();
                    this.paint(true);
                    break;
                }
                if (arg === 'on') {
                    this.route = 'settings';
                    if (p.enabled && !p.pending) (this.ui || this).music.reset();
                    p.enable(!p.enabled);
                } else {
                    p.setup({ [arg]: !p.prefs[arg] });
                    this.paint(true);
                }
                break;
            default:
                this.go(action, arg);
        }
    }
}
