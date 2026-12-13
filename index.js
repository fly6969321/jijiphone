import { Phone } from './phone.js';
import { Interface } from './ui.js';
import { chick } from './art.js';

export function connect(getContext, css, worldInfo) {
    const c = getContext();
    const p = new Phone(getContext);
    p.worldInfo = worldInfo;
    const ui = new Interface(p, css);
    p.notify = (type, arg) => ui.notify(type, arg);
    globalThis.jijiIPhoneIntercept = (messages, size, _abort, type) => p.intercept(messages, size, type);
    const types = c.eventTypes || c.event_types;
    const on = (event, fn) => {
        if (types[event]) c.eventSource.on(types[event], fn);
    };
    on('CHAT_CHANGED', () => p.attach());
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
    on('CHARACTER_MESSAGE_RENDERED', () => ui.clock());
    on('MESSAGE_RECEIVED', (i) => p.sync(Number(i), true));
    for (const name of [
        'MESSAGE_EDITED',
        'MESSAGE_UPDATED',
        'MESSAGE_SWIPED',
        'MESSAGE_DELETED',
        'MESSAGE_SWIPE_DELETED',
        'MESSAGE_SENT',
    ]) {
        on(name, () => p.sync());
    }
    on('GENERATION_STARTED', (type, opts, dry) => {
        if (dry) return;
        p.storyRound = null;
        p.clearPrompt();
        if (p.pending && type !== 'quiet') p.pending.outdated = true;
        if (p.pending && type === 'quiet')
            p.pending.otherRequest = Boolean(opts?.quiet_prompt && opts.quiet_prompt !== p.pending.prompt);
        p.generating = getContext().onlineStatus !== 'no_connection';
    });
    for (const name of ['GENERATION_STOPPED', 'GENERATION_ENDED'])
        on(name, () => {
            p.generating = false;
            // In streaming mode GENERATION_ENDED can precede MESSAGE_RECEIVED.
            // Keep the snapshot until receipt, an explicit stop or the next generation.
            if (name === 'GENERATION_STOPPED') p.storyRound = null;
            p.clearPrompt();
        });
    const menu = () => {
        const parent = document.querySelector('#extensions_settings2, #extensions_settings');
        if (!parent || document.getElementById('jiji-iphone-entry')) return;
        const entry = document.createElement('div');
        entry.id = 'jiji-iphone-entry';
        entry.className = 'extension_container';
        entry.innerHTML =
            '<div class="inline-drawer"><div class="inline-drawer-toggle inline-drawer-header"><b style="display:flex;align-items:center;gap:7px"><span style="display:inline-flex;width:24px;height:24px">' +
            chick +
            '</span>叽叽iPhone</b><div class="inline-drawer-icon fa-solid fa-circle-chevron-down down"></div></div><div class="inline-drawer-content"><div class="flex-container"><button type="button" class="menu_button interactable" data-page="home">打开手机</button><button type="button" class="menu_button interactable" data-page="settings">手机设置</button></div><small>点击悬浮小鸡也能打开手机。按住可拖动。</small></div></div>';
        entry.addEventListener('click', (event) => {
            const b = event.target.closest('button[data-page]');
            if (b) ui.show(b.dataset.page);
        });
        parent.appendChild(entry);
    };
    on('APP_READY', () => {
        menu();
        if (!p.current() || !p.ready) p.attach();
    });
    menu();
    return { p, ui };
}

if (globalThis.SillyTavern?.getContext && !document.getElementById('jiji-iphone-host')) {
    const response = await fetch(new URL('./phone.css', import.meta.url));
    if (!response.ok) throw Error('叽叽iPhone 样式加载失败');
    // Keep live bindings: selecting a different book must affect the next request.
    const wi = await import('/scripts/world-info.js').catch(() => ({ unavailable: true }));
    connect(() => SillyTavern.getContext(), await response.text(), wi);
}
