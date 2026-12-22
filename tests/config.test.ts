import { readBasic } from '../src/config/basic-auth.js';
import { saveAndSelectProfile } from './helpers.js';
import { describe, test, expect, beforeEach, afterEach } from 'bun:test';
import Configstore from 'configstore';
import { homedir, tmpdir } from 'node:os';
import { isAbsolute, join, resolve } from 'node:path';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { DEFAULT_CONFIG, preferences } from '../src/config/defaults';
import {
    getConfigPath,
    getConfigData,
    getDefaultConfigPath,
    saveProfile,
    setConfigPath,
    getCurrentProfile,
    getProfile,
    findProfileByKey,
    getAllProfiles,
    removeProfile,
    setCurrentProfile,
    getProfileConfig,
    setProfileConfig,
    updateProfile,
    buildProfile,
    profileKey,
} from '../src/config/store';
import type { Profile } from '../src/types/config';
import { mockProfile, resetConfigStore } from './helpers';
import { ZentaoError, formatError } from '../src/errors.js';

describe('DEFAULT_CONFIG', () => {
    test('has correct default values', () => {
        expect(DEFAULT_CONFIG.defaultOutputFormat).toBe('table');
        expect(DEFAULT_CONFIG.defaultRecPerPage).toBe(20);
        expect(DEFAULT_CONFIG.insecure).toBe(false);
        expect(DEFAULT_CONFIG.timeout).toBe(10000);
        expect(DEFAULT_CONFIG.htmlToMarkdown).toBe(true);
        expect(DEFAULT_CONFIG.batchFailFast).toBe(false);
    });

    test('all preference defaults satisfy their persisted field constraints', () => {
        expect(preferences.strict().parse(DEFAULT_CONFIG)).toEqual(DEFAULT_CONFIG);
    });
});

describe('Profile type validation', () => {
    test('profile structure is correct', () => {
        const profile: Profile = {
            server: 'https://zentao.example.com',
            account: 'admin',
            token: 'test-token',
            loginTime: '2026-04-10T10:00:00Z',
            lastUsedTime: '2026-04-10T10:00:00Z',
        };
        expect(profile.server).toBe('https://zentao.example.com');
        expect(profile.account).toBe('admin');
        expect(profile.token).toBe('test-token');
    });

    test('profile with all optional fields', () => {
        const profile: Profile = {
            server: 'https://zentao.example.com',
            account: 'admin',
            token: 'test-token',
            user: { id: 1, realname: 'Admin' },
            loginTime: '2026-04-10T10:00:00Z',
            lastUsedTime: '2026-04-10T10:00:00Z',
            config: { defaultOutputFormat: 'json' },
        };
        expect(profile.user?.id).toBe(1);
        expect(profile.config?.defaultOutputFormat).toBe('json');
    });
});

