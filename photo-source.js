// Older versions tried the online gallery before the studio. Keep that preference
// for recommendations when both legacy switches were on.
export function socialSource(prefs = {}) {
    const source = prefs.socialPhotoSource;
    if (source === 'studio' || source === 'gallery') return source;
    return prefs.socialDraw && prefs.onlinePhotos === false ? 'studio' : 'gallery';
}

export function photoSource(p, e) {
    if (e.kind === 'record' && (e.channel === '论坛' || e.channel === '豆瓣小组'))
        return e.pic ? 'gallery' : '';
    if (e.app === 'food' || e.app === 'shop') return 'gallery';
    if (e.app === 'xhs' || e.app === 'weibo') {
        // Both story records and WeChat replies mark their own posts as source.
        // Recommendations can have exactly the same author as a linked post.
        return e.source && !e.background ? 'studio' : socialSource(p.prefs);
    }
    return p.prefs.autoDraw ? 'studio' : '';
}
