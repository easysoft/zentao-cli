import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Command } from 'commander';
import { createProgram } from '../src/cli.js';
import { getAllModules } from '../src/modules/helper.js';
import { kebabCase } from '../src/modules/contract.js';
import { cliActionContract } from '../src/modules/cli-input.js';
import { supportsFileUrl } from '../src/modules/file-url.js';
import type { Contract, Parameter } from './command-composer.js';
import { DEFAULT_CONFIG } from '../src/config/defaults.js';
import packageInfo from '../package.json';
import { brandDocument, loadBrand, option, outputDirectory } from './brand-config.js';
import { referenceDiff } from './command-reference-diff.js';

const root = fileURLToPath(new URL('../', import.meta.url));
const args = process.argv.slice(2);
const selectedBrand = loadBrand(option(args, '--brand'));
const destination = option(args, '--outdir');
const outputRoot = destination ? outputDirectory(destination, root) : root;
if (selectedBrand && !destination) throw new Error('--brand requires --outdir');
const program = createProgram();
// Commander wraps help to the live terminal width and may color it. Pin both so --check matches CI.
program.configureOutput({ getOutHelpWidth: () => 80, getErrHelpWidth: () => 80, getOutHasColors: () => false, getErrHasColors: () => false });
const modules = getAllModules();
const builtins = program.commands.filter(cmd => !modules.some(mod => mod.name === cmd.name()));
const sdkVersion = JSON.parse(readFileSync(join(root, 'node_modules/zentao-api/package.json'), 'utf8')).version;
const actionCount = modules.reduce((sum, mod) => sum + mod.actions.length, 0);
const sections: string[] = [];
interface ReaderEntry {
    title: string; description: string; group: string; type: string;
    /** Reader-only parts. Without them the entry shows the Markdown section. */
    html?: string; help?: string; contract?: Contract;
}
const metadata = new Map<string, ReaderEntry>();
const code = (text: string) => '`' + text + '`';
const fence = (text: string) => '```text\n' + text.trim() + '\n```';
const cell = (value: unknown) => String(value ?? '—').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('|', '\\|').replaceAll('\n', '<br>');
const table = (headers: string[], rows: unknown[][]) => [headers, headers.map(() => '---'), ...rows].map(row => '| ' + row.map(cell).join(' | ') + ' |').join('\n');
function section(id: string, title: string, group: string, type: string, content: string, reader: Partial<ReaderEntry> = {}) {
    assert(!metadata.has(id));
    metadata.set(id, { title, description: '', group, type, ...reader });
    sections.push(`<a id="${id}"></a>\n\n## ${title}\n\n${content}`);
}
const guide = readFileSync(join(root, 'docs/command-guide.md'), 'utf8');
for (const match of guide.matchAll(/<a id="([^"]+)"><\/a>\s*\n## ([^\n]+)/g)) {
    metadata.set(match[1], { title: match[2], description: '', group: 'guides', type: 'guide' });
}
section('coverage', '覆盖范围', 'guides', 'guide', `开发版本 CLI **${packageInfo.version}** / SDK **${sdkVersion}**，${builtins.length} 个内置一级命令、${modules.length} 个模块、${actionCount} 个业务动作。数量、参数和实际 Commander 命令来自同一注册表。`);
section('global-options', '全局选项', 'guides', 'guide', table(['选项', '说明'], program.options.map(option => [option.flags, option.description])) + '\n\n环境变量：ZENTAO_URL、ZENTAO_ACCOUNT、ZENTAO_TOKEN 或 ZENTAO_PASSWORD；配置路径 --config → ZENTAO_CONFIG_FILE → 绝对路径 XDG_CONFIG_HOME/zentao/zentao.json → ~/.config/zentao/zentao.json。完整环境凭据不读取本地账号。');
section('configuration', '配置项默认值', 'guides', 'guide', table(['配置项', '默认值'], Object.entries(DEFAULT_CONFIG).map(([key, value]) => [key, JSON.stringify(value)])));
function renderCommand(command: Command, path: string) {
    section('command-' + path.replaceAll(' ', '-'), 'zentao ' + path, 'builtin', 'builtin', fence(command.helpInformation()), { description: command.description() });
    for (const child of command.commands.filter(child => child.name() !== 'candidates')) renderCommand(child, path + ' ' + child.name());
}
for (const command of builtins) renderCommand(command, command.name());
/** Everything the reader needs to compose a call. The Markdown keeps the full parameter table. */
function readerContract(contract: ReturnType<typeof cliActionContract>): Contract {
    const { module, action, target, batch, pagination, readOnly, localFiles, minVersion } = contract;
    const keys = ['name', 'flag', 'role', 'type', 'required', 'defaultValue', 'description', 'options', 'enum', 'items', 'properties', 'writeOnly', 'textType', 'minimum', 'maximum', 'maxLength', 'maxItems'];
    return {
        tool: 'zentao_' + module, action, display: contract.display ?? action, type: contract.type, target, pagination, minVersion: [...minVersion],
        batch: batch || undefined, readOnly: readOnly || undefined, localFiles: localFiles || undefined,
        fileUrl: supportsFileUrl(module, action) || undefined, fileRead: (module === 'file' && action === 'read') || undefined,
        // Documents already accept Markdown, so the switch would do nothing there.
        markdown: (contract.markdownFields.length > 0 && module !== 'doc') || undefined,
        parameters: contract.parameters.map(param => Object.fromEntries(keys.map(key => [key, key === 'required' && !param.required ? undefined : (param as Record<string, unknown>)[key]])) as unknown as Parameter),
    };
}
let parameterCount = 0;
for (const mod of modules) {
    const resource = program.commands.find(cmd => cmd.name() === mod.name)!;
    section('module-' + mod.name, `${mod.display ?? mod.name} · ${mod.name}`, mod.name, 'overview', fence(resource.helpInformation()),
        { description: `${mod.display ?? mod.name}模块的全部操作`, html: '', help: resource.helpInformation().trim() });
    for (const action of mod.actions) {
        const contract = cliActionContract(mod, action);
        const cmd = resource.commands.find(cmd => cmd.name() === kebabCase(action.name))!;
        assert(cmd, `Missing command ${mod.name}/${action.name}`);
        parameterCount += contract.parameters.length;
        const resultType = action.resultObjectType;
        let resultNote = '';
        if (typeof resultType === 'string' && resultType !== mod.name) resultNote = `返回对象类型为 ${code(resultType)}。`;
        else if (resultType && typeof resultType === 'object') resultNote = `返回对象类型由参数 ${code(resultType.param)} 决定。`;
        const autoFillNote = contract.autoFill ? '未提供的请求体字段可由匹配的详情操作自动补全。' : '';
        const body = [fence(cmd.helpInformation()), `最低版本：${action.minVersion.join(' / ')}。`,
            contract.description ?? '', resultNote,
            `能力：${contract.readOnly ? '只读' : '写入或需服务端确认'}；批量：${contract.batch ? '--ids' : '不支持'}；分页：${contract.pagination ? '--page / --page-size / --all' : '不支持'}；本地文件：${contract.localFiles ? '是，HTTP MCP 不可用' : '否'}。`,
            autoFillNote,
            table(['参数', 'JSON 字段', '位置', '类型', '必填', '默认值', '说明与约束'], contract.parameters.map(param => [
                param.name === contract.pagination?.page ? '--page' : param.name === contract.pagination?.pageSize ? '--page-size' : param.flag,
                param.name, param.role, Array.isArray(param.type) ? param.type.join(' 或 ') : param.type, param.required ? '是' : '否', JSON.stringify(param.defaultValue),
                [param.description, JSON.stringify(Object.fromEntries(Object.entries(param).filter(([key, value]) =>
                    key === 'properties' ? !Array.isArray(value)
                        : ['minimum', 'maximum', 'minLength', 'maxLength', 'minItems', 'maxItems', 'uniqueItems', 'items', 'options', 'enum', 'format', 'writeOnly'].includes(key))))].filter(Boolean).join('\n'),
            ])),
        ].filter(Boolean).join('\n\n');
        section('action-' + mod.name + '-' + kebabCase(action.name), 'zentao ' + contract.command, mod.name, action.type, body, {
            description: action.display ?? action.name, help: cmd.helpInformation().trim(), contract: readerContract(contract),
            html: Bun.markdown.html([contract.description === action.display ? '' : contract.description ?? '', resultNote, autoFillNote].filter(Boolean).join('\n\n')),
        });
    }
}
const output = guide.trimEnd() + '\n\n<!-- BEGIN GENERATED COMMAND REFERENCE -->\n\n' + sections.join('\n\n') + '\n';
const anchors = [...output.matchAll(/<a id="([^"]+)"><\/a>/g)];
assert.equal(anchors.length, metadata.size);
const entries = anchors.map((match, index) => {
    const item = metadata.get(match[1]); assert(item);
    if (item.html !== undefined) return { id: match[1], ...item };
    const markdown = output.slice(match.index! + match[0].length, anchors[index + 1]?.index).trim();
    const html = Bun.markdown.html(markdown).replace(/^\s*<h[1-6][^>]*>[\s\S]*?<\/h[1-6]>\s*/, '');
    return { id: match[1], ...item, html };
});
const referenceData = JSON.stringify({ version: packageInfo.version, sdkVersion, actionCount, modules: modules.map(mod => ({ name: mod.name, display: mod.display ?? mod.name })), entries }).replaceAll('<', '\\u003c');
const template = readFileSync(join(root, 'scripts/command-reference.template.html'), 'utf8');
const composer = readFileSync(join(root, 'scripts/command-composer.js'), 'utf8').replace(/^export (?=function )/gm, '').trimEnd().replace(/^(?=.)/gm, '    ').trimStart();
let html = template;
for (const [marker, content] of [['/* COMMAND_COMPOSER */', composer], ['__REFERENCE_DATA__', referenceData]]) {
    assert.equal(html.split(marker).length, 2);
    html = html.replace(marker, () => content);
}
for (const [, script] of html.matchAll(/<script>([\s\S]*?)<\/script>/g)) new Function(script);
const issues: string[] = [];
for (const [path, content] of [['docs/command-reference.md', output], ['docs/command-reference.html', html]]) {
    const branded = brandDocument(content, selectedBrand, path);
    const file = join(outputRoot, path);
    if (args.includes('--check')) {
        const issue = existsSync(file) ? referenceDiff(path, readFileSync(file, 'utf8'), branded) : `Missing ${path}`;
        if (issue) issues.push(issue);
    } else {
        mkdirSync(join(outputRoot, 'docs'), { recursive: true });
        writeFileSync(file, branded);
    }
}
if (issues.length) {
    const options = args.filter(arg => arg !== '--check').map(arg => Bun.$.escape(arg));
    console.error(issues.join('\n'));
    console.error('Run bun run scripts/generate-command-reference.ts', ...options);
    process.exitCode = 1;
} else {
    console.log(`Command reference: ${modules.length} modules, ${actionCount} actions, ${parameterCount} parameters, ${entries.length} sections.`);
}
