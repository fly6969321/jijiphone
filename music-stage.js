import { esc } from './art.js';

// Both music pages use the same artwork. Only the live player spins it.
export function recordStage(cover, playing = false) {
    return `<div class="m-stage"><div class="m-record ${playing ? 'spinning' : ''}"><div>${cover ? '<img src="' + esc(cover) + '" alt="" referrerpolicy="no-referrer">' : ''}</div></div>
        <svg viewBox="0 0 112 134" class="m-arm ${playing ? 'down' : ''}" aria-hidden="true"><path stroke="#15131652" stroke-width="10" fill="none" d="M32 12 63 65 44 109"/><path stroke="#d0c6bd" stroke-width="6" fill="none" d="M30 9 61 62 42 106"/><path stroke="#fff" stroke-width="1.4" fill="none" d="M28 10 59 62 40 106"/><circle fill="#444043" stroke="#eee7e3" stroke-width="6" cx="30" cy="10" r="9"/><rect width="14" height="31" rx="3" x="36" y="92" fill="#f7efea" transform="rotate(24 43 96)"/></svg></div>`;
}

export function musicSnapshot(e, back = '') {
    return '<header class="m-top">' + (back || '<span></span>') + '<strong>网易云音乐</strong><aside></aside></header>' +
        '<main class="m-player m-readonly">' + recordStage() + '<div class="m-info"><div><b>' +
        esc(e.title) + '</b><small>' + esc(e.artist || e.from) + '</small></div></div></main>';
}
