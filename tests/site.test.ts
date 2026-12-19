import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import workbuddy from '../connectors/workbuddy/connector-meta.json';
import workbuddyForm from '../connectors/workbuddy/token-schema.json';
import { readCommandReference, renderCommandExplorer } from '../site/command-explorer.js';
import { renderAgentGuides } from '../site/guide-renderer.js';
import { agentGuides } from '../site/src/agent-guides.js';
import { BoatMotion, rippleOrigin, TurbineMotion } from '../site/src/lake.js';
import { columnProgress, LakeEffects } from '../site/src/lake-effects.js';
import { createDocumentSearch, searchExcerpt } from '../site/src/search.js';
import { ALL_MAINSTREAM_TARGETS, archiveName, CHECKSUMS } from '../scripts/standalone-assets.js';
import { brandDocument } from '../scripts/brand-config.js';

const home = renderAgentGuides(readFileSync('site/index.html', 'utf8'));
const reference = readFileSync('docs/command-reference.html', 'utf8');

test('a gust spins up, coasts and hands rotation back to the base animation without a jump', () => {
    const wind = new TurbineMotion();
    const step = () => {
        const previous = wind.angle;
        wind.advance(0.05, false);
        return (wind.angle - previous + 360) % 360;
    };
    expect(step()).toBe(0);
    wind.accelerate();
    const turns = Array.from({ length: 90 }, step);
    expect(turns[0]).toBeGreaterThan(0);
    expect(turns[0]).toBeLessThan(turns[10]!);
    expect(turns[40]).toBeCloseTo(turns[10]!);
    expect(turns[65]).toBeLessThan(turns[40]!);
    expect(turns[65]).toBeGreaterThan(0);
    expect(turns[82]).toBe(0);
    expect(Math.max(...turns)).toBeLessThan(10);
    expect(turns.reduce((a, b) => a + b, 0)).toBeGreaterThan(360);
    expect(wind.boost).toBe(0);
});

test('tapping the turbine again extends the gust without multiplying speed', () => {
    const wind = new TurbineMotion();
    wind.accelerate();
    for (let i = 0; i < 40; i++) wind.advance(0.05, false);
    const before = wind.angle;
    wind.advance(0.05, false);
    const step = wind.angle - before;
    for (let i = 0; i < 60; i++) {
        const start = wind.angle;
        wind.accelerate();
        wind.advance(0.05, false);
        expect((wind.angle - start + 360) % 360).toBeCloseTo(step);
    }
    expect(wind.boost).toBeGreaterThan(0);
});

test('reduced motion limits the turbine to a short nudge', () => {
    const wind = new TurbineMotion();
    wind.accelerate();
    for (let i = 0; i < 10; i++) wind.advance(0.05, true);
    const rest = wind.angle;
    expect(rest).toBeGreaterThan(0);
    expect(rest).toBeLessThan(15);
    expect(wind.boost).toBe(0);
    wind.advance(0.1, true);
    expect(wind.angle).toBe(rest);
});

test('one gust crosses the lake before filling the sail, even with repeated taps', () => {
    const wind = new TurbineMotion();
    const boat = new BoatMotion();
    wind.accelerate();
    let arrivals = 0;
    const step = () => {
        if (wind.advance(0.05, false)) {
            arrivals++;
            boat.catchWind();
        }
        boat.advance(0.05, false);
    };
    for (let i = 0; i < 20; i++) {
        wind.accelerate();
        step();
    }
    expect(wind.travel).toBeGreaterThan(0.9);
    expect(boat.x).toBeCloseTo(0.505, 6);
    expect(boat.sailPower).toBe(0);
    for (let i = 0; i < 4; i++) step();
    expect(wind.travel).toBe(0);
    expect(boat.sailPower).toBeGreaterThan(0);
    expect(boat.sailPower).toBeLessThan(1);
    for (let i = 0; i < 13; i++) step();
    expect(boat.sailPower).toBe(1);
    const start = boat.x;
    step();
    const sailing = boat.x - start;
    expect(sailing).toBeGreaterThan(0.005 * 0.05);
    expect(sailing).toBeLessThan(0.081 * 0.05);
    for (let i = 0; i < 50; i++) step();
    expect(arrivals).toBe(1);
    expect(boat.sailPower).toBe(0);
    const end = boat.x;
    step();
    expect(boat.x - end).toBeCloseTo(0.005 * 0.05, 8);
});

