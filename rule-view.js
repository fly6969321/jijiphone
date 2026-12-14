import { esc, icon } from './art.js';
import { groups, savedRules, pageText, resetPage, writePage } from './prompt-book.js';

export function openRules(tools) {
    const { p, v } = tools;
    const serial = p.serial;
    const edits = { local: savedRules(p.db), global: savedRules(p.prefs) };
    let active = '微信';
    let wechatScope = 'local';
    tools.sheet(
        '提示词管理',
        `
        <div class="rule-scope" role="group" aria-label="生效范围">
            <button type="button" data-scope="local">当前聊天</button>
            <button type="button" data-scope="global">全部聊天</button>
        </div>
        <div class="rule-choice"><select aria-label="应用" id="rule-group">
            ${Object.keys(groups)
                .map((label) => '<option>' + esc(label) + '</option>')
                .join('')}
        </select>${icon('ChevronDown', 16)}</div>
        <textarea id="rule-editor" aria-label="规则内容" spellcheck="false" placeholder="此项留空将不发送这段规则"></textarea>
        <div class="rule-vars"></div>
        <div class="rule-foot"><span id="rule-state"></span><button type="button" id="rule-reset">${icon('RotateCcw', 15)}<span></span></button></div>
        <p class="hint" id="rule-hint"></p>
        <button type="button" id="rule-save" class="done">保存修改</button>`,
        'rule-sheet',
    );
    const root = v.sheet;
    const find = (q) => root.querySelector(q);
    const group = find('#rule-group');
    const editor = find('#rule-editor');
    const localChat = () => active === '微信' && wechatScope === 'local';
    const current = () => (localChat() ? edits.local : edits.global);
    const parent = () => (localChat() ? edits.global : {});
    // Keep pending changes in the sheet until Save. Resolve inheritance
    // on each switch so local text follows unsaved global changes too.
    let loaded;
    const flush = () => {
        if (editor.value !== loaded) writePage(active, current(), editor.value, parent());
    };
    const state = () => {
        const local = localChat();
        const changed =
            editor.value === loaded
                ? groups[active].some((key) => Object.hasOwn(current(), key))
                : editor.value !== pageText(active, parent());
        find('#rule-state').textContent = local
            ? changed
                ? '当前聊天自定义'
                : '跟随全局'
            : changed
              ? '全局自定义'
              : '全局默认';
        find('#rule-reset span').textContent = local ? '跟随全局' : '恢复默认';
        find('#rule-reset').hidden = !changed;
    };
    const show = () => {
        find('.rule-scope').hidden = active !== '微信';
        for (const b of root.querySelectorAll('[data-scope]'))
            b.setAttribute('aria-pressed', String(b.dataset.scope === wechatScope));
        editor.value = pageText(active, { ...parent(), ...current() });
        loaded = editor.value;
        editor.scrollTop = 0;
        const fallback = pageText(active);
        const variables = {
            char: '角色',
            user: '我',
            device: '机主',
            count: '条数',
            time: '剧情时间',
            indices: '消息序号',
            topics: '随机选题',
            audience: '随机视角',
        };
        const names = ['char', 'user', ...Array.from(fallback.matchAll(/\{\{(\w+)\}\}/g), (m) => m[1])];
        if (['小红书', '微博', '美团', '淘宝'].includes(active)) names.push('count', 'time');
        find('.rule-vars').innerHTML = [...new Set(names)]
            .map((k) => '<button type="button" data-slot="' + k + '">＋ ' + variables[k] + '</button>')
            .join('');
        find('#rule-hint').textContent = fallback.includes('【') ? '保留【段落名】，手机会按场景选用。' : '';
        state();
    };
    for (const b of root.querySelectorAll('[data-scope]'))
        b.onclick = () => {
            if (b.dataset.scope === wechatScope) return;
            flush();
            wechatScope = b.dataset.scope;
            show();
        };

    group.onchange = () => {
        flush();
        active = group.value;
        show();
    };
    find('.rule-vars').onclick = (ev) => {
        const name = ev.target.closest('[data-slot]')?.dataset.slot;
        if (!name) return;
        editor.setRangeText('{{' + name + '}}', editor.selectionStart, editor.selectionEnd, 'end');
        editor.focus();
        editor.oninput();
    };

    editor.oninput = state;
    find('#rule-reset').onclick = () => {
        resetPage(active, current());
        show();
    };
    find('#rule-save').onclick = () => {
        if (p.serial !== serial || !p.current()) return v.dismiss();
        flush();
        if (JSON.stringify(edits.local) !== JSON.stringify(savedRules(p.db))) {
            p.db.onlineRules = edits.local;
            p.save();
        }
        if (JSON.stringify(edits.global) !== JSON.stringify(savedRules(p.prefs)))
            p.setup({ onlineRules: edits.global });
        if (p.world) p.world.partial = null;
        v.dismiss();
        v.paint(true);
        v.tip('已保存，下次生成生效');
    };
    show();
}
