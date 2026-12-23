// Decorative artwork for the chat cards only. No location is sent to a map service.
import { hash } from './engine.js';
import { esc } from './art.js';

const streetPlan = esc(new URL('./icons/neighborhood.svg', import.meta.url).href);
const pin = `<svg class="place-marker" viewBox="0 0 36 44" aria-hidden="true">
    <ellipse cx="18" cy="39" rx="8" ry="2.6" fill="#24402c" opacity=".22"/>
    <path fill="#08b86a" stroke="white" stroke-width="1.8" d="M18 40C16 40 3 24 3 16a15 15 0 1 1 30 0C33 24 20 40 18 40Z"/>
    <circle cx="18" cy="16" r="6.5" fill="#fff"/>
</svg>`;
export function placeArt(name) {
    const crop = parseInt(hash(name), 36) % 5;
    return '<span aria-hidden="true" class="place-plan district-' + crop + '">' +
        '<img decoding="async" loading="lazy" alt="" src="' + streetPlan + '">' + pin + '</span>';
}

const envelope = `<rect x="3" y="5" width="34" height="39" rx="3.5" fill="#d7352b"/>
    <path fill="#fb5745" d="M3 9Q3 5 7 5h26q4 0 4 4v10Q20 28 3 19Z"/>
    <path d="M4 18Q20 27 36 18" fill="none" stroke="#ffa267" stroke-width="1"/>
    <path d="M3 21Q19 31 37 21V40Q37 44 33 44H7Q3 44 3 40Z" fill="#ee4234"/>`;
const opened = `<path d="M3 16V11L18 2q2-1 4 0l15 9v21H3Z" fill="#d65c48"/>
    <rect x="6" y="9" width="28" height="22" rx="2" fill="#ffe1a6"/>
    <path stroke="#e8b46b" stroke-width="1.3" d="M10 13h20m-20 4h14"/>
    <path fill="#f77158" d="M3 17Q20 26 37 17V40Q37 44 33 44H7Q3 44 3 40Z"/>
    <path fill="none" stroke="#ffb677" d="M4 18Q20 27 36 18"/>`;
const symbols = {
    pending: '<path d="M16.5 18.2 20 22.4l3.5-4.2M16.5 22.5h7m-7 2.6h7M20 22v6"/>',
    accept: '<path d="m15.5 23 3.1 3.2 6-6.6"/>',
    refund: '<path d="m18.5 18.6-3.3 3.3 3.3 3.2m-3.3-3.2h5.4q4.3 0 4.3 5.5"/>',
};
const arrows = {
    pending: 'M9 16h20l-6-6m8 14H11l6 6',
    accept: 'm10.5 20 6.8 6.7L30 13.6',
    refund: 'm17.5 10-8 8 8 8m-8-8h12c6 0 9 4 9 11',
};
export function paymentArt(red, receipt = 'pending') {
    const state = receipt === 'accept' || receipt === 'refund' ? receipt : 'pending';
    if (!red) return `<svg class="transfer-mark" viewBox="0 0 40 40" fill="none" stroke="currentColor" stroke-width="1.9" aria-hidden="true">
        <circle cx="20" cy="20" r="18.5"/>
        <path d="${arrows[state]}" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
    return `<svg class="packet-mark" viewBox="0 0 40 46" aria-hidden="true">
        ${state === 'accept' ? opened : envelope}
        <circle cx="20" cy="23" r="8.2" fill="#edaa47" stroke="#b93825" stroke-opacity=".45"/>
        <circle cx="20" cy="22.3" r="7.4" fill="#ffdf85" stroke="#ffeca6"/>
        <g fill="none" stroke="#b74b24" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round">${symbols[state]}</g>
    </svg>`;
}
