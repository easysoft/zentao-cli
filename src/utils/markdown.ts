import type { RuleInline } from 'markdown-it/lib/parser_inline.mjs';
import { ZentaoError } from '../errors.js';
import { isLocalImageSource } from './image-source.js';

/** Accept file destinations specifically inside inline images, using Markdown's own label and title parsers. */
const fileImage: RuleInline = (state, silent) => {
    const { src, pos, posMax, md } = state;
    if (!src.startsWith('![', pos)) return false;
    const labelEnd = md.helpers.parseLinkLabel(state, pos + 1, false);
    if (labelEnd < 0 || src[labelEnd + 1] !== '(') return false;
    const skipSpace = (from: number) => {
        while (from < posMax && /[ \t\n]/.test(src[from])) from++;
        return from;
    };
    const start = skipSpace(labelEnd + 2);
    const destination = md.helpers.parseLinkDestination(src, start, posMax);
    if (!destination.ok || !(isLocalImageSource(destination.str) || /^file:\d+$/i.test(destination.str))) return false;
    let end = skipSpace(destination.pos);
    let title = '';
    if (end > destination.pos && src[end] !== ')') {
        const parsed = md.helpers.parseLinkTitle(src, end, posMax);
        if (!parsed.ok) return false;
        title = parsed.str;
        end = skipSpace(parsed.pos);
    }
    if (end >= posMax || src[end] !== ')') return false;
    if (!silent) {
        const token = state.push('image', 'img', 0);
        const bracket = src[start] === '<' ? 1 : 0;
        token.meta = { pos, srcStart: start + bracket, srcEnd: destination.pos - bracket - 1, end };
        token.attrs = [['src', destination.str], ['alt', '']];
        if (title) token.attrSet('title', title);
        token.content = src.slice(pos + 2, labelEnd);
        token.children = [];
        md.inline.parse(token.content, md, state.env, token.children);
    }
    state.pos = end + 1;
    return true;
};

async function createParser(html: boolean) {
    const { default: MarkdownIt } = await import('markdown-it');
    const parser = new MarkdownIt({ html });
    parser.inline.ruler.before('image', 'zentao_file_image', fileImage);
    return parser;
}

let documentParser: ReturnType<typeof createParser> | undefined;

/** Keep the original Markdown, including block prefixes, code samples and line endings. */
export async function markdownFileImages(markdown: string) {
    const parser = await (documentParser ??= createParser(true));
    // Match markdown-it's null replacement without changing source offsets.
    const source = markdown.replaceAll('\0', '\uFFFD');
    const lines = [0];
    for (const match of source.matchAll(/\r\n?|\n/g)) lines.push(match.index + match[0].length);
    const images = [];
    let cursor = 0;
    for (const block of parser.parse(markdown, {})) {
        if (block.map) cursor = lines[block.map[0]];
        if (block.type !== 'inline' || !block.content.includes('![')) continue;
        // Inline positions are relative to the stripped block. Match each line
        // in order, including code and escapes. Table cells share a row map
        // and markdown-it removes the backslash before a literal pipe.
        const chunks = block.content.matchAll(block.map ? /[^\n]+/g : /[^|]+|\|/g);
        let limit = 0, shift = 0;
        const locate = (index: number) => {
            while (index >= limit) {
                const chunk = chunks.next().value;
                if (!chunk) throw new ZentaoError('E2013', { path: 'content' });
                const text = chunk[0].trimStart();
                const start = source.indexOf(text, cursor);
                if (start < 0) throw new ZentaoError('E2013', { path: 'content' });
                cursor = start + text.length;
                limit = chunk.index + chunk[0].length;
                shift = cursor - limit;
            }
            return index + shift;
        };
        for (const token of block.children ?? []) {
            if (token.type !== 'image' || !token.meta) continue;
            const src = token.attrGet('src')!;
            if (!isLocalImageSource(src)) continue;
            const { pos, srcStart, srcEnd, end } = token.meta;
            const startOffset = locate(pos);
            const attribute = { startOffset: locate(srcStart), endOffset: locate(srcEnd) + 1 };
            const tag = { startOffset, endOffset: locate(end) + 1 };
            images.push({ src, alt: token.content, tag, attribute });
        }
        if (!block.map) locate(block.content.length - 1);
    }
    return images;
}

async function createMarkdownRenderer() {
    const parser = await createParser(false);
    return (value: string): string => {
        const env = {};
        const tokens = parser.parse(value, env);
        // A standalone paragraph is stored as an inline fragment in rich-text fields.
        if (tokens.length === 3 && tokens[0].type === 'paragraph_open'
            && tokens[1].type === 'inline' && tokens[2].type === 'paragraph_close') {
            return parser.renderer.renderInline(tokens[1].children!, parser.options, env);
        }
        return parser.renderer.render(tokens, parser.options, env);
    };
}

let renderer: ReturnType<typeof createMarkdownRenderer> | undefined;

export function getMarkdownRenderer() {
    return renderer ??= createMarkdownRenderer();
}
