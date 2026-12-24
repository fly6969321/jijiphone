import { StoryChat } from './story-chat.js';
import { storyMarker, storyLetters as compact } from './engine.js';
import { scenePage, status, homeButton } from './views.js';
import { zoomPicture } from './reader.js';
import { skipSceneNode } from './story-placement.js';
import { compactWidth, heights, sizeOf } from './embedded-phone.js';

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
const block = 'p,div,article,section,main,li,blockquote,content,正文,h1,h2,h3,h4';

// Keep the actual insertion point, including <br> or a newline inside a
// styled paragraph. The transcript and the rendered prose remain unmodified.
export function paragraphs(body, markers = new Map(), segments) {
    const lines = [];
    const counts = new Map();
    let text = '';
    const flush = (after, offset) => {
        if (text.trim()) lines.push({ text: compact(text), after, offset });
        text = '';
    };
    function scan(node) {
        for (const child of node.childNodes) {
            if (child.nodeType === 3) {
                segments?.push(child);
                let start = 0;
                for (const m of child.data.matchAll(/\n/g)) {
                    text += child.data.slice(start, m.index);
                    start = m.index + 1;
                    flush(child, start);
                }
                text += child.data.slice(start);
            } else if (child.nodeType === 8) {
                const key = storyMarker(child.data, counts);
                if (key) markers.set(key, { after: child });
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

// If sanitizing removed the comment, try the original position before
// falling back to anchor words. Match both the distance and the text there,
// so repeated lines and an unrelated first mention do not steal the phone.
function sourcePoints(lines, segments, markers, scenes) {
    const missing = [...new Set(scenes.map(s => s.marker)
        .filter(m => m?.offset && !markers.has(m.key)))].sort((a,b) => a.offset - b.offset);
    if (!missing.length) return;
    const ends = new Map();
    let length = 0;
    for (const line of lines) {
        length += line.text.length;
        ends.set(length, line);
    }
    let pos = 0, next = 0, tail = '';
    for (const node of segments) {
        const letters = compact(node.data);
        while (next < missing.length && missing[next].offset <= pos + letters.length) {
            const { key, offset, tail: expected } = missing[next++];
            const n = offset - pos;
            if (!(tail + letters.slice(0, n)).endsWith(expected)) continue;
            let point = ends.get(offset);
            if (!point) {
                let i = 0, count = 0;
                while (count < n && i < node.length) count += compact(node.data[i++]).length;
                point = { after: node, offset: i };
                ends.set(offset, point);
            }
            markers.set(key, point);
        }
        if (next === missing.length) break;
        pos += letters.length;
        tail = (tail + letters).slice(-36);
    }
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

function phone(p, scene, style, onOpen, onClose) {
    const host = document.createElement('span');
    host.dataset.jijiScene = scene.id;
    if (scene.marker) host.dataset.jijiMarked = scene.at;
    host.dataset.compact = '';
    host.style.setProperty('--scene-height', heights[sizeOf(p.prefs)] + 'px');
    host.style.setProperty('--scene-width', compactWidth + 'px');
    const root = host.attachShadow({ mode: 'open' });
    const interactive = scene.who || scene.route;
    const route = scene.route || (scene.who ? 'chat' : 'storyScreen');
    root.innerHTML = '<dialog open class="device" data-route="' + route + '" aria-label="剧情中的手机画面">' +
        '<div class="screen">' + status() + '<div class="page"></div>' +
        (interactive ? homeButton() : '<div class="indicator"><i></i></div>') +
        (interactive ? '<div class="sheet" hidden></div><div class="toast" hidden role="status"></div>' : '') +
        '</div></dialog>';
    if (typeof style === 'string') {
        const css = document.createElement('style');
        css.textContent = style;
        root.prepend(css);
    } else root.adoptedStyleSheets = [style];
    const get = (selector) => root.querySelector(selector);
    const device = get('.device');
    const island = get('.island');
    island.removeAttribute('data-act');
    island.setAttribute('aria-label', '收起手机');
    const zoom = get('.phone-zoom');
    zoom.hidden = false;
    get('[data-clock]').textContent = scene.event.time || p.time();
    if (!interactive) root.addEventListener('click', (event) => zoomPicture(event.target));
    const resize = (large) => {
        if (large) onOpen();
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
    island.onclick = (event) => {
        event.stopPropagation();
        if (device.open) device.close();
        onClose(host);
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
    const chats = new Map(), pending = new Map(), states = new Map(), screenOffsets = new WeakMap();
    let serial = p.serial;
    ui.root.addEventListener('pointerdown', () => ui.selectStory(null), true);
    ui.updateStoryMusic = (progress = false) => {
        for (const v of chats.values()) {
            if (v.device.hidden || (v.route !== 'music' && (progress || v.route !== 'chat'))) continue;
            if (v.offscreen) v.dirty = true;
            else if (v.route === 'music') progress ? v.music.progress() : v.paint(true);
            else ui.music.updateBanner(v);
        }
    };
    function mount(card) {
        const existing = chats.get(card);
        if (existing) {
            existing.offscreen = false;
            if (existing.sleeping || existing.dirty) {
                existing.dirty = false;
                existing.paint(!existing.sleeping);
            }
            return;
        }
        const scene = pending.get(card);
        if (!scene || !card.isConnected) return;
        if (!scene.who && !scene.route) {
            const page = card.shadowRoot.querySelector('.page');
            if (page.childElementCount) return;
            page.innerHTML = scenePage(p, scene);
            const main = page.querySelector('main');
            if (main) main.scrollTop = screenOffsets.get(card) || 0;
            ui.apps.watch(card.shadowRoot, scene.items);
            return;
        }
        pending.delete(card);
        const saved = states.get(scene.id);
        const v = new StoryChat(ui, card, scene, saved?.page);
        states.delete(scene.id);
        chats.set(card, v);
        // If a theme regenerated this same paragraph, resume only its own
        // active conversation, before any delayed host scroll can run.
        if (saved?.reading && !ui.activeStory && v.route === 'chat') {
            v.readingStart = saved.reading.start;
            ui.selectStory(v);
            v.position.pin(v, { top: saved.reading.top });
            ui.floating.updateStories();
        }
        v.paint();
    }
    const viewport = typeof IntersectionObserver === 'undefined' ? null : new IntersectionObserver((entries) => {
        for (const { target, isIntersecting } of entries) {
            if (isIntersecting || target.hasAttribute('data-enlarged')) {
                mount(target);
                continue;
            }
            const v = chats.get(target);
            if (v) {
                v.offscreen = true;
                v.suspend();
            } else if (pending.has(target)) {
                const page = target.shadowRoot.querySelector('.page');
                if (page.childElementCount) {
                    screenOffsets.set(target, page.querySelector('main')?.scrollTop || 0);
                    page.replaceChildren();
                }
            }
        }
    }, { rootMargin: '520px 0px', scrollMargin: '380px 0px' });
    const schedule = (type, arg) => {
        const active = ui.activeStory;
        if (type === 'busy' && arg && !p.pending?.music && active?.who === arg) {
            active.story.live = true;
            active.holdPosition();
        }
        if (type === 'idle' && active && !active.scene && active.position.target === active.host)
            active.position.release();
        if (type === 'studio' || type === 'sync' || type === 'wechat')
            for (const v of chats.values()) if (!v.sheet.hidden) v.syncSheet(type, arg);
        if (['stickers', 'stage', 'attachment', 'draft', 'inbox'].includes(type)) {
            for (const v of chats.values()) v.notify(type, arg);
            return;
        }
        if (type) refresh = true;
        if (!frame) frame = requestAnimationFrame(update);
    };
    ui.draftChanged = (source) => {
        const text = p.draft(source.who).text;
        const mirror = (v) => {
            if (v === source || v.device.hidden) return;
            if (v.route === 'list') return v.notify('draft', source.who);
            if (v.who !== source.who) return;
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
        // Swapping left and right padding does not change the observed size.
        const changed = records.filter(r => r.type === 'attributes').map(r => r.target);
        if (changed.length) align(new Set(changed));
        if (p.generating) return;
        if (records.some((r) => r.type === 'childList' && (r.target.closest?.('.mes_text') ||
            [...r.addedNodes, ...r.removedNodes].some((n) => n.matches?.('.mes,.mes_text') || n.querySelector?.('.mes_text')))))
            schedule();
    });
    function release(card) {
        viewport?.unobserve(card);
        pending.delete(card);
        const v = chats.get(card);
        if (v && v.serial === p.serial) {
            const page = { ...v.snapshot(), stack: v.stack, accepted: v.accepted };
            const reading = v === ui.activeStory && v.position.target === card
                ? { start: v.readingStart, top: v.position.top } : null;
            states.set(card.dataset.jijiScene, { page, reading });
        }
        v?.destroy();
        chats.delete(card);
    }
    const rendered = new WeakMap(), dismissed = new Set();
    // Paragraphs can have an indent or unequal padding. Use the same visible
    // floor as the main phone, while leaving the text and its width alone.
    function align(bodies) {
        const moves = [];
        for (const body of bodies) {
            const record = rendered.get(body);
            if (!record || !observed?.contains(body)) continue;
            const layout = ui.inline.layout(body, observed);
            for (const { card } of record.points) {
                if (!card?.isConnected) continue;
                const box = card.getBoundingClientRect();
                if (!box.width) continue;
                const scale = box.width / parseFloat(getComputedStyle(card).width) || 1;
                const current = parseFloat(card.style.getPropertyValue('--scene-offset')) || 0;
                const delta = layout ? layout.x + layout.width / 2 - (box.left + box.width / 2) : -current * scale;
                if (Math.abs(delta) > 0.25) moves.push([card, current + delta / scale]);
            }
        }
        for (const [card, offset] of moves) card.style.setProperty('--scene-offset', offset + 'px');
        if (moves.length && ui.inline.active) ui.inline.fit();
    }
    let chatWidth, viewportWidth;
    const sizes = new ResizeObserver(entries => {
        const bodies = new Set();
        for (const { target, contentRect } of entries) {
            if (target === observed) {
                // Composer growth changes the chat height. Scene centering
                // depends on horizontal space, not the number of input lines.
                const width = innerWidth;
                if (contentRect.width === chatWidth && width === viewportWidth) continue;
                chatWidth = contentRect.width;
                viewportWidth = width;
                for (const card of observed.querySelectorAll('[data-jiji-scene]')) bodies.add(card.closest('.mes_text'));
            } else bodies.add(target.closest('.mes_text'));
        }
        align(bodies);
    });
    // Keep the original DOM insertion point in memory. A dismissed phone leaves
    // no element, status bar, spacer or extra comment in the story.
    ui.dismissScene = (card) => {
        const body = card?.closest('.mes_text');
        const point = rendered.get(body)?.points.find(item => item.card === card);
        if (!point) return;
        dismissed.add(point.id);
        point.card = null;
        release(card);
        states.delete(point.id);
        sizes.unobserve(card);
        if (!rendered.get(body).points.some(item => item.card)) sizes.unobserve(body);
        card.remove();
    };
    ui.storyAnchor = (body, branch) => {
        const points = rendered.get(body)?.points.filter(point =>
            point.branch === branch && body.contains(point.card || point.after) &&
            (!point.card || point.card.getClientRects().length));
        return points?.find(point => point.id === ui.lastSceneId) || points?.at(-1);
    };
    function update() {
        frame = 0;
        const chat = document.getElementById('chat');
        for (const map of [chats, pending])
            for (const host of map.keys()) if (!chat?.contains(host)) release(host);
        if (!chat) return;
        if (chat !== observed) {
            observer.disconnect();
            sizes.disconnect();
            chatWidth = viewportWidth = undefined;
            sizes.observe(chat);
            observer.observe(chat, { childList: true, subtree: true });
            observed = chat;
        }
        const repaint = refresh;
        refresh = false;
        const scenes = p.enabled && p.current() ? p.timeline.scenes : [];
        if (serial !== p.serial) {
            states.clear();
            dismissed.clear();
            serial = p.serial;
        }
        if (states.size || dismissed.size) {
            const current = new Set(scenes.map((s) => s.id));
            for (const id of dismissed) if (!current.has(id)) dismissed.delete(id);
            for (const id of states.keys()) if (!current.has(id)) states.delete(id);
        }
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
            if (previous?.key === key && previous.points.length &&
                previous.points.every(point => body.contains(point.card || point.after))) {
                if (repaint) {
                    const next = new Map(list.map(s => [s.id, s]));
                    for (const { card } of previous.points) {
                        if (!card) continue;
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
                sizes.unobserve(node);
                node.remove();
            }
            sizes.unobserve(body);
            rendered.delete(body);
            if (!list.length) continue;
            const markers = new Map(), segments = [], lines = paragraphs(body, markers, segments);
            sourcePoints(lines, segments, markers, list);
            const placements = new Map(), points = [];
            for (const scene of list) {
                const line = markers.get(scene.marker?.key) || sceneLine(lines, scene.event, placements);
                if (!line) continue;
                if (!placements.has(line)) placements.set(line, []);
                placements.get(line).push(scene);
            }
            // Split each text node from its last offset towards its first.
            // Inserts after different nodes are independent of one another.
            const offsetOf = line => line.offset ?? Number.MAX_SAFE_INTEGER;
            for (const line of [...placements.keys()].sort((a, b) => offsetOf(b) - offsetOf(a))) {
                const { after, offset } = line;
                if (offset && offset < after.length) {
                    const right = after.splitText(offset);
                    for (const point of points) if (point.after === after) point.after = right;
                }
                let cursor = after;
                for (const scene of placements.get(line)) {
                    const point = { id: scene.id, branch: scene.marker && scene.at, after, card: null };
                    points.push(point);
                    if (dismissed.has(scene.id)) continue;
                    if (!style) {
                        if (globalThis.CSSStyleSheet?.prototype.replaceSync && 'adoptedStyleSheets' in document) {
                            style = new CSSStyleSheet();
                            style.replaceSync(css);
                        } else style = css;
                    }
                    const card = phone(p, scene, style, () => {
                        mount(card);
                        chats.get(card)?.openConversation();
                    }, ui.dismissScene);
                    card.addEventListener('pointerdown', () => { ui.lastSceneId = scene.id; });
                    cursor.after(card);
                    pending.set(card, scene);
                    if (!viewport || states.get(scene.id)?.reading) mount(card);
                    viewport?.observe(card);
                    cursor = card;
                    point.card = card;
                }
            }
            // Points were inserted in reverse text offset order. Keep the
            // launcher's default at the last annotation in document order.
            points.sort((a, b) => a.after === b.after ? 0 :
                (a.after.compareDocumentPosition(b.after) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1));
            rendered.set(body, { key, points });
            if (points.some(point => point.card)) {
                sizes.observe(body);
                observer.observe(body, { attributeFilter: ['class', 'style'] });
            }
            for (const { card } of points) if (card) sizes.observe(card);
            // Rebinding a dismissed point does not itself mutate the DOM.
            if (ui.inline?.active && ui.inline.body === body) ui.inline.schedule();
        }
        // Ignore only the insertions and splits made by this update itself.
        observer.takeRecords();
    }
    return schedule;
}
