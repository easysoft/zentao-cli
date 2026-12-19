const maxHunks = 3;
const maxLines = 8;
const maxWidth = 160;
const maxEdits = 1024;

function firstDifference(a: string, b: string, start = 0): number {
    let index = start;
    while (index < a.length && a.charCodeAt(index) === b.charCodeAt(index)) index++;
    return index;
}

// The HTML embeds the entire command registry on one line. Show the changed
// text on both sides even when it follows a very long common prefix.
function preview(line: string, lines: string[]): string {
    let start = 1;
    if (line.length > maxWidth && (line[0] === '-' || line[0] === '+')) {
        const opposite = line[0] === '-' ? '+' : '-';
        for (const other of lines) {
            if (other[0] === opposite) start = Math.max(start, firstDifference(line, other, 1) - 50);
        }
    }
    const end = start + maxWidth;
    const text = line.slice(start, end).replaceAll('\r', '\\r');
    return line[0] + (start > 1 ? '…' : '') + text + (end < line.length ? '…' : '');
}

export function referenceDiff(path: string, current: string, next: string): string | undefined {
    if (current === next) return;
    const hunks = Bun.diff.hunks(current, next, { context: 1, maxEditLength: maxEdits });
    if (!hunks) {
        const line = current.slice(0, firstDifference(current, next)).split('\n').length;
        return `Stale ${path}:${line} (more than ${maxEdits} added or removed lines, diff omitted)`;
    }

    const first = hunks[0];
    const line = first.oldStart + first.lines.findIndex(text => !text.startsWith(' '));
    const result = [`Stale ${path}:${line}`];
    for (const hunk of hunks.slice(0, maxHunks)) {
        const { oldStart, oldLines, newStart, newLines, lines } = hunk;
        result.push(`@@ -${oldStart},${oldLines} +${newStart},${newLines} @@`);
        const shown = lines.slice(0, maxLines);
        result.push(...shown.map(text => preview(text, shown)));
        if (lines.length > maxLines) result.push(`… omitted lines: ${lines.length - maxLines}`);
    }
    if (hunks.length > maxHunks) result.push(`… omitted hunks: ${hunks.length - maxHunks}`);
    return result.join('\n');
}
