import { hash } from './engine.js';
import { groupThread } from './inbox.js';
import { fileUrl } from './attachments.js';

const list = (value) => (Array.isArray(value) ? value : []);

// Old chats only know their own backgrounds. Collect them as their owner visits
// the album, without restoring pictures the owner has removed in another chat.
export function wallpaperAlbum(p) {
    if (p.guest || !p.current()) return [];
    const { wallpaper, removedWallpapers } = p.prefs;
    const wallpapers = list(p.prefs.wallpapers);
    const removed = new Set(list(removedWallpapers));
    const paths = new Set();
    const add = (src) => {
        const path = typeof src === 'string' && fileUrl(src);
        if (path && !removed.has(hash(path))) paths.add(path);
    };
    wallpapers.forEach(add);
    add(wallpaper);
    for (const profile of p.db.profiles) if (profile?.owner === p.me) add(profile.background);
    const photos = [...paths];
    if (photos.length !== wallpapers.length || photos.some((src, i) => src !== wallpapers[i]))
        p.setup({ wallpapers: photos });
    return photos;
}

export function removeWallpaper(p, src) {
    if (p.guest || !p.current() || !src) return;
    const photos = wallpaperAlbum(p);
    if (!photos.includes(src)) return;
    p.setup({
        wallpapers: photos.filter((path) => path !== src),
        removedWallpapers: [...list(p.prefs.removedWallpapers), hash(src)],
    });
}

// Keep the album and home wallpaper in account settings. A selected profile
// picture, chat background or cover belongs only to this chat and persona.
export function applyPhoto(p, kind, who, src) {
    if (!p.enabled || p.guest || !p.current()) return false;
    if (src !== '' && !wallpaperAlbum(p).includes(src)) return false;
    if (kind === 'wall') {
        p.setup(src ? { wall: 'custom', wallpaper: src } : { wall: 0, wallpaper: '' });
    } else {
        if (!who || !['background', 'groupBackground', 'avatar', 'momentCover'].includes(kind)) return false;
        if (kind === 'groupBackground' && !groupThread(p, who).at(-1)?.member) return false;
        const profile = p.profile(who, true);
        if (src) profile[kind] = src;
        else delete profile[kind];
        p.save();
    }
    return true;
}

export function applyWallpaper(p, who, src) {
    return applyPhoto(p, who ? 'background' : 'wall', who, src);
}
