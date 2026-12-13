// Read local sticker packs without evaluating document content or fetching any
// URLs. Network images are requested only after the user confirms a selection.
import { cleanLabel, webImage } from './sticker-library.js';

const types = {
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    png: 'image/png',
    gif: 'image/gif',
    webp: 'image/webp',
    avif: 'image/avif',
    bmp: 'image/bmp',
};
const docs = ['txt', 'md', 'csv', 'tsv', 'json', 'jsonl', 'docx', 'zip'];
export const stickerAccept = ['image/*', ...docs.map((x) => '.' + x)].join(',');
const basename = (s) =>
    String(s || '')
        .split(/[\\/]/)
        .pop();
const ext = (s) => basename(s).split('.').pop().toLowerCase();
const stem = (s) => basename(s).replace(/\.[^.]+$/, '');
const maxImage = 16 * 1024 * 1024;
const imageType = (name) => (Object.hasOwn(types, ext(name)) ? types[ext(name)] : '');
const validData = /^data:image\/(?:png|jpe?g|gif|webp|avif|bmp);base64,[a-z0-9+\/=\s]+$/i;
const tidy = (s) =>
    String(s || '')
        .trim()
        .replace(/\]\($/, '')
        .replace(/^[\s"'，,:：=|、\[【(（<>!]+|[\s"'，,:：=|、\]】)）<>!]+$/g, '')
        .trim();
function inferred(src) {
    try {
        return cleanLabel(stem(decodeURIComponent(new URL(src).pathname)));
    } catch {
        return '';
    }
}
const unlabel = (s) =>
    tidy(s).replace(/^(?:表情包?|名称|名字|释义|描述|链接|图片|地址|url|name|meaning)\s*[：:=]\s*/i, '');
function fields(s) {
    return unlabel(s)
        .replace(/^\d+[.)、]\s*/, '')
        .split(/\s*(?:\||,|，|\t|::|\s+-\s+)\s*/)
        .map(unlabel)
        .flatMap((t) => t.split(/\s*：\s*/))
        .filter(Boolean);
}
const refPattern =
    /data:image\/(?:png|jpe?g|gif|webp|avif|bmp);base64,[a-z0-9+/=]+|https?:\/\/[^\s"'<>\[\]（）【】，、。；|,)]+/gi;
function textList(text, add, errors) {
    let previous = '';
    for (const line of text.split(/\r?\n|\r/)) {
        if (!line.trim()) continue;
        const matches = [...line.matchAll(refPattern)];
        if (!matches.length) {
            if (/(?:https?:|data:image|file:|javascript:)/i.test(line)) {
                errors.push('图片地址无法识别');
                previous = '';
            } else previous = tidy(line);
            continue;
        }
        for (let i = 0; i < matches.length; i++) {
            const m = matches[i];
            const left = line.slice(i ? matches[i - 1].index + matches[i - 1][0].length : 0, m.index);
            const right = i === matches.length - 1 ? line.slice(m.index + m[0].length) : '';
            const parts = fields(left).concat(fields(right));
            if (!parts.length && previous) parts.push(...fields(previous));
            add(m[0], parts[0], parts.slice(1).join('，'));
            previous = '';
        }
    }
}
const textKey = (obj, keys) => keys.map((key) => obj[key]).find((v) => typeof v === 'string' && v.trim());
const srcKeys = [
    'url',
    'src',
    'link',
    'href',
    'imageUrl',
    'image_url',
    'image',
    'img',
    'path',
    'media',
    'file',
    'dataUrl',
    'data',
    '地址',
    '链接',
    '图片',
    '图片链接',
    '图片地址',
    '表情链接',
    '文件',
];
const nameKeys = [
    'name',
    'label',
    'title',
    'keyword',
    'key',
    'alias',
    'tag',
    '名称',
    '名字',
    '表情名',
    '表情名称',
    '表情包名',
    '表情',
    '关键词',
];
const meaningKeys = [
    'meaning',
    'description',
    'desc',
    'caption',
    'note',
    'interpretation',
    '释义',
    '含义',
    '解释',
    '描述',
    '说明',
    '用途',
    '语义',
    '表情释义',
    'text',
];
function jsonList(value, add, errors, known, fallback = '') {
    const isRef = (s) => typeof s === 'string' && (/^(https?:\/\/|data:image\/)/i.test(s) || known(s));
    if (typeof value === 'string') {
        if (isRef(value)) add(value, fallback);
        else if (/https?:\/\/|data:image\//i.test(value)) textList(value, add, errors);
        return;
    }
    if (!value || typeof value !== 'object') return;
    if (Array.isArray(value)) {
        if (
            value.length >= 2 &&
            value.length <= 3 &&
            value.every((v) => typeof v === 'string') &&
            value.filter(isRef).length === 1
        ) {
            const source = value.find(isRef);
            const [name, meaning] = value.filter((v) => v !== source);
            add(source, name, meaning);
        } else for (const entry of value) jsonList(entry, add, errors, known);
        return;
    }
    let src = srcKeys.map((k) => value[k]).find(isRef);
    if (!src && typeof value.base64 === 'string')
        src = value.base64.startsWith('data:')
            ? value.base64
            : 'data:' + (value.mime || value.mimeType || 'image/png') + ';base64,' + value.base64;
    if (src) {
        const name = textKey(value, nameKeys) || fallback;
        const meaning = textKey(value, meaningKeys) || '';
        add(src, name || meaning, name ? meaning : '');
        return;
    }
    if (['url', 'src', 'imageUrl', '链接', '图片链接'].some((key) => typeof value[key] === 'string'))
        errors.push('图片地址无法识别');
    for (const [key, child] of Object.entries(value)) {
        if (isRef(key) && typeof child === 'string') add(key, child);
        else if (typeof child === 'object' || isRef(child)) jsonList(child, add, errors, known, key);
    }
}
function decode(bytes) {
    const data = new Uint8Array(bytes);
    const enc =
        data[0] === 255 && data[1] === 254
            ? 'utf-16le'
            : data[0] === 254 && data[1] === 255
              ? 'utf-16be'
              : 'utf-8';
    try {
        return new TextDecoder(enc, { fatal: true }).decode(data);
    } catch {
        return new TextDecoder('gb18030').decode(data);
    }
}
async function archive(file) {
    if (!globalThis.JSZip) await import('/lib/jszip.min.js');
    return globalThis.JSZip.loadAsync(await file.arrayBuffer());
}
// Stream one file at a time, including when a ZIP declares a misleading size.
function unpack(entry, type) {
    return new Promise((resolve, reject) => {
        const chunks = [];
        let bytes = 0;
        const reader = entry.internalStream('uint8array');
        reader
            .on('data', (chunk) => {
                bytes += chunk.byteLength;
                if (bytes > maxImage) {
                    reader.pause();
                    reject(Error('压缩包内单个文件过大'));
                    return;
                }
                chunks.push(chunk);
            })
            .on('error', reject)
            .on('end', () => resolve(new Blob(chunks, { type })))
            .resume();
    });
}
const nodes = (root, name) => [...root.getElementsByTagNameNS('*', name)];
const attr = (n, k) => [...n.attributes].find((a) => a.localName === k)?.value;
async function word(file, add, errors) {
    const zip = await archive(file);
    async function xml(path) {
        const item = zip.file(path);
        if (!item) return null;
        const doc = new DOMParser().parseFromString(
            await (await unpack(item, 'application/xml')).text(),
            'application/xml',
        );
        if (doc.querySelector('parsererror') || doc.doctype) throw Error('Word 文档解析失败');
        return doc;
    }
    const doc = await xml('word/document.xml');
    if (!doc) throw Error('请使用有效的 DOCX 文档');
    const rels = await xml('word/_rels/document.xml.rels');
    const targets = new Map(
        rels ? nodes(rels, 'Relationship').map((n) => [attr(n, 'Id'), attr(n, 'Target')]) : [],
    );
    const used = new Set();
    const embedded = (path, name, meaning) => {
        const img = zip.file(path);
        if (!img || !imageType(path)) return false;
        used.add(path);
        add({ load: () => unpack(img, imageType(path)), key: path }, name || stem(path), meaning);
        return true;
    };
    let last = '';
    const text = (n) =>
        nodes(n, 't')
            .map((t) => t.textContent)
            .join('')
            .trim();
    // Treat a table row as a single record even when its label is in another cell.
    const groups = nodes(doc, 'p').map((n) => {
        let parent = n.parentElement;
        while (parent && parent.localName !== 'tr') parent = parent.parentElement;
        return parent || n;
    });
    for (const group of new Set(groups)) {
        const parts =
            group.localName === 'tr' ? nodes(group, 'tc').map(text).filter(Boolean) : fields(text(group));
        const label = parts.find((t) => !webImage(t)) || '';
        let contains = false;
        const refs = [...nodes(group, 'blip'), ...nodes(group, 'imagedata'), ...nodes(group, 'hyperlink')];
        const props = nodes(group, 'docPr');
        for (const [i, node] of refs.entries()) {
            const target = targets.get(attr(node, 'embed') || attr(node, 'link') || attr(node, 'id'));
            if (!target) continue;
            const alt = props[i] && (attr(props[i], 'descr') || attr(props[i], 'title'));
            const name =
                (node.localName === 'hyperlink' && !webImage(text(node)) && text(node)) || label || last || alt;
            const meaning =
                parts
                    .slice(1)
                    .filter((t) => !webImage(t))
                    .join('，') || (alt === name ? '' : alt);
            if (webImage(target)) {
                add(target, name, meaning);
                contains = true;
            } else {
                const path = target.startsWith('/') ? target.slice(1) : 'word/' + target.replace(/^\.\//, '');
                if (embedded(path, name, meaning)) contains = true;
            }
        }
        if (!contains) {
            const raw = group.localName === 'tr' ? parts.join('|') : text(group);
            if (/https?:\/\/|data:image\//i.test(raw)) {
                textList((last ? last + '\n' : '') + raw, add, errors);
                last = '';
            } else last = raw.trim();
        } else last = '';
    }
    for (const path of Object.keys(zip.files))
        if (!used.has(path) && path.startsWith('word/media/')) embedded(path);
}
export async function readStickerFiles(files) {
    const items = [],
        errors = [],
        seen = new Set();
    let packId = 0;
    async function group(inputs) {
        const scope = packId++;
        const pictures = new Map();
        for (const f of inputs) if (imageType(f.name)) pictures.set(f.name, f);
        const lookup = (s) => pictures.get(s.replace(/^\.\//, '')) || pictures.get(basename(s));
        const consumed = new Set();
        for (const f of inputs) {
            if (imageType(f.name)) continue;
            const type = ext(f.name);
            const start = items.length;
            const before = errors.length;
            function add(src, name, meaning) {
                let load, url, key;
                if (src?.load) {
                    load = src.load;
                    key = scope + '::' + f.name + '::' + src.key;
                } else if (typeof src === 'string' && validData.test(src)) {
                    key = src;
                    load = async () => {
                        const [mime, data] = src.split(/;base64,/i);
                        const raw = atob(data);
                        return new Blob([Uint8Array.from(raw, (c) => c.charCodeAt(0))], {
                            type: mime.slice(5).replace(/jpg$/i, 'jpeg'),
                        });
                    };
                } else if ((url = webImage(src))) {
                    key = url;
                    name ||= inferred(url);
                } else if (typeof src === 'string' && lookup(src)) {
                    const pic = lookup(src);
                    consumed.add(pic);
                    load = pic.load;
                    key = scope + '::' + pic.name;
                    name ||= stem(pic.name);
                } else {
                    errors.push(f.name + ' 中有无效图片');
                    return;
                }
                const label = cleanLabel(name) || '表情';
                if (seen.has(key + '\n' + label)) return;
                seen.add(key + '\n' + label);
                items.push({ name: label, meaning: cleanLabel(meaning), load, url, source: f.name });
            }
            try {
                if (!docs.includes(type)) throw Error('不支持该格式');
                const file = await f.load();
                if (type === 'docx') await word(file, add, errors);
                else if (type === 'zip') {
                    const zip = await archive(file);
                    const entries = Object.values(zip.files).filter(
                        (x) =>
                            !x.dir &&
                            !/(^|\/)(?:__MACOSX|\.)/.test(x.name) &&
                            ext(x.name) !== 'zip' &&
                            (imageType(x.name) || docs.includes(ext(x.name))),
                    );
                    await group(
                        entries.map((entry) => ({
                            name: entry.name,
                            load: () => unpack(entry, imageType(entry.name)),
                        })),
                    );
                } else {
                    const text = decode(await file.arrayBuffer());
                    if (type === 'json' || type === 'jsonl' || /^\s*[[{]/.test(text)) {
                        try {
                            jsonList(JSON.parse(text), add, errors, lookup);
                        } catch {
                            for (const row of text.split(/\r?\n/).filter((t) => t.trim())) {
                                try {
                                    jsonList(JSON.parse(row), add, errors, lookup);
                                } catch {
                                    textList(row, add, errors);
                                }
                            }
                        }
                    } else textList(text, add, errors);
                }
                if (items.length === start && errors.length === before)
                    errors.push(f.name + ' 没有识别到图片或链接');
            } catch (e) {
                errors.push(f.name + ' 读取失败，请检查文件格式或加密设置');
            }
        }
        for (const pic of inputs)
            if (imageType(pic.name) && !consumed.has(pic))
                items.push({
                    name: cleanLabel(stem(pic.name)) || '表情',
                    meaning: '',
                    source: pic.name,
                    load: pic.load,
                });
    }
    await group(
        [...files].map((file) => ({
            name: file.name,
            load: async () =>
                file.type || !imageType(file.name) ? file : file.slice(0, file.size, imageType(file.name)),
        })),
    );
    return { items, errors };
}