test('wind and boat taps share a speed limit and respect reduced motion mid-gust', () => {
    const boat = new BoatMotion();
    boat.direction = -1;
    boat.catchWind();
    for (let i = 0; i < 6; i++) boat.advance(0.1, false);
    expect(boat.sailPower).toBe(1);
    const before = boat.x;
    boat.accelerate();
    boat.catchWind();
    boat.advance(0.1, false);
    expect(boat.x - before).toBeCloseTo(0.0081, 8);
    const wind = new TurbineMotion();
    wind.accelerate();
    wind.advance(0.1, false);
    expect(wind.travel).toBeGreaterThan(0);
    expect(wind.advance(0.1, true)).toBe(false);
    expect(wind.travel).toBe(0);
    boat.advance(0.1, true);
    expect(boat.sailPower).toBe(0);
    expect(boat.breeze).toBe(0);
});

test('replay cancels a paused gust and releases the sail without rewinding the scene', () => {
    const wind = new TurbineMotion();
    const boat = new BoatMotion();
    wind.accelerate();
    wind.advance(0.35, false);
    const angle = wind.angle;
    expect(wind.travel).toBeGreaterThan(0);
    wind.stopGust();
    expect(wind.boost).toBe(0);
    expect(wind.travel).toBe(0);
    expect(wind.advance(1.1, false)).toBe(false);
    expect(wind.angle).toBe(angle);
    wind.accelerate();
    expect(wind.advance(1.1, false)).toBe(true);
    boat.catchWind();
    boat.advance(0.4, false);
    const position = boat.x;
    expect(boat.sailPower).toBe(1);
    boat.releaseWind();
    expect(boat.sailPower).toBe(0);
    expect(boat.breeze).toBe(0);
    expect(boat.x).toBe(position);
    boat.advance(0.1, false);
    expect(boat.x - position).toBeCloseTo(0.0005, 8);
});

test('a returning boat slows down before the gust arrives, then sails east', () => {
    const boat = new BoatMotion();
    const wind = new TurbineMotion();
    boat.direction = -1;
    wind.accelerate();
    const distances: number[] = [];
    for (let step = 0; step < 28; step++) {
        if (wind.advance(0.05, false)) boat.catchWind();
        const before = boat.x;
        boat.advance(0.05, false, wind.travel);
        distances.push(boat.x - before);
    }
    expect(distances[0]).toBeLessThan(0);
    expect(distances[19]).toBeGreaterThan(distances[0]!);
    expect(distances[19]).toBeLessThan(0);
    expect(distances.at(-1)).toBeGreaterThan(0);
});

test('repeated gusts keep the boat moving east until the wind subsides', () => {
    for (const start of [0.37, 0.5, 0.63, 0.649]) {
        const boat = new BoatMotion();
        boat.x = start;
        boat.direction = -1;
        boat.catchWind();
        expect(boat.x).toBe(start);
        for (let step = 0; step < 45; step++) {
            if (step === 15) boat.catchWind();
            const before = boat.x;
            boat.advance(0.05, false);
            expect(boat.direction).toBe(1);
            expect(boat.x).toBeGreaterThanOrEqual(before);
            expect(boat.x).toBeLessThanOrEqual(0.65);
        }
        expect(boat.x).toBeGreaterThan(start);
        for (let step = 0; step < 600 && boat.direction > 0; step++) boat.advance(0.1, false);
        expect(boat.breeze).toBe(0);
        expect(boat.direction).toBe(-1);
    }
});

test('east halls rise in order and each column settles once without moving backwards', () => {
    const starts = [0.72, 1.58, 2.39];
    const columns = [12, 20, 15];
    for (const [index, count] of columns.entries()) {
        const midway = starts[index]!;
        if (index > 0) expect(columnProgress(midway, index - 1, 0)).toBe(1);
        if (index < 2) expect(columnProgress(midway, index + 1, 0)).toBe(0);
        const heights = Array.from({ length: count }, (_, i) => columnProgress(midway, index, i));
        expect(Math.min(...heights)).toBeGreaterThan(0);
        expect(Math.max(...heights)).toBeLessThan(1);
        expect(new Set(heights).size).toBeGreaterThan(1);
        for (let column = 0; column < count; column++) {
            const samples = Array.from({ length: 31 }, (_, i) => columnProgress(i / 10, index, column));
            expect(samples[0]).toBe(0);
            expect(samples.at(-1)).toBe(1);
            expect(samples).toEqual([...samples].sort((a, b) => a - b));
        }
    }
});