describe('setConfigPath', () => {
    let tempDir: string;
    let previousXdg: string | undefined;

    beforeEach(() => {
        previousXdg = process.env.XDG_CONFIG_HOME;
        delete process.env.XDG_CONFIG_HOME;
        resetConfigStore();
        tempDir = mkdtempSync(join(tmpdir(), 'zentao-cli-test-'));
    });

    afterEach(() => {
        if (previousXdg === undefined) delete process.env.XDG_CONFIG_HOME;
        else process.env.XDG_CONFIG_HOME = previousXdg;
        resetConfigStore();
        if (tempDir && existsSync(tempDir)) {
            rmSync(tempDir, { recursive: true, force: true });
        }
    });

    test.each([undefined, '', 'relative/config', '~/config'])('keeps the legacy default for unset, empty or relative XDG: %s', (xdg) => {
        if (xdg !== undefined) process.env.XDG_CONFIG_HOME = xdg;
        resetConfigStore();
        expect(getDefaultConfigPath()).toBe(join(homedir(), '.config', 'zentao', 'zentao.json'));
        expect(getConfigPath()).toBe(getDefaultConfigPath());
    });

    test('uses absolute XDG_CONFIG_HOME without creating directories', () => {
        process.env.XDG_CONFIG_HOME = join(tempDir, 'xdg config');
        resetConfigStore();
        const expected = join(process.env.XDG_CONFIG_HOME, 'zentao', 'zentao.json');
        expect(getDefaultConfigPath()).toBe(expected);
        expect(getConfigPath()).toBe(expected);
        expect(getAllProfiles()).toEqual([]);
        expect(existsSync(process.env.XDG_CONFIG_HOME)).toBe(false);
    });

    test('CLI respects explicit paths before XDG and preserves the old configuration', async () => {
        const legacyDirectory = join(tempDir, '.config', 'zentao');
        const xdgRoot = join(tempDir, 'xdg');
        const xdgDirectory = join(xdgRoot, 'zentao');
        mkdirSync(legacyDirectory, { recursive: true });
        mkdirSync(xdgDirectory, { recursive: true });
        const files = {
            legacy: join(legacyDirectory, 'zentao.json'), xdg: join(xdgDirectory, 'zentao.json'),
            env: join(tempDir, 'env.json'), flag: join(tempDir, 'flag.json'),
        };
        for (const [account, file] of Object.entries(files)) {
            writeFileSync(file, JSON.stringify({
                currentProfile: profileKey(account, mockProfile.server), profiles: [{ ...mockProfile, account }],
            }));
        }
        for (const scenario of [
            { args: [], envFile: '', xdg: xdgRoot, expected: 'xdg' },
            { args: [], envFile: files.env, xdg: xdgRoot, expected: 'env' },
            { args: ['--config', files.flag], envFile: files.env, xdg: xdgRoot, expected: 'flag' },
            { args: [`--config=${files.flag}`], envFile: files.env, xdg: xdgRoot, expected: 'flag' },
            { args: [], envFile: '', xdg: 'relative/path', expected: 'legacy' },
            { args: [], envFile: '', xdg: join(tempDir, 'missing-xdg'), expected: undefined },
        ]) {
            const child = Bun.spawn({
                cmd: [process.execPath, '--no-env-file', 'src/index.ts', ...scenario.args, 'auth', 'status', '--format=json'],
                env: {
                    ...process.env, HOME: tempDir, USERPROFILE: tempDir, XDG_CONFIG_HOME: scenario.xdg,
                    ZENTAO_CONFIG_FILE: scenario.envFile, ZENTAO_URL: '', ZENTAO_ACCOUNT: '', ZENTAO_TOKEN: '', ZENTAO_PASSWORD: '',
                },
                stdin: 'ignore', stdout: 'pipe', stderr: 'pipe',
            });
            const [stdout, stderr, exitCode] = await Promise.all([
                new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited,
            ]);
            expect(exitCode).toBe(scenario.expected ? 0 : 1);
            if (scenario.expected) {
                expect(stderr).toBe('');
                expect(JSON.parse(stdout).data).toMatchObject({
                    account: scenario.expected, configFile: files[scenario.expected as keyof typeof files],
                });
            } else {
                expect(JSON.parse(stderr).error.code).toBe('1006');
                expect(existsSync(scenario.xdg)).toBe(false);
            }
        }
        expect(JSON.parse(readFileSync(files.legacy, 'utf8')).profiles[0].account).toBe('legacy');
    });

    test('展开路径中首段的 ~ 为家目录', () => {
        setConfigPath('~/custom/zt.json');
        expect(getConfigPath()).toBe(join(homedir(), 'custom', 'zt.json'));
    });

    test('单独的 ~ 展开为家目录自身', () => {
        setConfigPath('~');
        expect(getConfigPath()).toBe(homedir());
    });

    test('相对路径基于 CWD 解析为绝对路径', () => {
        setConfigPath('./relative/zt.json');
        const got = getConfigPath();
        expect(isAbsolute(got)).toBe(true);
        expect(got).toBe(resolve('./relative/zt.json'));
    });

    test('绝对路径原样保留', () => {
        const abs = join(tempDir, 'zt.json');
        setConfigPath(abs);
        expect(getConfigPath()).toBe(abs);
    });

    test('空字符串或非法输入抛错', () => {
        expect(() => setConfigPath('')).toThrow();
        expect(() => setConfigPath('   ')).toThrow();
        // @ts-expect-error: 故意传入非字符串以验证运行时校验
        expect(() => setConfigPath(undefined)).toThrow();
    });

    test('store 初始化后再次设置为不同路径应抛错', () => {
        const first = join(tempDir, 'first.json');
        const second = join(tempDir, 'second.json');
        setConfigPath(first);

        saveAndSelectProfile(mockProfile);

        expect(existsSync(first)).toBe(true);
        expect(() => setConfigPath(second)).toThrow();
    });

    test('store 初始化后使用相同路径再次设置应幂等', () => {
        const abs = join(tempDir, 'idempotent.json');
        setConfigPath(abs);

        saveAndSelectProfile(mockProfile);

        expect(() => setConfigPath(abs)).not.toThrow();
        expect(getConfigPath()).toBe(abs);
    });
});

