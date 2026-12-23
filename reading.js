import { hash, storyText, stripTags } from './engine.js';

export const proseKey = (row) => row && hash(stripTags(storyText(row)));

// Re-read the current branch on tap. A later reply replaces the preview,
// even when two floors begin with the exact same text.
export function latestStory(rows, after, through) {
    for (let i = Math.min(through, rows.length - 1); i > after; i--) {
        const row = rows[i];
        if (!row || row.is_user || row.is_system) continue;
        const preview = stripTags(storyText(row))
            .replace(/<!--[\s\S]*?-->|<(think|thinking|reasoning|script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, '')
            .replace(/<[^>]*>/g, ' ')
            .replace(/\s+/g, ' ')
            .trim();
        if (preview && !/^[. …]+$/.test(preview)) return { index: i, preview: preview.slice(0, 100) };
    }
    return null;
}
