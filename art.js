import { portrait } from './social.js';
import { fileUrl } from './attachments.js';
import { glyphs } from './glyphs.js';
import { hash } from './engine.js';

export const phoneVersion = '0.21.16';
export const esc = (x) =>
    String(x ?? '').replace(
        /[&<>"']/g,
        (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
    );
export const icon = (name, size = 22, w = 1.85) =>
    `<svg aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${w}" stroke-linejoin="round" stroke-linecap="round">${glyphs[name] || ''}</svg>`;
export const chick = `<svg viewBox="0 0 72 72" aria-hidden="true"><path fill="#ffe178" stroke="#784831" stroke-width="2.5" d="M13 65Q-3 34 20 21Q26 17 34 17C20 3 37 3 39 13C48 1 58 12 44 18Q69 24 64 56Q63 62 59 66Z"/><g fill="#52331f"><ellipse cx="24" cy="35" rx="2.7" ry="4"/><ellipse cx="47" cy="35" rx="2.7" ry="4"/></g><g fill="#ff9471"><ellipse cx="18" cy="42" rx="5" ry="3.6"/><ellipse cx="53" cy="42" rx="5" ry="3.6"/></g><path fill="#ff9c3d" stroke="#895330" stroke-width="1.6" d="M29 40Q36 34 42 40Q35 48 29 40Z"/><rect x="24" y="46" width="24" height="23" rx="5" fill="#829aa4" stroke="#543937" stroke-width="2"/><circle cx="30" cy="52" r="2" fill="#243d51"/><path d="M17 50Q34 52 24 61Q17 62 15 58M55 50Q39 52 48 61Q55 62 57 58" fill="#ffe989" stroke="#784831" stroke-linecap="round" stroke-width="2"/></svg>`;
export const wechat = `<svg viewBox="0 0 64 64" aria-hidden="true"><path fill="#fff" d="M15 42 13 49 21 45C23 46 26 46 28 46 24 31 38 23 47 24 44 10 22 6 11 18 4 26 6 36 15 42Z"/><path fill="#fff" d="M50 52 56 55 54 49C66 38 56 25 43 26 31 26 23 38 30 47 34 53 42 55 50 52Z"/><g fill="#0cc95a"><circle cx="20" cy="24" r="2.4"/><circle cx="34" cy="24" r="2.4"/><circle cx="38" cy="36" r="2"/><circle cx="49" cy="36" r="2"/></g></svg>`;
// WeChat Discover's outlined Moments mark. Each spoke is tangent to
// the centre opening and meets the next one at a 45-degree angle.
export const aperture = `<svg viewBox="-12 -12 24 24" fill="none" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${[
    '#6667ef', '#447ff4', '#10aeff', '#08c6b1', '#68c926', '#e7cc0b', '#ffa139', '#f96358',
].map((stroke, i) => `<path stroke="${stroke}" transform="rotate(${i * 45})" d="M4.29 1.78V-10.35A11.2 11.2 0 0 1 10.35-4.29"/>`).join('')}</svg>`;
export const albumIcon = `<svg viewBox="0 0 64 64" aria-hidden="true">${[
    '#ffac04', '#ff6737', '#ef3977', '#a55acb', '#547ff1', '#20bbdd', '#47cb68', '#d4dd10',
].map((fill, i) => `<rect x="24.2" y="2" width="15.6" height="28" rx="7.8" fill="${fill}" fill-opacity=".81" transform="rotate(${i * 45} 32 32)"/>`).join('')}</svg>`;
// Layered vector seascape, drawn locally. The same artwork also serves as a contact portrait.
export function sea(which = 0) {
    const colors =
        [
            ['#374578', '#8d8ac3', '#ffad96', '#ffe5b6', '#6e81af', '#344775', '#172547'],
            ['#215878', '#5ea9c6', '#fec797', '#ffebcb', '#4d99a7', '#246275', '#143654'],
            ['#12192d', '#333763', '#986e95', '#ffc69f', '#414b77', '#262e53', '#10152d'],
        ][which] || [];
    const [a, b, c, d, e, f, g] = colors;
    let seed = 123;
    const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const many = (count, paint) => Array.from({ length: count }, (_, i) => paint(i)).join('');
    const str = `<svg xmlns="http://www.w3.org/2000/svg" width="430" height="860" viewBox="0 0 430 860" preserveAspectRatio="xMidYMid slice">
    <defs>
    <linearGradient id="sky" x2="0" y2="1"><stop stop-color="${a}"/><stop offset=".44" stop-color="${b}"/><stop offset=".84" stop-color="${c}"/><stop offset="1" stop-color="${d}"/></linearGradient>
    <linearGradient id="o" x2="0" y2="1"><stop stop-color="${c}"/><stop offset=".23" stop-color="${e}"/><stop offset="1" stop-color="${g}"/></linearGradient>
    <radialGradient id="light"><stop stop-color="#fff4ce" stop-opacity=".9"/><stop offset="1" stop-color="${c}" stop-opacity="0"/></radialGradient>
    </defs>
    <path fill="url(#sky)" d="M0 0H430V500H0Z"/>
    <circle cx="284" cy="426" r="210" fill="url(#light)"/>
    ${many(62, () => `<circle cx="${rand() * 430}" cy="${rand() * 310}" fill="#fff" opacity="${rand() * 0.65}" r="${rand() * 1.2}"/>`)}
    <circle cx="284" cy="426" r="31" fill="#fff8dd"/>
    ${many(18, () => `<path fill="${d}" opacity="${0.12 + rand() * 0.28}" transform="translate(${rand() * 590 - 140} ${290 + rand() * 160}) scale(${rand() + 0.3})" d="M0 0L55-3Q75-10 81-6Q109-15 120-6L213 0Z"/>`)}
    <path fill="${a}" opacity=".5" d="M0 480V410L90 430 140 453 164 451 196 461 226 465 250 476 389 440 430 430V485Z"/>
    <path fill="${f}" d="M0 480V440L90 456 111 453 170 473 263 481 360 463 430 452V490Z"/>
    <path fill="url(#o)" d="M0 480H430V860H0Z"/>
    ${many(210, () => `<rect x="${rand() * 460 - 30}" y="${480 + rand() * 357}" height="${rand() * 1.7 + 0.2}" width="${rand() * 67 + 3}" rx="2" fill="${rand() > 0.4 ? a : d}" opacity="${rand() * 0.43}"/>`)}
    ${many(119, () => {
        const y = rand() * 204;
        return `<rect x="${261 + (rand() - 0.5) * (0.4 * y + 30)}" y="${480 + y}" width="${rand() * 43 + 2}" height="${rand() * 2 + 0.5}" rx="1" fill="#fff3bf" opacity="${0.86 - y / 295}"/>`;
    })}
    <g fill="none" stroke="${g}" stroke-linecap="round" stroke-width="2.2">${[
        [201, 356, 1],
        [156, 377, 0.72],
        [237, 337, 0.6],
        [179, 321, 0.48],
    ]
        .map(
            ([x, y, r]) => `<path transform="translate(${x} ${y}) scale(${r})" d="M-13 -5 Q-4 -5 0 1 Q4-7 12-8"/>`,
        )
        .join('')}</g>
    <path fill="${f}" d="M0 455L70 472 108 487 159 506 182 511 176 518 129 510 0 523Z"/>
    <path fill="${g}" d="M0 540L35 515 61 509 89 514 98 526 130 528 169 554 188 557 213 571 209 582 190 580 164 575 117 596 0 637Z"/>
    <g transform="translate(90 505)">
    <path d="M-18 10L-10-72H11L18 24Z" fill="#fdf0d3"/><path fill="${e}" d="M-18 20L-11-72H1L-3 21Z"/>
    <path fill="#c86151" d="M-13-46H13L15-29H-15Z"/>
    <path fill="${g}" d="M-16-70H16V-76H11V-92H16L1-104V-111H-1V-104L-16-92H-11V-76H-16Z M-3 8V-10H3V8Z M-3-53V-61H3V-53Z"/>
    <path fill="#ffeeb8" d="M-8-89H8V-76H-8Z"/><circle cy="-82" r="27" fill="url(#light)"/>
    <path d="M-54 19V-2H-16V20" fill="#ecb799"/><path d="M-60 1L-42-16H-15L-8 1Z" fill="#9e5052"/>
    </g>
    <path fill="${g}" d="M430 565L382 596 332 619 305 659 262 668 219 718 0 669V860H430Z"/>
    ${many(55, () => {
        const x = 210 + rand() * 245;
        return `<path fill="${g}" transform="translate(${x} ${752 - (x - 188) * 0.71}) scale(${rand() + 0.4})" d="M0 5V-104L-14-57H-9L-23-23H-17L-33 6H32L15-23H23L9-57H14L0-104Z"/>`;
    })}
    <path fill="${g}" d="M0 590L77 630 181 712 260 742 295 860H0Z"/></svg>`;
    return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(str).replaceAll("'", '%27');
}
export const walls = [0, 1, 2].map(sea);
export function avatar(name, phone, size = 42) {
    const c = phone.ctx();
    const char = name === phone.main && c.groupId == null ? c.characters?.[c.characterId] : null;
    const persona = phone.persona?.user_avatar || c.userAvatar;
    const own = name === phone.me;
    const defaultUrl = own
        ? persona && c.getThumbnailUrl?.('persona', persona)
        : char?.avatar && char.avatar !== 'none' && c.getThumbnailUrl?.('avatar', char.avatar);
    const custom = fileUrl(phone.profile(name).avatar);
    const url = custom || (defaultUrl && /^(?:\.\/|\/)?thumbnail\?/.test(defaultUrl) ? defaultUrl : '');
    const variant = parseInt(hash(name), 36) % 3;
    const isMe = name === phone.me;
    return `<span class="av" style="--sz:${size}px;background-color:${['#f4c089', '#94a7bd', '#f1b9ad'][variant]};">${url ? `<img alt="" src="${esc(url)}">` : isMe ? chick : `<img alt="" loading="lazy" src="${esc(portrait(name))}">`}</span>`;
}

export const btn = (action, title, body, arg = '', cl = '') =>
    `<button type="button" class="${cl}" data-act="${action}" data-arg="${esc(arg)}" aria-label="${esc(title)}" title="${esc(title)}">${body}</button>`;

export function photoCredit(item) {
    if (!item) return '';
    const link = (href, label) =>
        '<a href="' + esc(href) + '" target="_blank" rel="noreferrer noopener">' + esc(label) + '</a>';
    return (
        '<div class="photo-credit">' +
        link('https://commons.wikimedia.org/?curid=' + item.id, item.artist || 'Wikimedia Commons') +
        ' · ' +
        (item.link ? link(item.link, item.license) : esc(item.license)) +
        '</div>'
    );
}