describe('profileKey', () => {
    test('generates account@server key', () => {
        expect(profileKey('admin', 'https://zentao.example.com')).toBe('admin@https://zentao.example.com');
    });
});

describe('profile management', () => {
    let tempDir: string;

    beforeEach(() => {
        resetConfigStore();
        tempDir = mkdtempSync(join(tmpdir(), 'zentao-cli-test-'));
        setConfigPath(join(tempDir, 'config.json'));
    });

    afterEach(() => {
        resetConfigStore();
        if (tempDir && existsSync(tempDir)) {
            rmSync(tempDir, { recursive: true, force: true });
        }
    });

    test.skipIf(process.platform !== 'win32')('DPAPI credentials follow the exact profile across replacement and removal', () => {
        const first = { user: 'proxy-one', password: 'sample:密码' };
        const second = { user: 'proxy-two', password: 'different' };
        saveProfile(mockProfile, first);
        saveProfile({ ...mockProfile, account: 'other' }, second);
        const saved = getProfile(mockProfile.account, mockProfile.server)!;
        expect(readBasic(saved)).toEqual(first);
        expect(readBasic(getProfile('other', mockProfile.server))).toEqual(second);
        expect(() => readBasic({ ...saved, account: 'other' })).toThrow(ZentaoError);
        expect(() => readBasic({ ...saved, server: 'https://other.example.com' })).toThrow(ZentaoError);
        expect(readFileSync(getConfigPath(), 'utf8')).not.toContain(first.password);
        saveProfile({ ...mockProfile, token: 'new-token' });
        expect(readBasic(getProfile(mockProfile.account, mockProfile.server))).toEqual(first);
        saveProfile(mockProfile, second);
        expect(readBasic(getProfile(mockProfile.account, mockProfile.server))).toEqual(second);
        removeProfile(profileKey(mockProfile.account, mockProfile.server));
        expect(getProfile(mockProfile.account, mockProfile.server)).toBeUndefined();
        expect(readBasic(getProfile('other', mockProfile.server))).toEqual(second);
    }, 20000);

    test('reading a missing config does not create a file', () => {
        expect(getCurrentProfile()).toBeUndefined();
        expect(getAllProfiles()).toEqual([]);
        expect(existsSync(join(tempDir, 'config.json'))).toBe(false);
    });

    test.skipIf(process.platform === 'win32')('reading config preserves file permissions, timestamps and content', () => {
        const file = join(tempDir, 'config.json');
        const original = JSON.stringify({
            currentProfile: profileKey(mockProfile.account, mockProfile.server), profiles: [mockProfile],
        });
        writeFileSync(file, original);
        for (const mode of [0o400, 0o640]) {
            chmodSync(file, mode);
            resetConfigStore();
            setConfigPath(file);
            const before = statSync(file);
            expect(getCurrentProfile()).toEqual(mockProfile);
            expect(getAllProfiles()).toEqual([mockProfile]);
            const after = statSync(file);
            expect(after.mode & 0o777).toBe(mode);
            expect(after.mtimeMs).toBe(before.mtimeMs);
            expect(after.ctimeMs).toBe(before.ctimeMs);
            expect(readFileSync(file, 'utf8')).toBe(original);
        }
    });

    test.skipIf(process.platform === 'win32')('restricts file permissions when creating or updating config', () => {
        const directory = join(tempDir, 'private');
        const file = join(directory, 'config.json');
        setConfigPath(file);
        saveAndSelectProfile(mockProfile);
        expect(statSync(directory).mode & 0o777).toBe(0o700);
        expect(statSync(file).mode & 0o777).toBe(0o600);

        for (const operation of [
            () => saveAndSelectProfile({ ...mockProfile, account: 'another-user' }),
            () => setCurrentProfile(mockProfile.account),
            () => setProfileConfig(getCurrentProfile()!, 'timeout', 2000),
            () => removeProfile(profileKey('another-user', mockProfile.server)),
        ]) {
            chmodSync(file, 0o644);
            operation();
            expect(statSync(file).mode & 0o777).toBe(0o600);
        }
    });

    test.each([
        null, [], 'invalid-root', { currentProfile: 1 }, { profiles: {} }, { profiles: [null] },
        { profiles: [{ ...mockProfile, account: null }] },
        { profiles: [{ ...mockProfile, server: 'invalid-url' }] },
        { profiles: [{ ...mockProfile, token: 123 }] },
        { profiles: [{ ...mockProfile, config: { timeout: '1000' } }] },
        { profiles: [{ ...mockProfile, config: { autoAssistant: 'false' } }] },
        { profiles: [{ ...mockProfile, serverConfig: { version: 22.5 } }] },
    ].map(data => ({ data })))('rejects invalid config structure without overwriting it: %#', ({ data }) => {
        const file = join(tempDir, 'config.json');
        const original = JSON.stringify(data);
        writeFileSync(file, original);
        for (const operation of [getConfigData, () => saveAndSelectProfile(mockProfile)]) {
            try {
                operation();
                throw new Error('Expected a config error');
            } catch (error) {
                expect(error).toBeInstanceOf(ZentaoError);
                expect(error).toMatchObject({ code: '1005', details: { operation: 'read', reason: 'invalid_structure', path: file } });
                expect(JSON.stringify(error)).not.toContain(mockProfile.token);
            }
            expect(readFileSync(file, 'utf8')).toBe(original);
        }
    });

    test('distinguishes malformed JSON from an unreadable path without exposing content', () => {
        const file = join(tempDir, 'config.json');
        writeFileSync(file, `{"token":"${mockProfile.token}",`);
        try {
            getConfigData();
            throw new Error('Expected malformed JSON');
        } catch (error) {
            expect(error).toMatchObject({ code: '1005', details: { operation: 'read', reason: 'invalid_json', path: file } });
            expect(JSON.stringify(error)).not.toContain(mockProfile.token);
        }
        resetConfigStore();
        setConfigPath(tempDir);
        try {
            expect(getConfigData).toThrow(expect.objectContaining({
                code: '1005', details: { operation: 'read', reason: 'unreadable', path: tempDir, systemCode: 'EISDIR' },
            }));
            if (process.platform !== 'win32') expect(statSync(tempDir).mode & 0o777).toBe(0o700);
        } finally {
            if (process.platform !== 'win32') chmodSync(tempDir, 0o700);
        }
    });

    test('preserves legacy profiles without timestamps and unknown fields', () => {
        const file = join(tempDir, 'config.json');
        const legacy = { server: mockProfile.server, account: mockProfile.account, token: mockProfile.token, extra: 'preserved' };
        writeFileSync(file, JSON.stringify({ currentProfile: profileKey(legacy.account, legacy.server), profiles: [legacy], extra: true }));
        expect(getCurrentProfile()).toMatchObject(legacy);
        setProfileConfig(getCurrentProfile()!, 'timeout', 2000);
        expect(JSON.parse(readFileSync(file, 'utf8'))).toMatchObject({ extra: true, profiles: [{ extra: 'preserved' }] });
    });

    test.skipIf(process.platform === 'win32')('reports structured save errors for every profile mutation', () => {
        saveAndSelectProfile(mockProfile);
        saveAndSelectProfile({ ...mockProfile, account: 'another-user' });
        const file = join(tempDir, 'config.json');
        const original = readFileSync(file, 'utf8');
        chmodSync(tempDir, 0o500);
        try {
            for (const operation of [
                () => saveAndSelectProfile({ ...mockProfile, token: 'new-token' }),
                () => removeProfile(profileKey(mockProfile.account, mockProfile.server)),
                () => setCurrentProfile(mockProfile.account),
            ]) {
                try {
                    operation();
                    throw new Error('Expected a save error');
                } catch (error) {
                    expect(error).toBeInstanceOf(ZentaoError);
                    expect(JSON.parse(formatError(error as ZentaoError, 'json')).error).toMatchObject({
                        code: '1011', details: { operation: 'write', reason: 'write_failed', path: file, systemCode: 'EACCES' },
                    });
                }
                expect(readFileSync(file, 'utf8')).toBe(original);
            }
        } finally {
            chmodSync(tempDir, 0o700);
        }
    });

    test.each([false, true])('preserves malformed config with an initialized store: %s', (initialized) => {
        if (initialized) saveAndSelectProfile(mockProfile);
        const file = join(tempDir, 'config.json');
        const original = '{"currentProfile":"admin", "profiles": [';
        writeFileSync(file, original);

        for (const operation of [
            () => getAllProfiles(),
            () => saveAndSelectProfile(mockProfile),
            () => removeProfile(profileKey(mockProfile.account, mockProfile.server)),
        ]) {
            expect(operation).toThrow('配置文件损坏或无法读取');
            expect(readFileSync(file, 'utf-8')).toBe(original);
        }
    });

    test('help preserves malformed config and profile reports E1005', async () => {
        const file = join(tempDir, 'config.json');
        const original = '{"profiles": [';
        writeFileSync(file, original);
        for (const argument of ['--help', 'profile']) {
            const child = Bun.spawn({
                cmd: [process.execPath, '--no-env-file', 'src/index.ts', '--config', file, '--format=json', argument, ...(argument === 'profile' ? ['list'] : [])],
                env: { ...process.env, ZENTAO_URL: '', ZENTAO_ACCOUNT: '', ZENTAO_PASSWORD: '', ZENTAO_TOKEN: '' },
                stdin: 'ignore', stdout: 'pipe', stderr: 'pipe',
            });
            const [, stderr, exitCode] = await Promise.all([
                new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited,
            ]);
            expect(exitCode).toBe(argument === '--help' ? 0 : 1);
            if (argument === 'profile') expect(JSON.parse(stderr).error.code).toBe('1005');
            expect(readFileSync(file, 'utf-8')).toBe(original);
        }
    });

    test('saveProfile and getCurrentProfile', () => {
        saveAndSelectProfile(mockProfile);
        const current = getCurrentProfile();
        expect(current).toBeDefined();
        expect(current!.account).toBe('admin');
        expect(current!.server).toBe('https://zentao.example.com');
    });

    test('persists each profile change as one complete config snapshot', () => {
        const file = join(tempDir, 'config.json');
        writeFileSync(file, JSON.stringify({ extra: 'preserved' }));
        const another = { ...mockProfile, account: 'another-user' };
        const firstKey = profileKey(mockProfile.account, mockProfile.server);
        const anotherKey = profileKey(another.account, another.server);
        const snapshots: unknown[] = [];
        const property = Object.getOwnPropertyDescriptor(Configstore.prototype, 'all')!;
        Object.defineProperty(Configstore.prototype, 'all', {
            ...property,
            set(this: Configstore, value: unknown) {
                property.set!.call(this, value);
                snapshots.push(JSON.parse(readFileSync(this.path, 'utf8')));
            },
        });
        try {
            saveAndSelectProfile(mockProfile);
            saveAndSelectProfile(another);
            removeProfile(anotherKey);
            removeProfile(firstKey);
        } finally {
            Object.defineProperty(Configstore.prototype, 'all', property);
        }
        expect(snapshots).toEqual([
            { extra: 'preserved', profiles: [mockProfile] },
            { extra: 'preserved', profiles: [mockProfile], currentProfile: firstKey },
            { extra: 'preserved', profiles: [mockProfile, another], currentProfile: firstKey },
            { extra: 'preserved', profiles: [mockProfile, another], currentProfile: anotherKey },
            { extra: 'preserved', profiles: [mockProfile] },
            { extra: 'preserved', profiles: [] },
        ]);
    });

    test.each([
        { name: 'save', operation: () => saveAndSelectProfile({ ...mockProfile, account: 'another-user' }) },
        { name: 'remove', operation: () => removeProfile(profileKey(mockProfile.account, mockProfile.server)) },
    ])('preserves the previous snapshot when $name cannot commit', ({ operation }) => {
        saveAndSelectProfile(mockProfile);
        const file = join(tempDir, 'config.json');
        const original = readFileSync(file, 'utf8');
        const property = Object.getOwnPropertyDescriptor(Configstore.prototype, 'all')!;
        Object.defineProperty(Configstore.prototype, 'all', {
            ...property,
            set() { throw Object.assign(new Error('Simulated storage failure'), { code: 'ENOSPC' }); },
        });
        try {
            expect(operation).toThrow(expect.objectContaining({
                code: '1011', details: { operation: 'write', reason: 'write_failed', path: file, systemCode: 'ENOSPC' },
            }));
            expect(readFileSync(file, 'utf8')).toBe(original);
            expect(getCurrentProfile()).toEqual(mockProfile);
        } finally {
            Object.defineProperty(Configstore.prototype, 'all', property);
        }
        expect(operation).not.toThrow();
    });

    test('getAllProfiles returns all saved profiles', () => {
        saveAndSelectProfile(mockProfile);
        saveAndSelectProfile({
            ...mockProfile,
            account: 'dev1',
            server: 'https://zentao2.example.com',
        });
        const profiles = getAllProfiles();
        expect(profiles.length).toBe(2);
    });

    test('getProfile finds by account and server', () => {
        saveAndSelectProfile(mockProfile);
        const found = getProfile('admin', 'https://zentao.example.com');
        expect(found).toBeDefined();
        expect(found!.token).toBe('test-token');
    });

    test('getProfile returns undefined for nonexistent', () => {
        saveAndSelectProfile(mockProfile);
        const found = getProfile('nobody', 'https://example.com');
        expect(found).toBeUndefined();
    });

    test('findProfileByKey by full key', () => {
        saveAndSelectProfile(mockProfile);
        const found = findProfileByKey('admin@https://zentao.example.com');
        expect(found).toBeDefined();
        expect(found!.account).toBe('admin');
    });

    test('findProfileByKey by account only', () => {
        saveAndSelectProfile(mockProfile);
        const found = findProfileByKey('admin');
        expect(found).toBeDefined();
        expect(found!.account).toBe('admin');
    });

    test('findProfileByKey by account@hostname', () => {
        saveAndSelectProfile(mockProfile);
        const found = findProfileByKey('admin@zentao.example.com');
        expect(found).toBeDefined();
        expect(found!.account).toBe('admin');
    });

    test('removeProfile removes existing profile', () => {
        saveAndSelectProfile(mockProfile);
        expect(getAllProfiles().length).toBe(1);
        const removed = removeProfile('admin@https://zentao.example.com');
        expect(removed).toBe(true);
        expect(getAllProfiles().length).toBe(0);
    });

    test('removeProfile returns false for nonexistent', () => {
        saveAndSelectProfile(mockProfile);
        const removed = removeProfile('nobody@https://example.com');
        expect(removed).toBe(false);
        expect(getAllProfiles().length).toBe(1);
    });

    test('revoking an old token cannot delete a concurrently refreshed profile', () => {
        saveAndSelectProfile(mockProfile);
        saveProfile({ ...mockProfile, token: 'fresh-token' });
        const key = profileKey(mockProfile.account, mockProfile.server);
        expect(removeProfile(key, mockProfile.token)).toBe(false);
        expect(getCurrentProfile()?.token).toBe('fresh-token');
        expect(removeProfile(key, 'fresh-token')).toBe(true);
        expect(getCurrentProfile()).toBeUndefined();
    });

    test('removing the default clears the selection', () => {
        const profile2: Profile = {
            ...mockProfile,
            account: 'dev1',
            server: 'https://zentao2.example.com',
        };
        saveAndSelectProfile(mockProfile);
        saveAndSelectProfile(profile2);
        expect(getCurrentProfile()!.account).toBe('dev1');

        removeProfile('dev1@https://zentao2.example.com');
        expect(getCurrentProfile()).toBeUndefined();
    });

    test('setCurrentProfile switches active profile', () => {
        const profile2: Profile = {
            ...mockProfile,
            account: 'dev1',
            server: 'https://zentao2.example.com',
        };
        saveAndSelectProfile(mockProfile);
        saveAndSelectProfile(profile2);
        expect(getCurrentProfile()!.account).toBe('dev1');

        const switched = setCurrentProfile('admin@https://zentao.example.com');
        expect(switched).toEqual(mockProfile);
        expect(getCurrentProfile()!.account).toBe('admin');
    });

    test('setCurrentProfile returns undefined for nonexistent key', () => {
        saveAndSelectProfile(mockProfile);
        const switched = setCurrentProfile('nobody@https://example.com');
        expect(switched).toBeUndefined();
    });

    test('saveProfile updates existing profile', () => {
        saveAndSelectProfile(mockProfile);
        saveAndSelectProfile({ ...mockProfile, token: 'new-token' });
        expect(getAllProfiles().length).toBe(1);
        expect(getCurrentProfile()!.token).toBe('new-token');
    });

    test('saveProfile collapses legacy trailing-slash duplicates', () => {
        writeFileSync(join(tempDir, 'config.json'), JSON.stringify({
            currentProfile: 'admin@https://zentao.example.com/',
            profiles: [
                mockProfile,
                { ...mockProfile, server: 'https://zentao.example.com/', token: 'old-token' },
            ],
        }));

        saveAndSelectProfile({ ...mockProfile, token: 'new-token' });

        expect(getAllProfiles()).toEqual([{ ...mockProfile, token: 'new-token' }]);
        expect(getCurrentProfile()!.token).toBe('new-token');
    });
});

