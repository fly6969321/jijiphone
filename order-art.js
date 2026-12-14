// Decorative in-app illustrations. No location requests, map tiles or inferred ETA.
export const truck =
    '<svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 16V5h12v11H9m6-8h4l3 5v3h-1.5m-5.5 0h1.5M2 9h5m-6 3h4"/><circle cx="6.5" cy="17" r="2.3"/><circle cx="18.5" cy="17" r="2.3"/></svg>';

export const parcel = `<svg viewBox="0 0 138 96" class="od-parcel" aria-hidden="true">
<defs>
<linearGradient id="od-box" x2="0" y2="1"><stop stop-color="#ffead3"/><stop offset="1" stop-color="#ffae71"/></linearGradient>
<linearGradient id="od-tape" x2="1" y2=".5"><stop stop-color="#ff7530"/><stop offset="1" stop-color="#ff4d13"/></linearGradient>
</defs>
<ellipse cx="74" cy="86" rx="47" ry="6" fill="#c74004" opacity=".23"/>
<g fill="none" stroke="#ffb576" stroke-width="2" stroke-linecap="round"><path d="M4 43h23M11 54h10M17 65h7M121 17h9m-4-4v8"/><path d="M21 15h7m-3.5-3.5v7"/></g>
<path fill="#fff1df" d="M32 25 80 8l41 13-49 20z"/>
<path fill="url(#od-box)" d="m32 25 40 16v46L32 69z"/>
<path fill="#ffb579" d="m72 41 49-20-1 44-48 22z"/>
<path fill="url(#od-tape)" d="m47 19 12-4 42 14v17l-6-1-6 6V34z"/>
<path fill="#fff2dc" d="m37 52 16 7v12l-16-7z"/>
<path d="m40 56 10 4m-10 0 6 2" stroke="#e5a676" stroke-width="1.7"/>
<path d="M81 68q15 5 28-14m-7 2 8-4-1 8" stroke="white" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round" fill="none"/>
</svg>`;

const rider = `<g transform="translate(203 66) rotate(-7)" stroke="#493623" stroke-linecap="round" stroke-width="1.45">
<ellipse cx="0" cy="23" rx="24" ry="3" opacity=".13" fill="#39503c" stroke="none"/>
<g fill="#fff" stroke-width="4"><circle cx="-14" cy="17" r="5.4"/><circle cx="15" cy="17" r="5.4"/></g>
<path fill="#ffcb14" d="M-22 12q3-8 13-7l7 1 4 6h5l5-14-4-2 6-1 7 16q-9-2-10 6H-6q0-8-16-5Z"/>
<rect x="-25" y="-6" width="15" height="12" rx="2" fill="#ffdf34"/><path d="M-24-2h13"/>
<path d="M-7 4 1 5l2 6" stroke-width="5"/><path d="M-9 2q0-15 7-15 5 1 5 15Z" fill="#ffd325"/>
<path d="M0-9 4-3l7-1" fill="none" stroke-width="3"/>
<circle cy="-17" r="7" fill="#ffdfab"/><circle cx="3.5" cy="-17" r=".8" fill="#453222"/>
<path d="M-9-17Q-10-31 2-28q6 1 7 7l3 1v2H-3v4h-5Z" fill="#ffd31f"/>
<path d="m-3-28-3-5m7 5 2-5" stroke-width="2.5" stroke="#ffc000"/>
</g>`;

export const riderIcon = `<svg viewBox="170 34 66 66" width="28" height="28" aria-hidden="true">${rider}</svg>`;

export function routeArt(moving) {
    return `<div class="od-map"><svg viewBox="0 0 380 155" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
<rect width="380" height="155" fill="#e8edf0"/>
<g fill="#dce4e8" transform="rotate(-9 190 80)">
<path d="M-5 40h32v16H-5zM31 40h41v16H31zM2 68h42v23H2zM50 68h23v24H50zM34 101h37v28H34zM90 6h14v24H90zM109 8h34v22h-34zM94 88h37v26H94zM138 87h18v27h-18zM93 122h64v13H93zM263 5h34v23h-34zM310 7h45v22h-45zM321 79h49v32h-49zM272 79h37v12h-37zM278 100h32v20h-32zM178 13h32v23h-32z"/>
<path fill="#c9e9cb" d="M-10 95h36v40h-36zm100-57h70v37H90zm179 91h77v48h-77zM317 34h65v33h-65z"/>
<path stroke="#a5d9ef" stroke-width="19" fill="none" d="M222-60q-14 41 13 84t-7 82q-36 42-19 115"/>
<g fill="none" stroke="white" stroke-width="4">
<path d="M-10 33H160M0 62H79M0 95H79m8 22h79m99-84h135M25 64v86M113 76v42M266-15v193m49-169v188M145-9v46M58 31v30M8 145h410M275 96h96"/>
<path stroke-width="10" d="M-10 81H91m-11-95v192m87-215v212M-28 140h194V74H431M168 48H309V-20"/>
</g>
<path fill="none" stroke="#fff3c8" stroke-width="9" d="M-10 81H90m-9-96v186M168 139v37m0-166v65h249"/>
</g>
<path stroke="white" stroke-width="8" d="M65 99H117V78Q117 67 127 67H210L251 43H311" fill="none" stroke-linejoin="round"/>
<path stroke="#f8b100" stroke-width="4" d="M65 99H117V78Q117 67 127 67H210L251 43H311" fill="none" stroke-linejoin="round" ${moving ? '' : 'stroke-dasharray="7 4"'}/>
<g fill="white" stroke="#eda600" stroke-width="2"><circle cx="65" cy="99" r="4"/><circle cx="311" cy="43" r="4"/></g>
<g fill="#364046"><rect x="49" y="56" rx="10" width="32" height="31"/><path d="m58 85 7 8 7-8"/></g>
<g fill="none" stroke="white" stroke-width="1.8" stroke-linejoin="round"><path d="M57 71v8h16v-8M58 64h14l2 6q-2 5-6 1-3 4-6 0-3 4-6-1zM63 79v-4h4v4"/></g>
<g fill="#14ac87"><rect x="295" y="54" rx="10" width="32" height="31"/><path d="m304 55 7-7 7 7"/></g>
<path d="m301 69 10-9 10 9h-3v9h-5v-6h-4v6h-5v-9z" fill="#fff"/>
${moving ? rider : ''}
</svg><small>配送路线示意</small></div>`;
}
