import { StoryChat } from './story-chat.js';
import { scenePage, status } from './views.js';
import { zoomPicture } from './reader.js';
import { skipSceneNode } from './story-placement.js';
import { compactWidth, heights, sizeOf } from './embedded-phone.js';
import { icon } from './art.js';

const cues = {
    微博热搜: /热搜|热榜|话题榜|热度榜/,
    微信私聊: /微信(?:里|上|对话|聊天|消息|私聊|弹出|响起)|(?:点开|打开|收到|发来|回复|发了|弹出|跳出|打开了|点开了).{0,12}(?:微信|消息|聊天框|对话框)|(?:私聊|微信提示音|消息提示|按下发送|消息气泡|聊天窗口)/,
    朋友圈: /朋友圈|发圈|友圈|刷圈|点赞|留言|评论/,
    好友申请: /申请|添加|验证|好友/,
    音乐: /听歌|音乐|播放|耳机|网易云/,
    微信群: /微信群|群聊|群里|群消息|群通知|群友|群主|工作群|同学群|班级群|家庭群|群内|群中/,
    邮件: /邮件|邮箱|来信|收件箱/,
    论坛: /论坛|贴吧|帖子/,
    豆瓣小组: /豆瓣|小组帖子/,
    屏幕记录: /手机|屏幕|亮屏|锁屏|界面/,
    微博: /微博|博文|超话/,
    小红书: /小红书|笔记|小红薯/,
    美团: /美团|外卖|餐品|骑手|配送|点餐/,
    淘宝: /淘宝|收货|购物|商品|快递|物流/,
    短信: /短信|短消息|信息箱|信息(?:应用|软件|收件箱|界面|App)|iMessage/,
    电话: /来电|电话|通话|响铃/,
};
const compact = (s = '') => s.replace(/[\s*_\x60“”「」]/gu, '');
const block = 'p,div,article,section,main,li,blockquote,content,正文,h1,h2,h3,h4';

// Keep the actual insertion point, including <br> or a newline inside a
// styled paragraph. The transcript and the rendered prose remain unmodified.
export function paragraphs(body) {
    const lines = [];
    let text = '';
    const flush = (after, offset) => {
        if (text.trim()) lines.push({ text: compact(text), after, offset });
        text = '';
    };
    function scan(node) {
        for (const child of node.childNodes) {
            if (child.nodeType === 3) {
                let start = 0;
                for (const m of child.data.matchAll(/\n/g)) {
                    text += child.data.slice(start, m.index);
                    start = m.index + 1;
                    flush(child, start);
                }
                text += child.data.slice(start);
            } else if (child.nodeType === 1) {
                if (child.hasAttribute('data-jiji-scene')) continue;
                if (child.matches('br,hr')) flush(child);
                else if (skipSceneNode(child)) flush(child.previousSibling);
                else if (child.matches(block)) {
                    flush(child.previousSibling);
                    scan(child);
                    flush(child);
                } else scan(child);
            }
        }
    }
    scan(body);
    flush(body.lastChild);
    return lines.filter((l) => l.after);
}

export function sceneLine(lines, event, used) {
    const type = event.kind === 'trend' ? '微博热搜' :
        ({ weibo: '微博', xhs: '小红书', food: '美团', shop: '淘宝' })[event.app] || event.channel;
    const anchor = compact(event.anchor);
    const title = compact(event.title);
    const cue = Object.hasOwn(cues, type) ? cues[type] : null;
    const targets = lines.filter(({ text }) => text && !/打算|准备|要不要|想要|回忆|假如|还没|并未|没有打开/.test(text));
    const exact = anchor && (lines.find((line) => !used.has(line) && line.text.includes(anchor)) ||
        lines.find((line) => line.text.includes(anchor)));
    if (exact) return exact;
    const matches = (fn) => targets.find((l) => !used.has(l) && fn(l.text)) || targets.find((l) => fn(l.text));
    if (type === '微信私聊') {
        const marker = event.format === 'red' ? /红包/ : /转账|收款|(?:收下|退回)了?(?:这|那)笔/;
        const privateLine = (s) => !cues.微信群.test(s) && !/朋友圈|短信|邮件|热搜|微博|小红书/.test(s);
        const find = (re) => matches((s) => privateLine(s) && re.test(s));
        const where = event.format && find(marker) ||
            event.friend && find(/好友(?:申请|验证)?(?:已)?通过|加上了?.{0,10}微信|通过了?.{0,12}好友/) ||
            find(cue) || find(/锁屏|震动|振动|手机.{0,15}(?:亮|响)|(?:敲下|发出).{0,6}(?:一|两|几)行字/);
        if (where) return where;
    }
    return (title.length > 1 && matches((s) => s.includes(title))) ||
        (cue ? matches((s) => cue.test(s)) : type && matches((s) => s.includes(type))) ||
        matches((s) => /(?:点开|打开|翻看|看向|划开|滑开|亮起|低头看|弹出).{0,12}(?:手机|屏幕|消息|界面)|(?:手机|屏幕).{0,10}(?:亮起|弹出|显示|震动)/.test(s)) ||
        targets.at(-1) || lines.at(-1);
}

