import { esc, icon } from './art.js';
import { fileUrl } from './attachments.js';
import { market } from './world.js';

const logo = (shapes) => '<svg viewBox="0 0 64 64" aria-hidden="true">' + shapes + '</svg>';
export const logos = Object.fromEntries(
    ['xhs', 'weibo', 'food', 'shop', 'music'].map((key) => [
        key,
        '<img class="app-logo" alt="" src="' +
            esc(new URL('./icons/' + key + '.jpg', import.meta.url).href) +
            '">',
    ]),
);
const productMark = {
    food: logo(
        '<g fill="none" stroke="#211e16" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"><path d="M7 27h12M5 34h8M17 40h20q6-3 4-12l-3-9h8M39 23h8M43 25l8 15"/><circle cx="18" cy="44" r="6"/><circle cx="50" cy="44" r="6"/><path fill="#211e16" d="M20 21h12v11H18z"/></g>',
    ),
    shop: logo(
        '<path fill="white" d="M13 20H51L54 48Q54 54 48 54H16Q10 54 10 48Z"/><path fill="none" stroke="white" stroke-width="4" d="M22 22V19a10 10 0 0 1 20 0V22"/><path d="M22 31q2 13 15 10 6-2 6-10" stroke="#ff5b24" stroke-width="3.7" fill="none" stroke-linecap="round"/>',
    ),
};
const art = {
    coffee: [
        '#f6d3ab',
        '#bc815d',
        `<path d="M136 84q50-12 32 24-7 12-28 16" fill="none" stroke="#fff4df" stroke-width="10"/><path fill="#fff3df" d="M48 73Q47 145 98 143Q150 146 151 73Z"/><ellipse cx="100" cy="73" rx="52" ry="19" fill="#fff8e7"/><ellipse cx="100" cy="74" rx="45" ry="15" fill="#a75c2c"/><path d="M75 70q9 11 24 9T126 68Q111 80 99 70Q84 59 75 70M84 72q15 16 33 1" stroke="#fff0d1" fill="#fff0d1" stroke-width="3"/><path d="M89 45q8-8 2-16M109 44q8-8 3-22" stroke="#fff9eb" stroke-linecap="round" stroke-width="4" fill="none"/>`,
    ],
    basket: [
        '#ffedcc',
        '#e0a95e',
        `<path fill="#b56730" d="M29 83v36a71 32 0 1 0 142 0V83"/><path d="M31 107a69 30 0 0 0 138 0" fill="none" stroke="#edb462" stroke-width="7"/><ellipse fill="#ffe0a2" cx="100" cy="84" rx="72" ry="40"/><ellipse fill="#be7730" cx="100" cy="84" rx="65" ry="33"/>` +
            [
                [71, 71],
                [123, 66],
                [93, 93],
                [137, 94],
                [54, 91],
            ]
                .map(
                    ([x, y]) =>
                        `<g transform="translate(${x} ${y})"><path fill="#fff0cc" d="M-18 6Q-20 0-4-17Q3-22 13-7Q31 11 3 15Q-15 13-18 6"/><path d="m-10 1 6-14 5 12 3-10 6 10" stroke="#ffbf83" stroke-width="3" stroke-linecap="round" fill="none"/></g>`,
                )
                .join(''),
    ],
    rice: [
        '#dce8c9',
        '#87ac88',
        `<path d="M34 84q8 66 66 65t66-65" fill="#2e5352"/><ellipse cx="100" cy="83" rx="67" ry="35" fill="#fff5da"/><path d="M49 68q-6-22 16-17 12-22 28-4 16 27-26 32Z" fill="#549653"/><path d="M57 87q20-34 62-28t8 44l-49 4q-28 0-21-20" fill="#c07037"/><path d="M78 77l17 22m5-31 18 27m-2-28 14 15" stroke="#884024" stroke-width="6"/><ellipse cx="131" cy="68" rx="24" ry="19" fill="white"/><ellipse cx="131" cy="68" rx="14" ry="12" fill="#ffb326"/>`,
    ],
    cake: [
        '#f9dcdc',
        '#dfa0a0',
        `<ellipse cx="100" cy="132" rx="77" ry="22" fill="#fff9ef"/><path d="M49 81h99v52H49Z" fill="#e8ae71"/><path d="M49 107h99" stroke="#fff3d9" stroke-width="14"/><path d="M49 103h99" stroke="#e35953" stroke-width="5"/><path d="M46 67q50-28 105 0v15q-9 20-18 0-14 10-28 1-15 16-27 1-32 8-32-2" fill="#fff9f0"/>` +
            [71, 103, 131]
                .map(
                    (x) =>
                        `<g transform="translate(${x} 54)"><path d="M-13 2Q-1-36 12 1T-13 2" fill="#d84949"/><path d="m-8 14 7-5 9 5" stroke="#518956" stroke-width="5" fill="none"/></g>`,
                )
                .join(''),
    ],
    headphones: [
        '#ffead0',
        '#d9b798',
        `<g transform="rotate(-18 100 90)"><path d="M46 102C14 7 187 0 155 109" stroke="#ae8c78" stroke-width="16" fill="none"/><path d="M42 98C14 0 187-6 159 100" stroke="#fff4dd" stroke-width="13" fill="none"/>` +
            [0, 1]
                .map(
                    (a) =>
                        `<g transform="${a ? 'translate(200 0) scale(-1 1)' : ''}"><rect x="34" y="83" width="40" height="63" rx="18" fill="#fff7e7"/><rect x="59" y="80" width="20" height="70" rx="10" fill="#be9e89"/><rect x="63" y="80" width="18" height="68" rx="9" fill="#e9cdb6"/></g>`,
                )
                .join('') +
            '</g>',
    ],
    lamp: [
        '#ffe0bb',
        '#db9277',
        `<ellipse cx="100" cy="143" rx="32" ry="6" fill="#b26a45"/><path d="M84 78h32l12 63q-28 9-56 0Z" fill="#fff0bf"/><ellipse cx="100" cy="88" rx="61" ry="14" fill="#fffccd"/><path d="M39 88a61 58 0 0 1 122 0Q98 105 39 88" fill="#f8763b"/><path d="M60 60q6-14 21-17" stroke="#ffb671" stroke-width="7" fill="none" stroke-linecap="round"/>`,
    ],
    bag: [
        '#c8ddd6',
        '#7daba5',
        `<path d="M72 81Q69 9 93 21Q119 14 129 76" stroke="#b68f68" stroke-width="8" fill="none"/><path d="M38 60h124l-11 88H51Z" fill="#f5ebd1"/><path d="M48 64h104M55 137h94" stroke-dasharray="3 2" stroke="#ceae8a" fill="none"/><path d="M67 82Q71 5 101 23Q128 24 130 82" stroke="#ffefcf" stroke-width="9" fill="none"/><path d="M76 94h46v29H76z" fill="#ece1c1"/><path d="M81 102q8 12 17 0 7 12 18 1" stroke="#69958a" stroke-width="4" fill="none"/>`,
    ],
    book: [
        '#e2e5fa',
        '#b1bddf',
        `<g transform="rotate(20 100 85)"><rect x="54" y="26" width="92" height="127" rx="6" fill="#324869"/><rect x="54" y="21" width="91" height="127" rx="6" fill="#fff9e7"/><rect x="50" y="16" width="94" height="127" rx="6" fill="#5376a6"/><path stroke="#32557f" stroke-width="3" d="M60 16v127M133 16v127"/><path fill="#f5deab" d="M79 49h38v22H79z"/><path stroke="#a68a62" stroke-width="2" d="M85 58h26M90 64h16"/><path d="M86 147v16l5-4 5 4v-16" fill="#b75b48"/></g>`,
    ],
};
function illustration(e) {
    const theme = [
        ['咖啡|饮|茶饮|拿铁|奶茶', 'coffee'],
        ['蛋糕|甜|面包', 'cake'],
        ['虾|饺|早茶|包子', 'basket'],
        ['饭|餐|食', 'rice'],
        ['灯', 'lamp'],
        ['书|本', 'book'],
        ['耳机', 'headphones'],
        ['包', 'bag'],
    ].find(([r]) => new RegExp(r).test(e.title));
    const data = art[e.art || theme?.[1]];
    if (!data) return '<div class="product-symbol">' + (productMark[e.app] || icon('Image', 40)) + '</div>';
    const [sky, desk, shape] = data;
    return (
        '<svg aria-hidden="true" viewBox="0 0 200 180" preserveAspectRatio="xMidYMid slice"><path fill="' +
        sky +
        '" d="M0 0h200v180H0z"/><path fill="' +
        desk +
        '" d="M0 105L200 75V180H0Z"/><ellipse cx="107" cy="144" rx="67" ry="10" fill="#491f0c" opacity=".14"/>' +
        shape +
        '</svg>'
    );
}
// Keep the same crop when a note changes position after a refresh.
function sceneFormat(local) {
    const key = local.split('/').pop().split('.')[0];
    if (
        /^(love|hearts|tapes|dogs|coffeeshop|river|hills|sea|water|train|shanghai|live|sky|sunset|forest|snow|desk)$/.test(
            key,
        )
    )
        return 'landscape';
    if (
        /^(makeup|blush|bouquet|cake|bread|coffee|noodles|kitchen|dumpling|breakfast|puppy|camera|books|room|bloom|running)$/.test(
            key,
        )
    )
        return 'square';
    if (/^(palette|nails|skincare|corgi|alley|rose|dog|night|tea|cloud|music|tokyo|japan)$/.test(key))
        return 'portrait';
    return '';
}
export function cover(e, local = '') {
    const src = fileUrl(e.media);
    if (src) return '<img alt="配图" loading="lazy" src="' + esc(src) + '">';
    if (market(e.app) && !local) return illustration(e);
    if (!local) return '';
    const format =
        local.startsWith('https://') && local.includes('.wikimedia.org/')
            ? 'commons-photo'
            : e.app === 'xhs'
              ? sceneFormat(local)
              : '';
    return (
        '<img class="scene-photo' +
        (format ? ' ' + format : '') +
        '" alt="配图" referrerpolicy="no-referrer" loading="lazy" src="' +
        esc(local) +
        '">'
    );
}
