import { icon } from './art.js';
import { savedRules, pageText, resetPage, writePage } from './prompt-book.js';

export function openRules(tools) {
    const { p, v } = tools;
    const serial = p.serial;
    const edits = savedRules(p.prefs);
    const defaults = pageText('线上');
    const previous = pageText('线上', edits);
    tools.sheet(
        '线上提示词',
        `<textarea id="rule-editor" aria-label="线上提示词" spellcheck="false" placeholder="留空的段落不会发送"></textarea>
        <div class="rule-vars">
            <button type="button" data-slot="char">＋ 角色</button>
            <button type="button" data-slot="user">＋ 我</button>
            <button type="button" data-slot="time">＋ 剧情时间</button>
            <button type="button" data-slot="indices">＋ 消息序号</button>
        </div>
        <div class="rule-foot"><span id="rule-state"></span><button type="button" id="rule-reset">${icon('RotateCcw', 15)}<span>恢复默认</span></button></div>
        <p class="hint" id="rule-hint">微信、朋友圈和通用规则共用一份。保留【段落名】，按场景调用。正文注释在手机世界书中修改。</p>
        <button type="button" id="rule-save" class="done">保存修改</button>`,
        'rule-sheet',
    );
    const find = (q) => v.sheet.querySelector(q);
    const editor = find('#rule-editor');
    const reset = find('#rule-reset');
    const state = () => {
        const changed = editor.value !== defaults;
        find('#rule-state').textContent = changed ? '全局自定义' : '全局默认';
        reset.hidden = !changed;
    };
    editor.value = previous;
    editor.oninput = state;
    find('.rule-vars').onclick = (ev) => {
        const name = ev.target.closest('[data-slot]')?.dataset.slot;
        if (!name) return;
        editor.setRangeText('{{' + name + '}}', editor.selectionStart, editor.selectionEnd, 'end');
        editor.focus();
        state();
    };
    reset.onclick = () => {
        editor.value = defaults;
        editor.scrollTop = 0;
        state();
    };
    find('#rule-save').onclick = () => {
        if (p.serial !== serial || !p.current()) return v.dismiss();
        if (editor.value !== previous) {
            if (editor.value === defaults) resetPage('线上', edits);
            else writePage('线上', edits, editor.value);
            p.setup({ onlineRules: edits, wechatRulesMigrated: true });
        }
        v.dismiss();
        v.paint(true);
        v.tip('已保存，下次生成生效');
    };
    state();
}
