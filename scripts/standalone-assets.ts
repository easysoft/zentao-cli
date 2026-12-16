// Keep this module independent of Bun so the static site can use the same names.
export const ALL_MAINSTREAM_TARGETS = [
    'darwin-x64',
    'darwin-arm64',
    'linux-x64',
    'linux-arm64',
    'windows-x64',
] as const;

export type StandaloneTarget = typeof ALL_MAINSTREAM_TARGETS[number];
export const REPOSITORY = 'easysoft/zentao-cli';
export const CHECKSUMS = 'SHA256SUMS';

export function archiveName(target: StandaloneTarget): string {
    return `zentao-cli-${target}.${target.startsWith('windows-') ? 'zip' : 'tar.gz'}`;
}
