import { scenePage, status } from './views.js';
import { zoomPicture } from './reader.js';
import { skipSceneNode } from './story-placement.js';
import { compactWidth, heights, sizeOf } from './embedded-phone.js';

const cues = {
    微博热搜: /热搜|热榜|话题榜|热度榜/,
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
function paragraphs(body) {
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
    const exact = anchor && lines.find(({ text }) => text.includes(anchor));
    if (exact) return exact;
    const matches = (fn) => targets.find((l) => !used.has(l) && fn(l.text)) || targets.find((l) => fn(l.text));
    return (title.length > 1 && matches((s) => s.includes(title))) ||
        (cue ? matches((s) => cue.test(s)) : type && matches((s) => s.includes(type))) ||
        matches((s) => /(?:点开|打开|翻看|看向|划开|滑开|亮起|低头看|弹出).{0,12}(?:手机|屏幕|消息|界面)|(?:手机|屏幕).{0,10}(?:亮起|弹出|显示|震动)/.test(s));
}

function phone(p, scene, style, close) {
    const host = document.createElement('span');
    host.dataset.jijiScene = scene.id;
    host.dataset.compact = '';
    host.style.setProperty('--scene-height', heights[sizeOf(p.prefs)] + 'px');
    host.style.setProperty('--scene-width', compactWidth + 'px');
    const root = host.attachShadow({ mode: 'open' });
    root.innerHTML = '<dialog open class="device" data-route="storyScreen" aria-label="剧情中的手机画面">' +
        '<div class="screen">' + status() + '<div class="page">' + scenePage(p, scene) +
        '</div><div class="indicator"><i></i></div></div></dialog>';
    if (typeof style === 'string') {
        const css = document.createElement('style');
        css.textContent = style;
        root.prepend(css);
    } else root.adoptedStyleSheets = [style];
    const get = (selector) => root.querySelector(selector);
    const device = get('.device');
    const zoom = get('.phone-zoom');
    zoom.hidden = false;
    get('[data-clock]').textContent = scene.event.time || p.time();
    get('[data-act="back"]')?.replaceWith(document.createElement('span'));
    root.addEventListener('click', (event) => zoomPicture(event.target));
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
    get('.island').onclick = () => {
        device.close();
        close();
        host.remove();
    };
    for (const name of ['click', 'dblclick', 'pointerdown', 'touchstart'])
        host.addEventListener(name, (event) => event.stopPropagation());
    return host;
}

// One shared phone stylesheet, independent screens. Never move the floating
// phone or change its open thread, draft, stack or scroll position.
export function storyScenes(p, css, images) {
    let frame, style;
    const rendered = new WeakMap();
    function update() {
        frame = 0;
        const chat = document.getElementById('chat');
        if (!chat) return;
        const scenes = p.enabled && p.current() ? p.timeline.scenes : [];
        const closed = new Set(p.db.closedScenes || []);
        const rows = p.ctx().chat;
        const byFloor = new Map();
        for (const scene of scenes) {
            if (closed.has(scene.id) || rows?.[scene.ix]?.is_user) continue;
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
            const key = [p.serial, sizeOf(p.prefs), ...list.map((s) => s.id + (s.event.media || ''))].join('/');
            if (previous?.key === key && previous.cards.length && previous.cards.every((n) => body.contains(n))) continue;
            for (const node of body.querySelectorAll('[data-jiji-scene]')) node.remove();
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
                    const serial = p.serial;
                    const card = phone(p, scene, style, () => {
                        if (serial !== p.serial || !p.current()) return;
                        p.db.closedScenes = [...(p.db.closedScenes || []), scene.id].slice(-500);
                        p.save();
                    });
                    cursor.after(card);
                    images.watch(card.shadowRoot, scene.items);
                    cursor = card;
                    cards.push(card);
                }
            }
            rendered.set(body, { key, cards });
        }
    }
    return () => { if (!frame) frame = requestAnimationFrame(update); };
}