test('replay and reduced motion cancel pending lake effects before any canvas is allocated', () => {
    const motion = Object.assign(new EventTarget(), { matches: false });
    const scene = {} as HTMLElement;
    const effects = new LakeEffects(scene, motion as MediaQueryList);
    expect(effects.active).toBe(false);
    effects.celebrate('lights');
    expect(effects.active).toBe(true);
    effects.reset();
    expect(effects.active).toBe(false);
    effects.celebrate('review');
    expect(effects.active).toBe(true);
    motion.matches = true;
    motion.dispatchEvent(new Event('change'));
    expect(effects.active).toBe(false);
    effects.celebrate('review');
    effects.celebrate('lights');
    effects.build(scene, {} as HTMLImageElement);
    expect(effects.active).toBe(false);
});

test('the three town tasks point to distinct, keyboard-accessible lake controls', async () => {
    const previews: string[] = [];
    const controls: string[] = [];
    let hallCount = 0;
    const parser = new HTMLRewriter()
        .on('#panel-task .demo-results button', {
            element(element) {
                expect(element.getAttribute('type')).toBe('button');
                expect(element.getAttribute('data-preview')).toBeTruthy();
                previews.push(element.getAttribute('aria-controls')!);
            },
        })
        .on('.lake-scene button[id]', {
            element(element) { controls.push(element.getAttribute('id')!); },
        })
        .on('#east-halls svg > path', {
            element(element) {
                expect(element.getAttribute('d')).toBeTruthy();
                hallCount++;
            },
        });
    await parser.transform(new Response(home)).text();
    expect(previews).toEqual(['wind-turbine', 'east-halls', 'twin-towers']);
    expect(hallCount).toBe(3);
    for (const id of previews) expect(controls).toContain(id);
    expect(home).toContain('#86</code>湖畔小镇');
    expect(home).toContain('--search=小镇');
});

test('the town demo keeps the review local and sample IDs out of the Agent prompt', async () => {
    const commands: string[] = [];
    const lines: string[] = [];
    const copies: string[] = [];
    const order: string[] = [];
    const parser = new HTMLRewriter()
        .on('#panel-task .demo-results button', {
            element(element) { order.push(element.getAttribute('aria-controls')!); },
        })
        .on('#task-review', {
            element(element) {
                expect(element.hasAttribute('hidden')).toBe(true);
                expect(element.getAttribute('type')).toBe('button');
                order.push('review');
            },
        })
        .on('#panel-task .task-commands code[data-cli-command]', {
            element(element) {
                commands.push(element.getAttribute('id')!);
                lines.push('');
            },
            text(chunk) { lines[lines.length - 1] += chunk.text; },
        })
        .on('#panel-task .task-commands [data-copy-target]', {
            element(element) { copies.push(element.getAttribute('data-copy-target')!); },
        });
    await parser.transform(new Response(home)).text();
    expect(order).toEqual(['wind-turbine', 'east-halls', 'twin-towers', 'review']);
    expect(commands).toEqual(['demo-task', 'demo-task-get', 'demo-story-get']);
    expect(copies).toEqual(commands);
    expect(lines).toEqual(['zentao my tasks --fields=id,name,status', 'zentao task get 108', 'zentao story get 86']);
    expect(home).not.toContain('zentao task finish');
    const prompt = home.match(/id="prompt-task"[^>]*>([^<]+)</)?.[1];
    expect(prompt).toContain('等我选一项后，读取关联需求');
    expect(prompt).not.toMatch(/\d/);
});

