import { readFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
type Imports = Record<string, string[]>;

/** Bun's parser includes literal dynamic imports and omits erased TypeScript types. */
export function runtimeImports(patterns = ['src/**/*.ts']): Imports {
    const parser = new Bun.Transpiler({ loader: 'ts', target: 'node' });
    const graph: Imports = {};
    const files = patterns.flatMap(pattern => [...new Bun.Glob(pattern).scanSync({ cwd: root })]);
    for (const file of files.sort()) {
        const filename = join(root, file);
        const source = readFileSync(filename, 'utf8').replace(/^#![^\n]*/, '');
        const imports = parser.scanImports(source).map(({ path }) => {
            if (!path.startsWith('.')) return path;
            const directory = dirname(filename);
            const local = relative(root, resolve(directory, path)).split(sep).join('/');
            // The npm shim points to generated code, which may not have been built yet.
            if (local.startsWith('dist/')) return local;
            return relative(root, Bun.resolveSync(path, directory)).split(sep).join('/');
        });
        graph[file.split(sep).join('/')] = [...new Set(imports)].sort();
    }
    return graph;
}

function cliModule(path: string) {
    return path === 'src/cli.ts' || path === 'src/index.ts' || path.startsWith('src/commands/');
}

export function architectureViolations(graph: Imports): string[] {
    const errors: string[] = [];
    const visited = new Set<string>();
    const active: string[] = [];
    function visit(file: string) {
        const index = active.indexOf(file);
        if (index >= 0) {
            errors.push('Cycle: ' + [...active.slice(index), file].join(' -> '));
            return;
        }
        if (visited.has(file)) return;
        visited.add(file);
        active.push(file);
        const cli = cliModule(file);
        const mcp = file.startsWith('src/mcp/');
        for (const target of graph[file]) {
            const entersCli = cliModule(target) || target === 'commander';
            const entersMcp = target.startsWith('src/mcp/');
            const usesMcpSdk = target === '@modelcontextprotocol/sdk' || target.startsWith('@modelcontextprotocol/sdk/');
            if ((!cli && entersCli) || (!mcp && file !== 'src/commands/mcp.ts' && entersMcp) || (!mcp && usesMcpSdk)) {
                errors.push('Adapter dependency: ' + file + ' -> ' + target);
            }
            if (Object.hasOwn(graph, target)) visit(target);
        }
        active.pop();
    }
    for (const file of Object.keys(graph)) visit(file);
    return errors;
}

if (import.meta.main) {
    const sources = ['src/**/*.ts', 'bin/*.js', 'scripts/**/*.ts', 'site/*.ts', 'site/src/**/*.ts', 'tests/**/*.ts'];
    console.log(JSON.stringify(runtimeImports(sources), null, 2));
}
