import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import workbuddy from '../connectors/workbuddy/connector-meta.json';
import workbuddyForm from '../connectors/workbuddy/token-schema.json';
import { readCommandReference, renderCommandExplorer } from '../site/command-explorer.js';
import { renderAgentGuides } from '../site/guide-renderer.js';
import { agentGuides } from '../site/src/agent-guides.js';
import { createDocumentSearch } from '../site/src/search.js';
import { ALL_MAINSTREAM_TARGETS, archiveName, CHECKSUMS } from '../scripts/standalone-assets.js';
import { brandDocument } from '../scripts/brand-config.js';

const home = renderAgentGuides(readFileSync('site/index.html', 'utf8'));
const reference = readFileSync('docs/command-reference.html', 'utf8');

test('the standalone tab links every release asset directly and is omitted for custom brands', () => {
    const links = [...home.matchAll(/href="https:\/\/github\.com\/easysoft\/zentao-cli\/releases\/latest\/download\/([^"]+)"/g)];
    expect(links.map(match => match[1]).sort()).toEqual([...ALL_MAINSTREAM_TARGETS.map(archiveName), CHECKSUMS].sort());
    expect(home).toContain('data-install="standalone"');
    expect(home.match(/href="\?install=standalone#start"/g)).toHaveLength(2);
    const brand = { displayName: 'Example', commandName: 'example', packageName: 'example-cli',
        homepage: 'https://example.com/', repository: 'https://github.com/example/cli' };
    const branded = brandDocument(home, brand);
    expect(branded).not.toMatch(/tab-standalone|panel-standalone|install=standalone|releases\/latest\/download/);
    expect(branded).toContain('data-install="npm"');
    expect(branded).toContain(brand.repository);
});

test('site headers share one theme button and keep documentation next to the setup guide', () => {
    const docs = readFileSync('site/docs-template.html', 'utf8');
    const explorer = renderCommandExplorer(reference, '');
    for (const page of [home, docs]) {
        const nav = page.match(/<nav id="navigation"[^>]*>([\s\S]*?)<\/nav>/)![1];
        expect([...nav.matchAll(/<a [^>]*>([^<]*)<\/a>/g)].map(match => match[1]))
            .toEqual(['接入指南', '文档', '命令查询']);
    }
    for (const page of [home, docs, explorer]) {
        expect(page.match(/<button\b[^>]*\btheme-toggle\b/g)).toHaveLength(1);
        expect(page).toContain('zentao-site-theme');
    }
    expect(explorer).not.toContain('id="theme"');
    expect(explorer).not.toContain("$('theme')");
    expect(explorer).not.toContain('zentao-reference-theme');
});

test('each guide has one tab, mobile option and panel, and all controls have targets', async () => {
    const ids = new Set<string>();
    const targets = new Set<string>();
    const tabs: string[] = [];
    const options: string[] = [];
    const panels: string[] = [];
    const parser = new HTMLRewriter().on('*', {
        element(element) {
            const id = element.getAttribute('id');
            if (id) {
                expect(ids.has(id), 'Duplicate id ' + id).toBe(false);
                ids.add(id);
                if (id.startsWith('guide-panel-')) panels.push(id.slice('guide-panel-'.length));
            }
            const guide = element.getAttribute('data-guide');
            if (guide) tabs.push(guide);
            if (element.tagName === 'option') options.push(element.getAttribute('value')!);
            for (const attribute of ['aria-labelledby', 'aria-controls', 'data-copy-target']) {
                const names = element.getAttribute(attribute);
                if (names) for (const name of names.split(/\s+/)) targets.add(name);
            }
        },
    });
    await parser.transform(new Response(home)).text();
    const clients = [...agentGuides.map(guide => guide.id), 'cli'];
    expect(tabs).toEqual(clients);
    expect(options).toEqual(clients);
    expect(panels).toEqual(clients);
    expect([...targets].filter(target => !ids.has(target))).toEqual([]);
});

