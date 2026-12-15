import { uid } from './engine.js';

export const fileUrl = (src, voice = false) => {
    if (!voice && typeof src === 'string') {
        const studio =
            /^\/?(user\/images|images\/user)\/(?:([^/?#\\]+)\/)?(sdg_\d+_[a-z\d-]+\.(?:jpe?g|png|gif|webp))$/i.exec(
                src,
            );
        if (studio) {
            try {
                const folder = decodeURIComponent(studio[2] || '');
                if (folder === '.' || folder === '..' || /[\/\\\x00-\x1f]/.test(folder)) return '';
                return '/' + studio[1] + '/' + (folder ? encodeURIComponent(folder) + '/' : '') + studio[3];
            } catch {
                return '';
            }
        }
    }
    const hit = /^\/user\/files\/jjphone-[a-z\d-]+\.(jpg|png|gif|webp|ogg|webm|m4a|mp3|wav)$/i.exec(String(src));
    return hit && voice === /^(ogg|webm|m4a|mp3|wav)$/.test(hit[1]) ? hit[0] : '';
};
export function loadImage(src) {
    return new Promise((resolve, reject) => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = () => reject(Error('图片无法打开'));
        img.src = src;
    });
}
export function asData(blob) {
    return new Promise((resolve, reject) => {
        const r = new FileReader();
        r.onload = () => resolve(r.result);
        r.onerror = () => reject(Error('文件读取失败'));
        r.readAsDataURL(blob);
    });
}
const encode = (canvas, type, quality) => new Promise((resolve) => canvas.toBlob(resolve, type, quality));
let canEncodeWebP = true;
async function encodeImage(canvas, mode) {
    const standard = await encode(
        canvas,
        mode === 'sticker' ? 'image/png' : 'image/jpeg',
        mode === 'photo' ? 0.86 : 0.88,
    );
    if (!standard?.size) throw Error('图片压缩失败');
    if (mode === 'photo' && canEncodeWebP) {
        // Compare at the same dimensions. Keep JPEG for marginal gains and
        // for browsers that silently return PNG for an unsupported encoder.
        const webp = await encode(canvas, 'image/webp', 0.88).catch(() => null);
        if (webp?.type === 'image/png') canEncodeWebP = false;
        if (webp?.type === 'image/webp' && webp.size && webp.size <= standard.size * 0.9) return webp;
    }
    return standard;
}
export async function prepareImage(file, mode) {
    if (!/^image\/(jpeg|png|bmp|webp|gif|avif)$/i.test(file.type) || file.size > 16 * 1024 * 1024)
        throw Error('请选 16 MB 以内的常用图片格式');
    const tmp = URL.createObjectURL(file);
    let canvas;
    try {
        const img = await loadImage(tmp);
        const side = { avatar: 360, sticker: 480, photo: 1440, background: 1200, wallpaper: 1920 }[mode] || 1200;
        let w = img.naturalWidth,
            h = img.naturalHeight;
        if (w * h > 48000000) throw Error('分辨率过高，请裁小一点');
        if (mode === 'sticker' && ['image/gif', 'image/webp'].includes(file.type) && file.size <= 8 * 1024 * 1024)
            return file;
        if (mode === 'sticker' && file.type === 'image/gif') throw Error('GIF 超过酒馆文件上传大小，请先压缩');
        const sw = mode === 'avatar' ? Math.min(w, h) : w,
            sh = mode === 'avatar' ? sw : h;
        const scale = Math.min(1, side / Math.max(sw, sh));
        canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(sw * scale));
        canvas.height = Math.max(1, Math.round(sh * scale));
        const ctx = canvas.getContext('2d');
        if (mode !== 'sticker') {
            ctx.fillStyle = 'white';
            ctx.fillRect(0, 0, canvas.width, canvas.height);
        }
        ctx.drawImage(img, (w - sw) / 2, (h - sh) / 2, sw, sh, 0, 0, canvas.width, canvas.height);
    } finally {
        URL.revokeObjectURL(tmp);
    }
    try {
        return await encodeImage(canvas, mode);
    } finally {
        canvas.width = canvas.height = 0;
    }
}
export async function saveFile(p, blob) {
    const types = {
        'image/jpeg': 'jpg',
        'image/webp': 'webp',
        'image/png': 'png',
        'image/gif': 'gif',
        'audio/webm': 'webm',
        'audio/ogg': 'ogg',
        'audio/mp4': 'm4a',
        'audio/x-m4a': 'm4a',
        'audio/mpeg': 'mp3',
        'audio/wav': 'wav',
        'audio/x-wav': 'wav',
    };
    const ext = types[blob.type.split(';')[0]];
    if (!ext || !blob.size || blob.size > 8 * 1024 * 1024) throw Error('文件为空、格式不支持或超过 8 MB');
    const name = 'jjphone-' + uid() + '.' + ext;
    const data = (await asData(blob)).split(',')[1];
    const r = await fetch('/api/files/upload', {
        method: 'POST',
        headers: p.ctx().getRequestHeaders(),
        body: JSON.stringify({ name, data }),
    });
    if (!r.ok) throw Error('未能存到酒馆，请检查文件限制');
    const { path } = await r.json();
    if (path !== '/user/files/' + name) throw Error('酒馆文件路径异常');
    return path;
}
// The host accepts one quietImage. Multiple explicitly selected pictures are
// combined locally in send order, without an extra inference request.
export async function visionInput(batch) {
    const src = batch.filter((x) => x?.vision && x.format === 'photo').map((x) => fileUrl(x.media));
    if (!src.length) return null;
    if (src.some((x) => !x)) throw Error('图片不可用');
    if (src.length === 1) return src[0];
    const w = Math.ceil(Math.sqrt(src.length)),
        h = Math.ceil(src.length / w),
        cell = Math.floor(1600 / w);
    const sheet = document.createElement('canvas');
    sheet.width = cell * w;
    sheet.height = cell * h;
    try {
        const c = sheet.getContext('2d');
        c.fillStyle = 'white';
        c.fillRect(0, 0, sheet.width, sheet.height);
        for (let i = 0; i < src.length; i++) {
            const img = await loadImage(src[i]),
                scale = (cell - 8) / Math.max(img.width, img.height);
            const a = img.width * scale,
                b = img.height * scale;
            c.drawImage(
                img,
                (i % w) * cell + (cell - a) / 2,
                Math.floor(i / w) * cell + (cell - b) / 2,
                a,
                b,
            );
        }
        return sheet.toDataURL('image/jpeg', 0.84);
    } finally {
        sheet.width = sheet.height = 0;
    }
}
