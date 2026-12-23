import { keyOf } from './engine.js';
import { Phone } from './phone.js';
import { markRenderedScreens } from './story-screens.js';
import { storyScenes } from './story-scenes.js';
import { Interface } from './ui.js';
import { chick, phoneVersion } from './art.js';

export function connect(getContext, css, worldInfo) {
    const c = getContext();
    const p = new Phone(getContext);
    p.worldInfo = worldInfo;
    const ui = new Interface(p, css);
    const scenes = storyScenes(p, css, ui);
    p.notify = (type, arg) => {
        if (type === 'reset' || type === 'redraw') markRenderedScreens(p);
        if (['reset', 'redraw', 'sync', 'studio', 'stage', 'attachment', 'draft', 'stickers',
            'busy', 'idle', 'wechat', 'inbox'].includes(type)) scenes(type, arg);
        ui.notify(type, arg);
    };
    markRenderedScreens(p);
    scenes();
    globalThis.jijiIPhoneIntercept = (messages, size, _abort, type) => p.intercept(messages, size, type);
    const types = c.eventTypes || c.event_types;
    const on = (event, fn) => {
        if (types[event]) c.eventSource.on(types[event], fn);
    };
    on('CHAT_CHANGED', () => p.attach());
    on('MORE_MESSAGES_LOADED', () => {
        // Some hosts prepend rows to the actual transcript when scrolling up.
        // Rebuild the conversation as well as its visible paragraph anchors.
        const rows = getContext().chat;
        if (p.current() && Array.isArray(rows) &&
            (rows.length !== p.timeline.floors.length || (rows.length && keyOf(rows[0]) !== p.timeline.floors[0])))
            p.sync();
        markRenderedScreens(p);
        scenes();
    });
    on('PERSONA_CHANGED', () => p.attach());
    if (globalThis.SillyTavern?.getContext) {
        import('/script.js')
            .then((host) => {
                p.getPromptTokens = host.getMaxPromptTokens ?? host.getMaxContextSize;
            })
            .catch(() => {
                /* Use context.maxContext on older hosts. */
            });
        import('/scripts/openai.js')
            .then((host) => {
                p.canSendImage = host.isImageInliningSupported;
            })
            .catch(() => {
                /* The vision hint still explains the requirement on older hosts. */
            });
        import('/scripts/personas.js')
            .then((persona) => {
                p.persona = persona;
                ui.paint(true);
            })
            .catch(() => {
                /* Older hosts can still use an uploaded image. */
            });
    }
    const syncFinal = (index) => {
        const m = getContext().chat?.[index];
        if (m && !m.is_user && !m.is_system && m.mes?.trim() && m.mes.trim() !== '...' &&
            p.current() && p.timeline.floors[index] !== keyOf(m)) p.sync(index, true);
    };
    on('CHARACTER_MESSAGE_RENDERED', (i) => {
        if (!p.generating) syncFinal(Number(i));
        markRenderedScreens(p, Number(i));
        scenes();
        if (ui.inline.index === Number(i)) ui.inline.sync();
        ui.clock();
        // Some hosts send MESSAGE_RECEIVED before the final prose is available.
        ui.floating.refreshStoryBar(Number(i));
    });
    on('MESSAGE_RECEIVED', (i) => {
        markRenderedScreens(p, Number(i));
        p.sync(Number(i), true);
    });
    for (const name of [
        'MESSAGE_EDITED',
        'MESSAGE_UPDATED',
        'MESSAGE_SWIPED',
        'MESSAGE_DELETED',
        'MESSAGE_SWIPE_DELETED',
        'MESSAGE_SENT',
    ]) {
        on(name, (i) => {
            if (name === 'MESSAGE_SENT') p.commitTogether(Number(i));
            if (['MESSAGE_EDITED', 'MESSAGE_UPDATED', 'MESSAGE_SWIPED'].includes(name))
                markRenderedScreens(p, Number(i));
            p.sync();
        });
    }
    on('GENERATION_STARTED', (type, opts, dry) => {
        if (dry) return;
        p.prepareStoryBatch(type, opts, document.getElementById('send_textarea')?.value);
        if (type !== 'quiet') {
            ui.inline.hold();
            ui.activeStory?.holdPosition();
        }
        p.storyRound = null;
        p.clearPrompt();
        if (p.pending && type !== 'quiet') p.pending.outdated = true;
        if (p.pending && type === 'quiet')
            p.pending.otherRequest = !p.pending.prompt || opts?.quiet_prompt !== p.pending.prompt;
        p.generating = getContext().onlineStatus !== 'no_connection';
    });
    for (const name of ['GENERATION_STOPPED', 'GENERATION_ENDED'])
        on(name, () => {
            p.generating = false;
            p.storyBatch = null;
            // In streaming mode GENERATION_ENDED can precede MESSAGE_RECEIVED.
            // Keep the snapshot until receipt, an explicit stop or the next generation.
            if (name === 'GENERATION_STOPPED') p.storyRound = null;
            p.clearPrompt();
            if (name === 'GENERATION_ENDED') {
                syncFinal(getContext().chat?.length - 1);
                scenes();
                ui.floating.refreshStoryBar();
            }
        });
    const menu = () => {
        const parent = document.getElementById('extensions_settings2') || document.getElementById('extensions_settings');
        if (!parent || document.getElementById('jiji-iphone-entry')) return;
        const entry = document.createElement('div');
        entry.id = 'jiji-iphone-entry';
        entry.className = 'extension_settings guji-entry';
        entry.innerHTML = `
            <div class="inline-drawer">
                <div class="inline-drawer-toggle inline-drawer-header">
                    <b role="button" tabindex="0" aria-controls="jiji-iphone-host">
                        <span class="guji-phone-mark">${chick}</span>咕叽Phone <small>v${phoneVersion}</small>
                    </b>
                    <div class="inline-drawer-icon fa-solid fa-circle-chevron-down down" role="button" tabindex="0" aria-label="手机快捷设置">
                        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 6 6 6-6 6"/></svg>
                    </div>
                </div>
                <div class="inline-drawer-content">
                    <div class="flex-container">
                        <button type="button" class="menu_button interactable" data-page="home">打开手机</button>
                        <button type="button" class="menu_button interactable" data-page="settings">手机设置</button>
                    </div>
                    <small>点击悬浮小鸡也能打开手机。按住可拖动。</small>
                </div>
            </div>`;
        const header = entry.querySelector('.inline-drawer-header');
        header.addEventListener('click', (event) => {
            if (event.target.closest('.inline-drawer-icon')) return;
            event.stopPropagation();
            ui.show('home');
        });
        header.addEventListener('keydown', (event) => {
            if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault();
                event.target.click();
            }
        });
        entry.addEventListener('click', (event) => {
            const b = event.target.closest('button[data-page]');
            if (b) ui.show(b.dataset.page);
        });
        parent.insertBefore(entry, parent.querySelector(':scope > .guji-entry'));
    };
    on('APP_READY', () => {
        menu();
        scenes();
        if (!p.current() || !p.ready) p.attach();
    });
    menu();
    return { p, ui };
}

if (globalThis.SillyTavern?.getContext && !document.getElementById('jiji-iphone-host')) {
    const response = await fetch(new URL('./phone.css?v=' + phoneVersion, import.meta.url));
    if (!response.ok) throw Error('咕叽Phone 样式加载失败');
    // Keep live bindings: selecting a different book must affect the next request.
    const wi = await import('/scripts/world-info.js').catch(() => ({ unavailable: true }));
    connect(() => SillyTavern.getContext(), await response.text(), wi);
}