test('MCP recipes survive HTML rendering with their original line breaks and indentation', async () => {
    const snippets = new Map<string, string>();
    let current = '';
    await new HTMLRewriter().on('code[id^="guide-mcp-"]', {
        element(element) {
            current = element.getAttribute('id')!.slice('guide-mcp-'.length);
            snippets.set(current, '');
        },
        text(node) { snippets.set(current, snippets.get(current) + node.text); },
    }).transform(new Response(home)).text();
    for (const { id, mcp } of agentGuides) {
        const snippet = snippets.get(id)?.replaceAll('&quot;', '"').replaceAll('&amp;', '&');
        expect(snippet, id).toBe(mcp.code);
        if (mcp.kind === 'config') expect(JSON.parse(snippet!)).toBeObject();
    }
});

test('WorkBuddy documents the native sign-in form separately from the local CLI configuration', () => {
    const guide = agentGuides.find(item => item.id === 'workbuddy')!;
    const connector = guide.connector!;
    expect(connector.setup).toContain(workbuddy.name);
    expect(connector.setup).toContain(workbuddy.minWorkbuddyVersion.replace(/\.0$/, ''));
    for (const field of workbuddyForm.fields) expect(connector.credentials).toContain(field.label);
    expect(connector.verify).toContain('zentao_profile');
    expect(home).toContain('data-method="connector"');
    expect(home).toContain('href="./docs/use-zentao-in-agents.html#workbuddy"');

    const article = readFileSync('docs/use-zentao-in-agents.md', 'utf8')
        .replaceAll('\r\n', '\n').split('## WorkBuddy\n')[1].split('\n## ')[0];
    expect(article).toContain(guide.mcp.path!);
    const example = JSON.parse(article.match(/```json\n([\s\S]+?)\n```/)![1]);
    expect(example).toEqual(JSON.parse(guide.mcp.code));
    expect(example).toEqual({ mcpServers: { zentao: { command: 'zentao', args: ['mcp'] } } });
});

test('all homepage command links target existing entries and parameter tables precede unabridged CLI help', () => {
    const original = readCommandReference(reference);
    const explorer = readCommandReference(renderCommandExplorer(reference, ''));
    const entries = new Map(explorer.entries.map(entry => [entry.id, entry]));
    expect(entries.size).toBe(original.entries.length);
    for (const match of home.matchAll(/command-explorer\.html#([\w-]+)/g)) {
        expect(entries.has(match[1]), match[1]).toBe(true);
    }
    const actions = original.entries.filter(entry => entry.id.startsWith('action-'));
    expect(actions).toHaveLength(original.actionCount);
    for (const action of actions) {
        const rendered = entries.get(action.id)!;
        const help = action.html.match(/<pre>[\s\S]*?<\/pre>/)?.[0];
        expect(rendered.description, action.id).not.toBe(action.title);
        if (!action.html.includes('<table>') || !help) continue;
        expect(rendered.html.includes(help), action.id).toBe(true);
        expect(rendered.html, action.id).toContain('<details class="full-help">');
        expect(rendered.html.indexOf('<table'), action.id).toBeLessThan(rendered.html.indexOf(help));
    }
});

test('documentation search prioritizes client names and exact commands over incidental mentions', () => {
    const find = createDocumentSearch([
        { heading: '示例', title: '使用指南', text: 'Codex MCP 调用 zentao bug list', url: './index.html' },
        { heading: 'zentao bug list', title: '命令查询', text: '获取 Bug 列表', url: './command-explorer.html#action-bug-list' },
        { heading: 'Codex', title: '接入指南', text: '安装 Skill 或接入本地 MCP。', url: '../index.html?agent=codex#agents' },
    ]);
    expect(find(' Codex   MCP ')[0].entry.heading).toBe('Codex');
    expect(find('bug LIST')[0].entry.heading).toBe('zentao bug list');
    expect(find('获取 列表')).toHaveLength(1);
    expect(find(' ')).toEqual([]);
    expect(find('unknown token')).toEqual([]);
});
