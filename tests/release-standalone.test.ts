import { expect, test } from 'bun:test';
import { missingAssets, parseReleaseArgs, releaseNotes, verifyArchitecture } from '../scripts/release-standalone.js';
import { ALL_MAINSTREAM_TARGETS, archiveName } from '../scripts/standalone-assets.js';

test('standalone builds require a stable tag and explicit publication', () => {
    expect(parseReleaseArgs(['v0.5.3'])).toEqual({ tag: 'v0.5.3', publish: false });
    expect(parseReleaseArgs(['v1.0.0', '--publish'])).toEqual({ tag: 'v1.0.0', publish: true });
    for (const args of [[], ['main'], ['v1.2.3-rc.1'], ['v01.2.3'], ['v1.2.3/../'], ['v1.2.3', '--push'], ['v1.2.3', '--publish', 'extra']]) {
        expect(() => parseReleaseArgs(args)).toThrow();
    }
});

test('the release notes come only from the exact tagged changelog section', () => {
    const changes = '# Changes\r\n\r\n## 1.2.30\r\n\r\nNewer\r\n## 1.2.3\r\n\r\n### Fix\r\n\r\n- Bug\r\n\r\n## 1.2.2\r\nOlder';
    expect(releaseNotes(changes, 'v1.2.3')).toBe('### Fix\n\n- Bug\n');
    expect(releaseNotes(changes, 'v1.2.2')).toBe('Older\n');
    expect(() => releaseNotes(changes, 'v1.2.4')).toThrow();
    expect(() => releaseNotes('## 1.2.3\n\n## 1.2.2\nOld', 'v1.2.3')).toThrow();
});

test('standalone asset names are stable across releases', () => {
    expect(ALL_MAINSTREAM_TARGETS.map(archiveName).sort()).toEqual([
        'zentao-cli-darwin-arm64.tar.gz', 'zentao-cli-darwin-x64.tar.gz',
        'zentao-cli-linux-arm64.tar.gz', 'zentao-cli-linux-x64.tar.gz', 'zentao-cli-windows-x64.zip',
    ]);
});

test('platform checks reject wrong CPU, executable format and Linux runtime', () => {
    const linux = 'ELF 64-bit LSB executable, ARM aarch64, interpreter /lib/ld-linux-aarch64.so.1';
    verifyArchitecture('linux-arm64', linux);
    verifyArchitecture('windows-x64', 'PE32+ executable (console) x86-64, for MS Windows');
    verifyArchitecture('darwin-x64', 'Mach-O 64-bit executable x86_64');
    expect(() => verifyArchitecture('linux-x64', linux)).toThrow();
    expect(() => verifyArchitecture('darwin-arm64', linux)).toThrow();
    expect(() => verifyArchitecture('linux-arm64', linux.replace('ld-linux', 'ld-musl'))).toThrow();
});

test('only missing assets of a matching draft may be uploaded', () => {
    const tag = 'v1.2.3';
    const checksums = new Map([['example.zip', '123'], ['SHA256SUMS', '456']]);
    const file = { name: 'example.zip', state: 'uploaded', digest: 'sha256:123' };
    const draft = { id: 1, body: 'Changes', draft: true, tag_name: tag, prerelease: false, assets: [file] };
    expect(missingAssets(draft, tag, checksums)).toEqual(['SHA256SUMS']);
    expect(missingAssets({ ...draft, assets: [file, { ...file, name: 'SHA256SUMS', digest: 'sha256:456' }] }, tag, checksums)).toEqual([]);
    for (const change of [{ draft: false }, { tag_name: 'v1.2.4' }, { prerelease: true }, { assets: [file, file] },
        { assets: [{ ...file, name: 'unrelated.zip' }] }, { assets: [{ ...file, digest: 'sha256:other' }] },
        { assets: [{ ...file, state: 'starter' }] }]) {
        expect(() => missingAssets({ ...draft, ...change }, tag, checksums)).toThrow();
    }
});
