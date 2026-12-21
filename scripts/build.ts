import { tmpdir } from 'node:os';
import { mkdirSync, readFileSync, rmSync, mkdtempSync } from 'node:fs';
import { dirname, join, sep } from 'node:path';
import pkg from '../package.json';
import { printBuildSize } from './build-analysis.js';
import { buildCompileOptions, parseBuildArgs } from './build-options.js';

import { loadBrand, option, outputDirectory, prepareOutput } from './brand-config.js';
import { buildDistribution, copyDocuments, writeBrandAssets } from './build-distribution.js';
const args = process.argv.slice(2);
const buildArgs = parseBuildArgs(args);
const brandFile = option(args, '--brand');
if (brandFile && !buildArgs.compile) {
    await buildDistribution(brandFile, outputDirectory(option(args, '--outdir'), process.cwd()), buildArgs.analyze);
    process.exit(0);
}
const resolvedBrand = loadBrand(brandFile);
const brandSkills = resolvedBrand && buildArgs.compile ? mkdtempSync(join(tmpdir(), 'cli-brand-skills-')) : undefined;
if (brandSkills) {
    copyDocuments('skills', brandSkills, resolvedBrand, 'skills');
    writeBrandAssets(join(brandSkills, `${resolvedBrand!.commandName}-cli`, 'assets'), resolvedBrand);
}
const skillsDirectory = brandSkills ?? 'skills';
const skillFiles = buildArgs.compile
    ? Object.fromEntries(
        [...new Bun.Glob('*/**/*').scanSync({ cwd: skillsDirectory, onlyFiles: true, dot: true })]
            .sort()
            .map((path) => [path.split(sep).join('/'), readFileSync(join(skillsDirectory, path)).toString('base64')]),
    )
    : undefined;
if (brandSkills) rmSync(brandSkills, { recursive: true, force: true });
const commonOptions = {
    entrypoints: ['src/index.ts'],
    metafile: buildArgs.analyze,
    sourcemap: buildArgs.sourcemap,
    // Bytecode defaults to CommonJS, but the CLI entry point uses top-level await.
    format: 'esm' as const,
    minify: buildArgs.minify,
    define: {
        BUILD_VERSION: JSON.stringify(pkg.version),
        BUILD_BRAND: JSON.stringify(resolvedBrand) ?? "undefined",
        BUILD_SKILL_FILES: skillFiles ? JSON.stringify(skillFiles) : 'undefined',
    },
};

if (buildArgs.compile) {
    const compileOptions = buildCompileOptions({
        packageName: resolvedBrand?.packageName ?? pkg.name,
        outdir: buildArgs.outdir,
        outfile: buildArgs.outfile,
        targets: buildArgs.targets,
    });

    for (const option of compileOptions) {
        mkdirSync(dirname(option.outfile), { recursive: true });

        const result = await Bun.build({
            ...commonOptions,
            bytecode: buildArgs.bytecode,
            compile: {
                target: option.bunTarget,
                outfile: option.outfile,
                aot: buildArgs.aot,
                trim: buildArgs.trim,
                // Preserve the original standalone runtime's config loading defaults.
                autoloadDotenv: true,
                autoloadBunfig: true,
            },
        });

        if (!result.success) {
            console.error(`Build failed: ${option.id}`);
            for (const log of result.logs) {
                console.error(log);
            }
            process.exit(1);
        }

        if (buildArgs.analyze) printBuildSize(result);
        else console.log(`Build succeeded: ${option.outfile}`);
    }
} else {
    const explicitOutput = option(args, '--outdir');
    const nodeOutput = explicitOutput ? outputDirectory(explicitOutput, process.cwd()) : 'dist';
    if (explicitOutput) prepareOutput(nodeOutput);
    else rmSync(nodeOutput, { recursive: true, force: true });
    const result = await Bun.build({
        ...commonOptions,
        outdir: nodeOutput,
        target: 'node',
        packages: 'external',
    });

    if (!result.success) {
        console.error('Build failed:');
        for (const log of result.logs) {
            console.error(log);
        }
        process.exit(1);
    }

    if (buildArgs.analyze) printBuildSize(result);
    else console.log('Build succeeded: dist/index.js');
}