describe('profile config', () => {
    let tempDir: string;

    beforeEach(() => {
        resetConfigStore();
        tempDir = mkdtempSync(join(tmpdir(), 'zentao-cli-test-'));
        setConfigPath(join(tempDir, 'config.json'));
    });

    afterEach(() => {
        resetConfigStore();
        if (tempDir && existsSync(tempDir)) {
            rmSync(tempDir, { recursive: true, force: true });
        }
    });

    test('getProfileConfig returns defaults when no config set', () => {
        const config = getProfileConfig(mockProfile);
        expect(config.defaultOutputFormat).toBe(DEFAULT_CONFIG.defaultOutputFormat);
        expect(config.timeout).toBe(DEFAULT_CONFIG.timeout);
    });

    test('getProfileConfig merges profile config with defaults', () => {
        const profile: Profile = { ...mockProfile, config: { defaultOutputFormat: 'json' } };
        const config = getProfileConfig(profile);
        expect(config.defaultOutputFormat).toBe('json');
        expect(config.timeout).toBe(DEFAULT_CONFIG.timeout);
    });

    test('setProfileConfig persists config to profile', () => {
        saveAndSelectProfile(mockProfile);
        setProfileConfig(mockProfile, 'defaultOutputFormat', 'json');
        const current = getCurrentProfile();
        expect(current!.config?.defaultOutputFormat).toBe('json');
    });

    test('updateProfile merges fields and persists', () => {
        saveAndSelectProfile(mockProfile);
        updateProfile(mockProfile, { token: 'updated-token' });
        const current = getCurrentProfile();
        expect(current!.token).toBe('updated-token');
        expect(current!.account).toBe('admin');
    });
});