test('ripples start where the water was tapped, including on a cropped mobile panorama', () => {
    const water = { left: -8, top: 660, width: 400, height: 12 };
    expect(rippleOrigin({ clientX: 92, clientY: 669, detail: 1 }, water)).toEqual({ x: 0.25, y: 0.75 });
    expect(rippleOrigin({ clientX: 312, clientY: 666, detail: 2 }, water)).toEqual({ x: 0.8, y: 0.5 });
    expect(rippleOrigin({ clientX: 152, clientY: 651, detail: 1 }, water)).toEqual({ x: 0.4, y: 0.25 });
    expect(rippleOrigin({ clientX: 0, clientY: 0, detail: 0 }, water)).toEqual({ x: 0.5, y: 0.6 });
});

test('the lake boat briefly accelerates and eases back into its original pace', () => {
    const boat = new BoatMotion();
    boat.advance(0.1, false);
    const drift = boat.x - 0.5;
    expect(drift).toBeGreaterThan(0);
    boat.accelerate();
    const start = boat.x;
    boat.advance(0.1, false);
    const sprint = boat.x - start;
    expect(sprint).toBeGreaterThan(10 * drift);
    for (let i = 0; i < 14; i++) boat.advance(0.1, false);
    const middle = boat.x;
    boat.advance(0.1, false);
    expect(boat.x - middle).toBeLessThan(sprint);
    expect(boat.x - middle).toBeGreaterThan(drift);
    for (let i = 0; i < 7; i++) boat.advance(0.1, false);
    const end = boat.x;
    boat.advance(0.1, false);
    expect(boat.x - end).toBeCloseTo(drift, 8);
});

test('even repeated clicks keep the boat in open water and turn it around at both shores', () => {
    const boat = new BoatMotion();
    let turns = 0;
    let distance = 0;
    let largestStep = 0;
    for (let i = 0; i < 200; i++) {
        const { x, direction } = boat;
        boat.accelerate();
        boat.advance(0.05, false);
        if (boat.direction !== direction) turns++;
        distance = Math.max(distance, Math.abs(boat.x - 0.5));
        largestStep = Math.max(largestStep, Math.abs(boat.x - x));
    }
    expect(turns).toBeGreaterThanOrEqual(2);
    expect(distance).toBeCloseTo(0.15, 2);
    expect(distance).toBeLessThanOrEqual(0.15);
    expect(largestStep).toBeLessThan(0.005);
});

test('reduced motion keeps the boat still except for a short user-initiated trip', () => {
    const boat = new BoatMotion();
    boat.advance(0.1, true);
    expect(boat.x).toBe(0.5);
    boat.accelerate();
    for (let i = 0; i < 30; i++) boat.advance(0.1, true);
    const stopped = boat.x;
    expect(stopped).toBeGreaterThan(0.5);
    expect(stopped).toBeLessThan(0.53);
    boat.advance(0.1, true);
    expect(boat.x).toBe(stopped);
});

test('both installers link every release asset directly and omit downloads for custom brands', async () => {
    const latest = 'https://github.com/easysoft/zentao-cli/releases/latest/download/';
    const expected = [...ALL_MAINSTREAM_TARGETS.map(archiveName), CHECKSUMS].sort();
    for (const prefix of ['', 'deploy-']) {
        const links: string[] = [];
        await new HTMLRewriter().on(`#${prefix}panel-standalone a`, {
            element(element) {
                const href = element.getAttribute('href')!;
                if (href.startsWith(latest)) links.push(href.slice(latest.length));
            },
        }).transform(new Response(home)).text();
        expect(links.sort()).toEqual(expected);
        expect(home).toContain(`data-${prefix}install="standalone"`);
    }
    expect(home.match(/href="\?install=standalone#start"/g)).toHaveLength(2);
    const brand = { displayName: 'Example', commandName: 'example', packageName: 'example-cli',
        homepage: 'https://example.com/', repository: 'https://github.com/example/cli' };
    const branded = brandDocument(home, brand);
    expect(branded).not.toMatch(/tab-standalone|panel-standalone|(?:install|deploy)=standalone|releases\/latest\/download/);
    expect(branded).toContain('data-install="npm"');
    expect(branded).toContain('data-deploy-install="npm"');
    expect(branded).toContain('example mcp-server https://');
    expect(branded).toContain(brand.repository);
});

