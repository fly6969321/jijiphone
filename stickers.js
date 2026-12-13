import { esc } from './art.js';
import { labels } from './messages.js';

// Little hand-drawn chick emotes. Each expression is also named for non-visual models.
export function stickerArt(label) {
    const n = labels.indexOf(label),
        sleep = n === 3,
        eyesClosed = [1, 3, 4, 7, 10].includes(n);
    const marks = ['✓', '♥', '╬', 'Zz', '✦', '…', '♥', '✦', '!?', '♡', '♥', '✧'];
    const accent = [
        '#1ca886',
        '#ec618a',
        '#ef735b',
        '#7783cc',
        '#f2952c',
        '#59addb',
        '#e76379',
        '#ef9c26',
        '#f37a42',
        '#d4587c',
        '#e56479',
        '#44a367',
    ];
    const eyes = (x, mirror) => `<g transform="translate(${x} 61) scale(${mirror} 1)" fill="#513426">
     ${
         eyesClosed
             ? `<path d="${sleep ? 'M-8-2Q0 6 8-2' : 'M-8 2Q0-9 8 2'}" fill="none" stroke="#513426" stroke-width="4" stroke-linecap="round"/>`
             : n === 2
               ? '<path d="M-8-7L8-2 -6 4Z"/>'
               : `<ellipse rx="${[5, 8, 9].includes(n) ? 9 : 5}" ry="${[5, 8, 9].includes(n) ? 11 : 7}"/><circle cx="-2" cy="-3" r="${[5, 8, 9].includes(n) ? 3.6 : 2}" fill="white"/>`
     }
     ${n === 5 ? '<path d="M-7 7 Q0 11 6 7L6 25 Q0 32-7 25Z" fill="#8bd6ff"/>' : ''}
    </g>`;
    return `<svg viewBox="0 0 160 152" aria-hidden="true"><ellipse cx="80" cy="110" rx="48" ry="9" fill="#6e432e" opacity=".12"/>
    <g transform="rotate(${[0, 1, 4, 7, 8].includes(n) ? -7 : 0} 80 68)" stroke-linecap="round" stroke-linejoin="round">
    <path d="M58 29Q32 32 30 68 Q19 102 44 109 Q78 123 117 108 Q141 94 125 58 Q120 31 91 28 Q106 8 89 12 Q80 13 78 22 Q72 3 58 13 Q53 20 66 28Z" stroke="#66402b" stroke-width="4.5" fill="#ffe078"/>
    <ellipse cx="80" cy="91" rx="31" ry="21" fill="#fff1b0"/>
    <g fill="#ff9980"><ellipse cx="46" cy="73" rx="11" ry="7"/><ellipse cx="114" cy="73" rx="11" ry="7"/></g>
    ${eyes(58, 1)}${eyes(102, -1)}
    <path d="${[4, 7, 8].includes(n) ? 'M68 69Q80 60 92 69 Q81 97 68 69Z' : 'M68 69Q80 59 92 69 Q81 81 68 69Z'}" fill="#f7923e" stroke="#75422d" stroke-width="3.2"/>
    <g stroke="#66402b" stroke-width="3.7" fill="#ffdd61">
    <path d="${[0, 4, 7].includes(n) ? 'M36 91Q1 55 23 50Q37 55 44 75' : 'M33 83Q53 73 63 93Q50 104 37 99'}"/>
    <path d="${[1, 7].includes(n) ? 'M123 92Q155 54 137 54Q121 56 114 73' : 'M126 84Q103 74 98 94Q111 105 123 98'}"/></g>
    ${n === 11 ? '<path fill="#f36658" stroke="#217855" stroke-width="6" d="M51 89H109Q80 134 51 89Z"/><path stroke="#634326" stroke-width="3" d="M70 96v1m10 1v2m10-4v1"/>' : ''}
    ${n === 6 || n === 1 ? '<path fill="#f56680" stroke="#b14052" stroke-width="2.5" d="M80 109Q47 86 68 83Q77 81 80 89Q86 78 97 85Q107 93 80 109Z"/>' : ''}
    </g><text x="132" y="39" text-anchor="middle" fill="${accent[n] || '#ee8559'}" stroke="#fff" stroke-width="3" paint-order="stroke" font-size="25" font-weight="900">${marks[n] || '✦'}</text>
    <text x="80" y="142" text-anchor="middle" font-weight="900" font-size="${Array.from(label).length > 5 ? 16 : 24}" fill="#473126" stroke="#fff" stroke-width="6" stroke-linejoin="round" paint-order="stroke">${esc(Array.from(label).slice(0, 8).join(''))}</text></svg>`;
}
