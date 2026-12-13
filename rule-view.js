import { esc, icon } from './art.js';
import { ruleSections, savedRules } from './online-rules.js';

export function openRules(tools) {
    const { p, v } = tools;
    const serial = p.serial;
    const edits = { local: savedRules(p.db), global: savedRules(p.prefs) };
    let scope = 'local';
    tools.sheet(
        '线上规则提示词',
        `
        <div class="rule-scope" role="group" aria-label="生效范围">
            <button type="button" data-scope="local">当前聊天</button>
            <button type="button" data-scope="global">全部聊天</button>
        </div>
        <div class="rule-choice"><select aria-label="选择规则" id="rule-section">
        ${Object.entries(ruleSections)
            .map(([key, [name]]) => '<option value="' + key + '">' + esc(name) + '</option>')
            .join('')}
        </select>${icon('ChevronDown', 16)}</div>
        <textarea id="rule-editor" aria-label="规则内容" spellcheck="false" placeholder="此项留空将不发送这段规则"></textarea>
        <div class="rule-foot"><span id="rule-state"></span><button type="button" id="rule-reset">${icon('RotateCcw', 15)}<span></span></button></div>
        <p class="hint">用 {{char}} 代表当前联系人，{{user}} 代表你。规则按场景生效，消息结构由插件维护。</p>
        <button type="button" id="rule-save" class="done">保存修改</button>`,
        'rule-sheet',
    );
    const root = v.sheet;
    const find = (q) => root.querySelector(q);
    const select = find('#rule-section'),
        editor = find('#rule-editor');
    const fallback = () => ruleSections[select.value][1];
    const inherited = () => (scope === 'local' ? (edits.global[select.value] ?? fallback()) : fallback());
    const state = () => {
        const local = scope === 'local';
        const changed = Object.hasOwn(edits[scope], select.value);
        find('#rule-state').textContent = changed
            ? local
                ? '当前聊天自定义'
                : '全部聊天自定义'
            : local
              ? '跟随全局'
              : '使用内置默认';
        find('#rule-reset span').textContent = local ? '跟随全局' : '恢复默认';
        find('#rule-reset').hidden = !changed;
        for (const opt of select.options)
            opt.textContent =
                ruleSections[opt.value][0] + (Object.hasOwn(edits[scope], opt.value) ? ' · 已修改' : '');
    };
    const show = () => {
        for (const b of root.querySelectorAll('[data-scope]'))
            b.setAttribute('aria-pressed', String(b.dataset.scope === scope));
        editor.value = edits[scope][select.value] ?? inherited();
        editor.scrollTop = 0;
        state();
    };
    for (const b of root.querySelectorAll('[data-scope]'))
        b.onclick = () => {
            scope = b.dataset.scope;
            show();
        };
    select.onchange = show;
    editor.oninput = () => {
        if (editor.value === inherited()) delete edits[scope][select.value];
        else edits[scope][select.value] = editor.value;
        state();
    };
    find('#rule-reset').onclick = () => {
        delete edits[scope][select.value];
        show();
    };
    find('#rule-save').onclick = () => {
        if (p.serial !== serial || !p.current()) return v.dismiss();
        if (JSON.stringify(edits.local) !== JSON.stringify(savedRules(p.db))) {
            p.db.onlineRules = edits.local;
            p.save();
        }
        if (JSON.stringify(edits.global) !== JSON.stringify(savedRules(p.prefs)))
            p.setup({ onlineRules: edits.global });
        v.dismiss();
        v.paint(true);
        v.tip('已保存，下次回复生效');
    };
    show();
}
