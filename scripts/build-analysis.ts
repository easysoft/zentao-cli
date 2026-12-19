import { statSync } from 'node:fs';
import { isBuiltin } from 'node:module';
import { relative } from 'node:path';

function size(bytes: number): string {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 ** 2) return `${(bytes / 1024).toFixed(1)} KiB`;
    return `${(bytes / 1024 ** 2).toFixed(2)} MiB`;
}

function packageName(path: string): string {
    return path.split('/', path.startsWith('@') ? 2 : 1).join('/');
}

function largest(title: string, entries: Map<string, number>): string[] {
    const total = [...entries.values()].reduce((sum, bytes) => sum + bytes, 0);
    const top = [...entries].sort(([a, x], [b, y]) => y - x || a.localeCompare(b)).slice(0, 5);
    return [
        `  ${title} (${entries.size})  ${size(total)}`,
        ...top.map(([name, bytes]) => `    ${size(bytes).padStart(10)}  ${name}`),
    ];
}

export function buildSizeReport(metafile: Bun.BuildMetafile, fileBytes: number): string {
    const entry = Object.values(metafile.outputs).find(output => output.entryPoint);
    if (!entry) throw new Error('Missing entry point in Bun build metadata');
    const files = new Map<string, number>();
    const packages = new Map<string, number>();
    for (const [path, { bytesInOutput }] of Object.entries(entry.inputs)) {
        if (!bytesInOutput) continue;
        // Use the innermost package for nested installations and Bun's isolated linker.
        const parts = path.replaceAll('\\', '/').split('node_modules/');
        if (parts.length === 1) files.set(path, bytesInOutput);
        else {
            const name = packageName(parts.at(-1)!);
            packages.set(name, (packages.get(name) ?? 0) + bytesInOutput);
        }
    }

    const lines = [`  On disk  ${size(fileBytes)} (${fileBytes} bytes)`];
    if (entry.bytes !== fileBytes) lines.push(`  Bun bundle  ${size(entry.bytes)}`);
    lines.push(...largest('Project files', files));
    if (packages.size) {
        lines.push(...largest('Bundled packages', packages));
    } else {
        const external = new Set<string>();
        for (const input of Object.values(metafile.inputs)) {
            for (const { external: excluded, path } of input.imports) {
                if (excluded && !isBuiltin(path)) external.add(packageName(path));
            }
        }
        if (external.size) lines.push(`  External packages (${external.size})  ${[...external].sort().join(', ')}`);
    }
    return lines.join('\n');
}

export function printBuildSize({ metafile, outputs }: Bun.BuildOutput): void {
    const file = outputs.find(output => output.kind === 'entry-point');
    if (!metafile || !file) throw new Error('Missing Bun build metadata or artifact');
    // Bun may append .exe and report the intermediate bundle size, or zero for AOT.
    const report = buildSizeReport(metafile, statSync(file.path).size);
    console.log(`Build analysis for ${relative(process.cwd(), file.path)}\n${report}`);
}
