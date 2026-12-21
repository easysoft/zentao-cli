import { cpSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadBrand, option, outputDirectory, prepareOutput } from './brand-config.js';
import { buildDistribution, writeBrandAssets } from './build-distribution.js';

const project = fileURLToPath(new URL('../', import.meta.url));
const args = process.argv.slice(2);
const brandFile = option(args, '--brand');
const outdir = option(args, '--outdir');
const destination = outdir ? outputDirectory(outdir, project) : join(project, 'site/dist');
if (brandFile && !outdir) throw new Error('--brand requires --outdir');
if (outdir) prepareOutput(destination);
const env = { ...process.env };
const inputs = brandFile ? mkdtempSync(join(tmpdir(), 'zentao-site-')) : undefined;
try {
    if (brandFile && inputs) {
        await buildDistribution(brandFile, join(inputs, 'documents'));
        cpSync(join(project, 'site/public'), join(inputs, 'public'), { recursive: true });
        cpSync(join(project, 'LICENSE'), join(inputs, 'public/LICENSE'));
        writeBrandAssets(join(inputs, 'public/brand'), loadBrand(brandFile));
        env.CLI_BRAND_FILE = resolve(brandFile);
        env.CLI_DOCUMENT_ROOT = join(inputs, 'documents');
        env.CLI_PUBLIC_DIR = join(inputs, 'public');
        // Vite stores build locks in its cache, so parallel brand builds need separate caches.
        env.CLI_VITE_CACHE_DIR = join(inputs, '.vite');
    }
    process.exitCode = Bun.spawnSync([process.execPath, 'run', 'build', '--outDir', destination], {
        cwd: join(project, 'site'), env, stdout: 'inherit', stderr: 'inherit',
    }).exitCode;
} finally {
    if (inputs) rmSync(inputs, { recursive: true, force: true });
}
