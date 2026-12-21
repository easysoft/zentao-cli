import { describe, expect, test } from 'bun:test';
import {
    ALL_MAINSTREAM_TARGETS,
    buildCompileOptions,
    getCurrentPlatformTarget,
    parseBuildArgs,
} from '../scripts/build-options.js';

describe('standalone build modes', () => {
    const host = { platform: 'darwin', arch: 'arm64' } as const;
    const parse = (...args: string[]) => parseBuildArgs(['--compile', ...args], host);

    test('plain builds keep the optimizations independent', () => {
        expect(parseBuildArgs([])).toMatchObject({ aot: false, bytecode: false, trim: false });
        expect(parse()).toMatchObject({ aot: false, bytecode: false, trim: false });
        expect(parse('--trim')).toMatchObject({ aot: false, bytecode: false, trim: true });
        expect(parse('--bytecode')).toMatchObject({ aot: false, bytecode: true, trim: false });
        expect(parse('--aot', '--trim')).toMatchObject({ aot: true, bytecode: false, trim: true });
    });

    test('optimized native builds use AOT unless bytecode is requested', () => {
        for (const args of [[], ['--target=macos-arm64'], ['--targets=bun-darwin-arm64']]) {
            expect(parse('--optimize', ...args)).toMatchObject({ aot: true, bytecode: false, trim: true });
        }
        expect(parse('--optimize', '--bytecode')).toMatchObject({ aot: false, bytecode: true, trim: true });
    });

    test('optimized foreign and multi-target builds use bytecode for every target', () => {
        for (const target of ['darwin-x64', 'linux-arm64', 'bun-linux-x64-musl', 'darwin-arm64,windows-x64', 'all']) {
            expect(parse('--optimize', '--targets=' + target)).toMatchObject({ aot: false, bytecode: true, trim: true });
        }
    });

    test('explicit AOT rejects incompatible builds before writing any targets', () => {
        expect(() => parse('--aot', '--bytecode')).toThrow('--aot cannot be combined with --bytecode');
        expect(() => parse('--aot', '--target=darwin-x64')).toThrow('single native target');
        expect(() => parse('--aot', '--targets=darwin-arm64,linux-x64')).toThrow('single native target');
        expect(() => parse('--optimize', '--aot', '--targets=all')).toThrow('single native target');
    });

    test('standalone flags cannot affect the Node.js build', () => {
        for (const flag of ['--bytecode', '--aot', '--trim', '--optimize']) {
            expect(() => parseBuildArgs([flag])).toThrow('require --compile');
        }
    });
});

describe('build script target resolution', () => {
    test('empty targets resolves to the current operating system platform', () => {
        expect(parseBuildArgs(['--compile'], {
            platform: 'darwin',
            arch: 'arm64',
        }).targets).toEqual(['darwin-arm64']);

        expect(parseBuildArgs(['--compile'], {
            platform: 'linux',
            arch: 'x64',
        }).targets).toEqual(['linux-x64']);
    });

    test('--targets=all resolves to all mainstream platforms', () => {
        expect(parseBuildArgs(['--compile', '--targets=all']).targets).toEqual([...ALL_MAINSTREAM_TARGETS]);
    });

    test('supports comma separated targets and repeated --target flags', () => {
        expect(parseBuildArgs([
            '--compile',
            '--targets=linux-x64,darwin-arm64',
            '--target',
            'windows-x64',
        ]).targets).toEqual(['linux-x64', 'darwin-arm64', 'windows-x64']);
    });

    test('accepts full Bun compile target names', () => {
        expect(parseBuildArgs(['--compile', '--targets=bun-linux-x64-musl']).targets)
            .toEqual(['bun-linux-x64-musl']);
    });

    test('rejects unknown target aliases', () => {
        expect(() => parseBuildArgs(['--compile', '--targets=solaris-sparc'])).toThrow(
            'Unsupported build target: solaris-sparc',
        );
    });

    test('builds output file names under the configured output directory', () => {
        const options = buildCompileOptions({
            packageName: 'zentao-cli',
            outdir: 'release',
            targets: ['darwin-arm64', 'windows-x64'],
        });

        expect(options).toEqual([
            {
                id: 'darwin-arm64',
                bunTarget: 'bun-darwin-arm64',
                outfile: 'release/zentao-cli-darwin-arm64',
            },
            {
                id: 'windows-x64',
                bunTarget: 'bun-windows-x64',
                outfile: 'release/zentao-cli-windows-x64.exe',
            },
        ]);
    });

    test('single explicit outfile is only valid for one target', () => {
        expect(buildCompileOptions({
            packageName: 'zentao-cli',
            outdir: 'release',
            outfile: 'release/zentao',
            targets: ['linux-x64'],
        })[0].outfile).toBe('release/zentao');

        expect(() => buildCompileOptions({
            packageName: 'zentao-cli',
            outdir: 'release',
            outfile: 'release/zentao',
            targets: ['linux-x64', 'darwin-arm64'],
        })).toThrow('--outfile can only be used with a single compile target');
    });
});

describe('current platform target detection', () => {
    test('maps supported operating systems and architectures', () => {
        expect(getCurrentPlatformTarget({ platform: 'darwin', arch: 'x64' })).toBe('darwin-x64');
        expect(getCurrentPlatformTarget({ platform: 'darwin', arch: 'arm64' })).toBe('darwin-arm64');
        expect(getCurrentPlatformTarget({ platform: 'linux', arch: 'x64' })).toBe('linux-x64');
        expect(getCurrentPlatformTarget({ platform: 'linux', arch: 'arm64' })).toBe('linux-arm64');
        expect(getCurrentPlatformTarget({ platform: 'win32', arch: 'x64' })).toBe('windows-x64');
    });
});
