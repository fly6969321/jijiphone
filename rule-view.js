import { esc, icon } from './art.js';
import { groups, savedRules, pageText, resetPage, writePage } from './prompt-book.js';

export function openRules(tools) {
    const { p, v } = tools;
    const serial = p.serial;
    const edits = savedRules(p.prefs);
    let active = '微信';
    tools.sheet(
        '提示词管理',
        `
        <div class="rule-choice"><select aria-label="应用" id="rule-group">
            ${Object.keys(groups)
                .map((label) => '<option>' + esc(label) + '</option>')
                .join('')}
        </select>${icon('ChevronDown', 16)}</div>
        <textarea id="rule-editor" aria-label="规则内容" spellcheck="false" placeholder="此项留空将不发送这段规则"></textarea>
        <div class="rule-vars"></div>
        <div class="rule-foot"><span id="rule-state"></span><button type="button" id="rule-reset">${icon('RotateCcw', 15)}<span>恢复默认</span></button></div>
        <p class="hint" id="rule-hint"></p>
        <button type="button" id="rule-save" class="done">保存修改</button>`,
        'rule-sheet',
    );
    const root = v.sheet;
    const find = (q) => root.querySelector(q);
    const group = find('#rule-group');
    const editor = find('#rule-editor');
    // Switching pages only updates this draft. Save applies all edits together.
    let loaded;
    const flush = () => {
        if (editor.value !== loaded) writePage(active, edits, editor.value);
    };
    const state = () => {
        const changed =
            editor.value === loaded
                ? groups[active].some((key) => Object.hasOwn(edits, key))
                : editor.value !== pageText(active);
        find('#rule-state').textContent = changed ? '全局自定义' : '全局默认';
        find('#rule-reset').hidden = !changed;
    };
    const show = () => {
        editor.value = pageText(active, edits);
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
        find('#rule-hint').textContent = active === '正文'
            ? '使用规则、微信私聊、语音、转账、红包和微信照片常驻。其余按剧情加载，请保留【段落名】。'
            : fallback.includes('【') ? '保留【段落名】，手机会按场景选用。' : '';
        state();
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
        resetPage(active, edits);
        show();
    };
    find('#rule-save').onclick = () => {
        if (p.serial !== serial || !p.current()) return v.dismiss();
        flush();
        const previous = savedRules(p.prefs);
        if (JSON.stringify(edits) !== JSON.stringify(previous)) {
            const wechat = groups.微信.some((key) => edits[key] !== previous[key]);
            p.setup({ onlineRules: edits, ...(wechat ? { wechatRulesMigrated: true } : {}) });
        }
        v.dismiss();
        v.paint(true);
        v.tip('已保存，下次生成生效');
    };
    show();
}