function phone(p, scene, style, folded, onFold) {
    const host = document.createElement('span');
    host.dataset.jijiScene = scene.id;
    host.dataset.compact = '';
    host.style.setProperty('--scene-height', heights[sizeOf(p.prefs)] + 'px');
    host.style.setProperty('--scene-width', compactWidth + 'px');
    const root = host.attachShadow({ mode: 'open' });
    const interactive = scene.who || scene.route;
    const route = scene.route || (scene.who ? 'chat' : 'storyScreen');
    root.innerHTML = '<dialog open class="device" data-route="' + route + '" aria-label="剧情中的手机画面">' +
        '<div class="screen">' + status() + '<div class="page">' + (interactive ? '' : scenePage(p, scene)) +
        '</div><div class="indicator"><i></i></div>' +
        (interactive ? '<div class="sheet" hidden></div><div class="toast" hidden role="status"></div>' : '') +
        '</div></dialog><button type="button" class="scene-resume" hidden>' +
        icon('Smartphone', 17) + '<span></span>' + icon('ChevronRight', 16) + '</button>';
    if (typeof style === 'string') {
        const css = document.createElement('style');
        css.textContent = style;
        root.prepend(css);
    } else root.adoptedStyleSheets = [style];
    const get = (selector) => root.querySelector(selector);
    const device = get('.device');
    const resume = get('.scene-resume');
    const label = scene.who || scene.event.channel || scene.event.title || '手机';
    resume.querySelector('span').textContent = '展开手机 · ' + label;
    const zoom = get('.phone-zoom');
    zoom.hidden = false;
    get('[data-clock]').textContent = scene.event.time || p.time();
    get('[data-act="back"]')?.replaceWith(document.createElement('span'));
    if (!interactive) root.addEventListener('click', (event) => zoomPicture(event.target));
    const resize = (large) => {
        const main = get('main'), top = main?.scrollTop;
        if (device.open) device.close();
        host.toggleAttribute('data-enlarged', large);
        host.toggleAttribute('data-compact', !large);
        zoom.setAttribute('aria-label', large ? '缩回正文' : '放大手机');
        if (large) device.showModal();
        else device.open = true;
        if (main) main.scrollTop = top;
    };
    zoom.onclick = () => resize(!host.hasAttribute('data-enlarged'));
    device.oncancel = (e) => {
        e.preventDefault();
        resize(false);
    };
    function fold(value) {
        if (host.hasAttribute('data-enlarged')) resize(false);
        host.toggleAttribute('data-folded', value);
        device.hidden = value;
        resume.hidden = !value;
    }
    if (folded) fold(true);
    get('.island').onclick = (e) => {
        e.stopPropagation();
        fold(true);
        onFold(true);
    };
    resume.onclick = () => {
        fold(false);
        onFold(false);
    };
    for (const name of ['click', 'dblclick', 'pointerdown', 'touchstart', 'input', 'change', 'paste'])
        host.addEventListener(name, (event) => event.stopPropagation());
    return host;
}

