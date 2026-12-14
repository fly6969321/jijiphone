import { esc, icon } from './art.js';
import { canOverride, groups, ruleSections, savedRules } from './prompt-book.js';

export function openRules(tools) {
    const { p, v } = tools;
    const serial = p.serial;
    const edits = { local: savedRules(p.db), global: savedRules(p.prefs) };
    let wechatScope = 'local';
    tools.sheet(
        '提示词管理',
        `
        <div class="rule-scope" role="group" aria-label="生效范围">
            <button type="button" data-scope="local">当前聊天</button>
            <button type="button" data-scope="global">全部聊天</button>
        </div>
        <div class="rule-picks"><div class="rule-choice"><select aria-label="应用" id="rule-group">
            ${Object.keys(groups)
                .map((label) => '<option>' + esc(label) + '</option>')
                .join('')}
        </select>${icon('ChevronDown', 16)}</div>
        <div class="rule-choice"><select aria-label="选择规则" id="rule-section"></select>${icon('ChevronDown', 16)}</div></div>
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
    const select = find('#rule-section'),
        editor = find('#rule-editor');
    const scope = () => (canOverride(select.value) ? wechatScope : 'global');
    const fallback = () => ruleSections[select.value][1];
    const inherited = () => (scope() === 'local' ? (edits.global[select.value] ?? fallback()) : fallback());
    const state = () => {
        const local = scope() === 'local';
        const current = edits[scope()];
        const changed = Object.hasOwn(current, select.value);
        find('#rule-state').textContent = local
            ? changed
                ? '当前聊天自定义'
                : '跟随全局'
            : changed
              ? '全局自定义'
              : '全局默认';
        find('#rule-reset span').textContent = local ? '跟随全局' : '恢复默认';
        find('#rule-reset').hidden = !changed;
        for (const opt of select.options)
            opt.textContent = ruleSections[opt.value][0] + (Object.hasOwn(current, opt.value) ? ' · 已修改' : '');
    };
    const show = () => {
        find('.rule-scope').hidden = !canOverride(select.value);
        for (const b of root.querySelectorAll('[data-scope]'))
            b.setAttribute('aria-pressed', String(b.dataset.scope === wechatScope));
        editor.value = edits[scope()][select.value] ?? inherited();
        editor.scrollTop = 0;
        const key = select.value;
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
        const names = ['char', 'user', ...Array.from(fallback().matchAll(/\{\{(\w+)\}\}/g), (m) => m[1])];
        find('.rule-vars').innerHTML = [...new Set(names)]
            .map((k) => '<button type="button" data-slot="' + k + '">＋ ' + variables[k] + '</button>')
            .join('');
        find('#rule-hint').textContent = ['interests', 'audiences'].includes(key)
            ? '每行一项，随机选取。'
            : /Format$|^story$|^storyApps$|^storyOther$|^storyDevice$|^apps$|^moment$|Reply$/.test(key)
              ? '改动字段名可能影响手机识别。'
              : '';

        state();
    };
    for (const b of root.querySelectorAll('[data-scope]'))
        b.onclick = () => {
            wechatScope = b.dataset.scope;
            show();
        };

    const previous = {};
    const loadGroup = () => {
        select.innerHTML = groups[group.value]
            .map((k) => '<option value="' + k + '">' + esc(ruleSections[k][0]) + '</option>')
            .join('');
        if (previous[group.value]) select.value = previous[group.value];
        show();
    };
    group.onchange = loadGroup;
    select.onchange = () => {
        previous[group.value] = select.value;
        show();
    };
    find('.rule-vars').onclick = (ev) => {
        const name = ev.target.closest('[data-slot]')?.dataset.slot;
        if (!name) return;
        editor.setRangeText('{{' + name + '}}', editor.selectionStart, editor.selectionEnd, 'end');
        editor.focus();
        editor.oninput();
    };

    editor.oninput = () => {
        const current = edits[scope()];
        if (editor.value === inherited()) delete current[select.value];
        else current[select.value] = editor.value;
        state();
    };
    find('#rule-reset').onclick = () => {
        delete edits[scope()][select.value];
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
        if (p.world) p.world.partial = null;
        v.dismiss();
        v.paint(true);
        v.tip('已保存，下次生成生效');
    };
    loadGroup();
}
