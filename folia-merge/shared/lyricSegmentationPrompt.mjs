// shared/lyricSegmentationPrompt.mjs
// The one description of the lyric word-segmentation exchange format, shared by the renderer
// (src/services/lyricSegmentationAi.ts, src/utils/lyrics/lyricSegmentationRecord.ts), the Vercel
// route and the Worker: the model is asked for the same text the "copy and paste" path asks for.
//
// Format: one lyric line per row; segments separated by '/'; a space belongs to the segment before
// it. A model that drops or moves a space is still usable — realignSegmentsToText() re-attaches the
// line's real characters by matching the visible (non-whitespace) characters in order.

/** The delimiter between two segments of a line. */
export const SEGMENTATION_DELIMITER = '/';

/**
 * Rebuilds `boundaries` against the real `text`, returning a split whose segments join back to
 * exactly `text`, or null when the boundaries cannot be matched (different words, missing segments).
 *
 * Whitespace is attached as the format says: runs before a segment go to the segment before it,
 * runs inside a segment stay inside it, and a run before the first segment stays with the first.
 */
export const realignSegmentsToText = (boundaries, text) => {
    if (!Array.isArray(boundaries) || typeof text !== 'string' || text.length === 0) return null;

    const visible = [];
    for (const boundary of boundaries) {
        if (typeof boundary !== 'string') return null;
        const chars = Array.from(boundary).filter(char => !/\s/u.test(char));
        if (chars.length === 0) return null;
        visible.push(chars.join(''));
    }

    const expected = Array.from(text).filter(char => !/\s/u.test(char)).join('');
    if (visible.join('') !== expected) return null;

    const chars = Array.from(text);
    const result = new Array(visible.length).fill('');
    let cursor = 0;

    for (let index = 0; index < visible.length; index += 1) {
        const target = Array.from(visible[index]);
        let matched = 0;

        while (cursor < chars.length && /\s/u.test(chars[cursor])) {
            if (index === 0) result[index] += chars[cursor];
            else result[index - 1] += chars[cursor];
            cursor += 1;
        }

        while (cursor < chars.length && matched < target.length) {
            const char = chars[cursor];
            if (!/\s/u.test(char)) matched += 1;
            result[index] += char;
            cursor += 1;
        }
    }

    while (cursor < chars.length) {
        result[result.length - 1] += chars[cursor];
        cursor += 1;
    }

    return result.join('') === text ? result : null;
};

/**
 * The full prompt a user copies into a model site: instructions plus the lines, one per row, each
 * pre-split by the host's default segmenter as an example of the answer's shape.
 */
export const buildSegmentationManualPrompt = (lines) => {
    const rows = Array.isArray(lines) ? lines : [];
    return [
        'Split each lyric line into word segments. Keep every character, add no characters.',
        "Separate segments with '/' and keep one lyric line per row.",
        'A space belongs to the segment before it. Do not translate, correct or reorder anything.',
        'Answer with the rows only, no numbering, no explanation, no code fences.',
        '',
        'Lyrics:',
        ...rows.map(line => String(line ?? '')),
    ].join('\n');
};