// One shared phone stylesheet, independent screens. Never move the floating
// phone or change its open thread, draft, stack or scroll position.
export function storyScenes(p, css, ui) {
    let frame, style, observed, refresh = false;
    // A long transcript can contain dozens of private conversations. Only
    // mount their composers and load message images near the viewport.
    const chats = new Map(), pending = new Map(), states = new Map();
    let lastFold, serial = p.serial;
    ui.resumeStory = () => {
        const target = lastFold;
        lastFold = null;
        if (!target || !p.current() || serial !== p.serial || target.floor !== p.ctx().chat.length) return false;
        const card = Array.from(document.querySelectorAll('#chat [data-jiji-scene][data-folded]'))
            .find((el) => el.dataset.jijiScene === target.id);
        if (!card?.shadowRoot) return false;
        card.shadowRoot.querySelector('.scene-resume').click();
        card.scrollIntoView({ block: 'nearest', behavior: 'instant' });
        return true;
    };
    ui.root.addEventListener('pointerdown', () => { ui.activeStory = null; }, true);
    ui.updateStoryMusic = (progress = false) => {
        for (const v of chats.values()) {
            if (v.device.hidden || (v.route !== 'music' && (progress || v.route !== 'chat'))) continue;
            if (v.offscreen) v.dirty = true;
            else if (v.route === 'music') progress ? v.music.progress() : v.paint(true);
            else ui.music.updateBanner(v);
        }
    };
    function mount(card) {
        const scene = pending.get(card);
        if (!scene || !card.isConnected || card.hasAttribute('data-folded')) return;
        pending.delete(card);
        const v = new StoryChat(ui, card, scene, states.get(scene.id));
        states.delete(scene.id);
        chats.set(card, v);
        v.paint();
    }
    const viewport = typeof IntersectionObserver === 'undefined' ? null : new IntersectionObserver((entries) => {
        for (const { target, isIntersecting } of entries) {
            if (isIntersecting) mount(target);
            const v = chats.get(target);
            if (!v) continue;
            v.offscreen = !isIntersecting;
            if (isIntersecting && v.dirty) {
                v.dirty = false;
                v.paint(true);
            }
        }
    }, { rootMargin: '520px 0px' });
    const schedule = (type, arg) => {
        if (type === 'busy' && arg && !p.pending?.music && ui.activeStory?.who === arg)
            ui.activeStory.story.live = true;
        if (type === 'studio' || type === 'sync' || type === 'wechat')
            for (const v of chats.values()) if (!v.sheet.hidden) v.syncSheet(type, arg);
        if (type === 'stickers') {
            // Picker buttons use the current library index. Update open
            // pickers immediately so a deletion never selects a neighbour.
            for (const v of chats.values()) if (v.panel === 'custom' || v.panel === 'pack') v.paint(true);
            return;
        }
        if (type === 'stage' || type === 'attachment' || type === 'draft') {
            for (const v of chats.values()) {
                if (v.route !== 'chat' || v.who !== arg) continue;
                if (type === 'stage') {
                    v.panel = '';
                    v.cursor = undefined;
                }
                if (v.offscreen) v.dirty = true;
                else v.paint(type === 'draft', true);
            }
            return;
        }
        if (type) refresh = true;
        if (!frame) frame = requestAnimationFrame(update);
    };
    ui.draftChanged = (source) => {
        const text = p.draft(source.who).text;
        const mirror = (v) => {
            if (v === source || v.who !== source.who || v.device.hidden) return;
            const input = v.$('#draft');
            if (input && input.value !== text) {
                input.value = text;
                v.compose(input);
            }
        };
        mirror(ui);
        for (const v of chats.values()) mirror(v);
    };
    // A theme can replace the rendered paragraph after the host's render
    // event. Only observe the transcript, never the shadow DOM or inputs.
    const observer = new MutationObserver((records) => {
        if (p.generating) return;
        if (records.some((r) => r.target.closest?.('.mes_text') ||
            [...r.addedNodes, ...r.removedNodes].some((n) => n.matches?.('.mes,.mes_text') || n.querySelector?.('.mes_text'))))
            schedule();
    });
    function release(card) {
        viewport?.unobserve(card);
        pending.delete(card);
        const v = chats.get(card);
        if (v && v.serial === p.serial)
            states.set(card.dataset.jijiScene, { ...v.snapshot(), stack: v.stack, accepted: v.accepted });
        v?.destroy();
        chats.delete(card);
    }
    const rendered = new WeakMap();
    function update() {
        frame = 0;
        const chat = document.getElementById('chat');
        for (const map of [chats, pending])
            for (const host of map.keys()) if (!chat?.contains(host)) release(host);
        if (!chat) return;
        if (chat !== observed) {
            observer.disconnect();
            observer.observe(chat, { childList: true, subtree: true });
            observed = chat;
        }
        const repaint = refresh;
        refresh = false;
        const scenes = p.enabled && p.current() ? p.timeline.scenes : [];
        if (serial !== p.serial) {
            states.clear();
            lastFold = null;
            serial = p.serial;
        }
        if (states.size) {
            const current = new Set(scenes.map((s) => s.id));
            for (const id of states.keys()) if (!current.has(id)) states.delete(id);
        }
        const closed = new Set(p.db.closedScenes || []);
        const rows = p.ctx().chat;
        const byFloor = new Map();
        for (const scene of scenes) {
            if (rows?.[scene.ix]?.is_user) continue;
            if (!byFloor.has(scene.ix)) byFloor.set(scene.ix, []);
            byFloor.get(scene.ix).push(scene);
        }
        for (const floor of chat.querySelectorAll('.mes[mesid]')) {
            if (floor.closest('.mes_text')) continue;
            const body = floor.querySelector('.mes_text');
            if (!body) continue;
            const index = Number(floor.getAttribute('mesid'));
            const list = byFloor.get(index) || [];
            const previous = rendered.get(body);
            if (!list.length && !previous) continue;
            const key = [p.serial, index, sizeOf(p.prefs), ...list.map((s) => s.id + (s.event.media || ''))].join('/');
            if (previous?.key === key && previous.cards.length && previous.cards.every((n) => body.contains(n))) {
                if (repaint) {
                    const next = new Map(list.map(s => [s.id, s]));
                    for (const card of previous.cards) {
                        const v = chats.get(card), scene = next.get(card.dataset.jijiScene);
                        if (v && scene) v.syncScene(scene);
                        else if (pending.has(card) && scene) pending.set(card, scene);
                        if (v?.offscreen) v.dirty = true;
                        else v?.paint(true);
                    }
                }
                continue;
            }
            for (const node of body.querySelectorAll('[data-jiji-scene]')) {
                release(node);
                node.remove();
            }
            rendered.delete(body);
            if (!list.length) continue;
            const lines = paragraphs(body), placements = new Map(), cards = [];
            for (const scene of list) {
                const line = sceneLine(lines, scene.event, placements);
                if (!line) continue;
                if (!placements.has(line)) placements.set(line, []);
                placements.get(line).push(scene);
            }
            // Insert from the end so earlier newline offsets remain valid.
            for (const line of lines.reverse()) {
                if (!placements.has(line)) continue;
                const { after, offset } = line;
                if (offset && offset < after.length) after.splitText(offset);
                let cursor = after;
                for (const scene of placements.get(line)) {
                    if (!style) {
                        if (globalThis.CSSStyleSheet?.prototype.replaceSync && 'adoptedStyleSheets' in document) {
                            style = new CSSStyleSheet();
                            style.replaceSync(css);
                        } else style = css;
                    }
                    const owner = p.serial;
                    const card = phone(p, scene, style, closed.has(scene.id), (folded) => {
                        if (owner !== p.serial || !p.current() || !card.isConnected) return;
                        const v = chats.get(card);
                        const ids = new Set(p.db.closedScenes || []);
                        if (folded) {
                            lastFold = { id: scene.id, floor: p.ctx().chat.length };
                            ids.add(scene.id);
                            if (v) {
                                if (ui.activeStory === v) ui.activeStory = null;
                                v.dismiss();
                                v.tools.reset();
                                v.stopPage();
                            }
                        } else {
                            lastFold = null;
                            ids.delete(scene.id);
                            if (v) v.paint(true);
                            else mount(card);
                        }
                        p.db.closedScenes = [...ids].slice(-500);
                        p.save();
                    });
                    card.addEventListener('pointerdown', () => { lastFold = null; });
                    cursor.after(card);
                    if (scene.who || scene.route) {
                        pending.set(card, scene);
                        if (viewport) viewport.observe(card);
                        else mount(card);
                    } else ui.apps.watch(card.shadowRoot, scene.items);
                    cursor = card;
                    cards.push(card);
                }
            }
            rendered.set(body, { key, cards });
        }
        // Ignore only the insertions and splits made by this update itself.
        observer.takeRecords();
    }
    return schedule;
}