describe('buildProfile', () => {
    test('builds profile from scratch', () => {
        const profile = buildProfile('https://zentao.example.com', 'admin', 'tok123');
        expect(profile.server).toBe('https://zentao.example.com');
        expect(profile.account).toBe('admin');
        expect(profile.token).toBe('tok123');
        expect(profile.loginTime).toBeDefined();
        expect(profile.lastUsedTime).toBeDefined();
    });

    test('strips trailing slashes from server', () => {
        const profile = buildProfile('https://zentao.example.com/', 'admin', 'tok');
        expect(profile.server).toBe('https://zentao.example.com');
    });

    test('merges with oldProfile preserving config', () => {
        const old: Profile = {
            ...mockProfile,
            config: { defaultOutputFormat: 'json' },
        };
        const profile = buildProfile('https://zentao.example.com', 'admin', 'new-tok', undefined, undefined, old);
        expect(profile.config).toEqual(old.config);
        expect(profile.token).toBe('new-tok');
    });

    test('merges user info from oldProfile', () => {
        const old: Profile = {
            ...mockProfile,
            user: { id: 1, realname: 'Admin' },
        };
        const profile = buildProfile('https://zentao.example.com', 'admin', 'tok', undefined, { realname: 'Super Admin' }, old);
        expect(profile.user).toEqual({ id: 1, realname: 'Super Admin' });
    });
});