test('the server guide starts MCP without running personal CLI setup', () => {
    const deployment = home.split('id="deploy"')[1]!.split('aria-labelledby="faq-title"')[0]!;
    expect([...deployment.matchAll(/data-deploy-install="([^"]+)"/g)].map(match => match[1]))
        .toEqual(['npm', 'bun', 'standalone']);
    expect(deployment).not.toMatch(/data-cli-command|data-install=|npx|zentao login|zentao product list/);
    expect(deployment).toContain('zentao mcp-server https://zentao.example.com');
    expect(deployment).toContain('curl http://127.0.0.1:9090/healthz');
    expect(deployment).toContain('https://mcp.example.com/start');
    expect(deployment).toContain('/start/token');
    expect(deployment).toContain('docs/mcp-server.html');
    expect(deployment).toContain('docs/mcp-user-guide.html');
    for (const file of ['docs/mcp-server.md', 'docs/mcp-server-standalone.md', 'docs/mcp-server.html']) {
        const guide = readFileSync(file, 'utf8');
        expect(guide, file).toContain('https://zentao-cli.catou.se/?deploy=standalone#deploy');
        expect(guide, file).not.toContain('?install=standalone#start');
    }
});

test('site headers share one theme button and link to both setup guides', () => {
    const docs = readFileSync('site/docs-template.html', 'utf8');
    const explorer = renderCommandExplorer(reference, '');
    for (const page of [home, docs]) {
        const nav = page.match(/<nav id="navigation"[^>]*>([\s\S]*?)<\/nav>/)![1];
        expect([...nav.matchAll(/<a [^>]*>([^<]*)<\/a>/g)].map(match => match[1]))
            .toEqual(['接入指南', '部署 MCP', '文档', '命令查询']);
        expect(nav).toContain(page === home ? 'href="#deploy"' : 'href="../index.html#deploy"');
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

test('the shared method selector covers each client recipe and its default', async () => {
    const methods: string[] = [];
    const recipes = new Map<string, { kind: string; hidden: boolean }[]>();
    let current = '';
    const parser = new HTMLRewriter()
        .on('.method-options input[type="radio"][name="method"]', {
            element(element) { methods.push(element.getAttribute('data-method')!); },
        })
        .on('.integration-panel', {
            element(element) {
                current = element.getAttribute('id')!.slice('guide-panel-'.length);
                recipes.set(current, []);
            },
        })
        .on('.integration-panel [data-kind]', {
            element(element) {
                const kind = element.getAttribute('data-kind')!;
                expect(element.getAttribute('id')).toBe(`guide-${kind}-${current}-body`);
                recipes.get(current)!.push({ kind, hidden: element.hasAttribute('hidden') });
            },
        });
    await parser.transform(new Response(home)).text();
    expect(methods.sort()).toEqual(['connector', 'mcp', 'skill']);
    for (const { id, connector, skill } of agentGuides) {
        const primary = connector ? 'connector' : skill ? 'skill' : undefined;
        const expected = primary ? [primary, 'mcp'] : ['mcp'];
        expect(recipes.get(id), id).toEqual(expected.map((kind, index) => ({ kind, hidden: index > 0 })));
    }
    expect(recipes.get('cli')).toEqual([]);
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

test('search excerpts show the command purpose or the matching parameter without repeating the heading', () => {
    const entry = {
        heading: 'zentao product get', title: '命令查询', url: './command-explorer.html#action-product-get',
        text: 'zentao product get Usage: zentao product get [options] [target] 获取产品详情（最低版本：22.0） Arguments: target 产品编号 Options: --product-id <value> 产品编号',
    };
    expect(searchExcerpt(entry, ['product', 'get'])).toBe('获取产品详情');
    expect(searchExcerpt(entry, ['product', '--product-id'])).toBe('--product-id <value> 产品编号');
    const list = { ...entry, text: 'Options: --filters <value> 搜索条件 --filter <expr> 本地过滤 --search <keywords> 本地搜索' };
    expect(searchExcerpt(list, ['--filter'])).toBe('--filter <expr> 本地过滤');
    expect(searchExcerpt({ ...entry, text: 'zentao product get 获取产品详情' }, ['get'])).toBe('获取产品详情');
    expect(searchExcerpt({ ...entry, text: '获取产品详情' }, ['get'])).toBe('获取产品详情');
});
