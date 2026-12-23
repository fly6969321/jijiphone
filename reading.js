import { hash, storyText, stripTags } from './engine.js';

export const proseKey = (row) => row && hash(stripTags(storyText(row)));
export const storyLabel = (stories) =>
    stories.length > 1 ? stories.length + ' 条新剧情' : stories[0]?.preview || '';

// One entry per floor, even when the host announces the same reply twice.
// Derive from the active chat so deleted alternatives cannot remain in a badge.
export function newStories(rows, after, through) {
    const entries = [];
    for (let i = after + 1; i <= through && i < rows.length; i++) {
        const row = rows[i];
        if (!row || row.is_user || row.is_system) continue;
        const preview = stripTags(storyText(row))
            .replace(/<!--[\s\S]*?-->|<(think|thinking|reasoning|script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, '')
            .replace(/<[^>]*>/g, ' ')
            .replace(/\s+/g, ' ')
            .trim();
        if (preview && !/^[. …]+$/.test(preview)) entries.push({ index: i, preview: preview.slice(0, 100) });
    }
    return entries;
}
