import { resolveAuthSource } from '../auth/flow.js';
import { Command } from 'commander';
import { getProfileConfig, setProfileConfig, getConfigPath } from '../config/store.js';
import { emitResult } from '../utils/output.js';
import { DEFAULT_CONFIG, preferences, type UserConfig } from '../config/defaults.js';
import { ZentaoError } from '../errors.js';

function configKey(name: string): keyof UserConfig {
    if (!Object.hasOwn(DEFAULT_CONFIG, name)) throw new ZentaoError('E2004', { field: name, value: '' });
    return name as keyof UserConfig;
}

function parseConfigValue(key: keyof UserConfig, value: string): unknown {
    const invalid = () => new ZentaoError('E2004', { field: key, value });
    let input: unknown = value;
    if (key === 'pagers') {
        try { input = JSON.parse(value); } catch { throw invalid(); }
        // Zod ignores __proto__ when parsing records. Check that entry before preserving the original keys.
        if (input && typeof input === 'object' && Object.hasOwn(input, '__proto__')
            && !preferences.shape.pagers.valueType.safeParse(Reflect.get(input, '__proto__')).success) throw invalid();
    } else if (typeof DEFAULT_CONFIG[key] === 'number') {
        input = Number(value);
    } else if (typeof DEFAULT_CONFIG[key] === 'boolean') {
        if (value === 'true') input = true;
        if (value === 'false') input = false;
    }
    if (!preferences.shape[key].safeParse(input).success) throw invalid();
    return input;
}

/** Configuration writes patch one field in the selected saved profile. */
export function registerConfigCommand(program: Command): void {
    const config = program.command('config').description('查询配置来源并修改已保存账号的偏好');
    config.action(() => config.outputHelp());
    const selected = (cmd: Command) => {
        try { return resolveAuthSource(cmd.optsWithGlobals().profile).profile; }
        catch (error) {
            if (error instanceof ZentaoError && error.code === '1006') return undefined;
            throw error;
        }
    };
    config.command('path').description('显示配置文件路径').action((_opts, cmd: Command) => emitResult({ path: getConfigPath() }, cmd.optsWithGlobals()));
    config.command('list').description('列出有效配置及来源').action((_opts, cmd: Command) => {
        const profile = selected(cmd);
        const values = profile ? getProfileConfig(profile) : DEFAULT_CONFIG;
        emitResult(Object.entries(DEFAULT_CONFIG).map(([key]) => ({ key, value: values[key as keyof typeof values],
            source: profile?.config && Object.hasOwn(profile.config, key) ? 'profile' : 'default' })), cmd.optsWithGlobals());
    });
    config.command('get').argument('<key>').description('查看一个配置项').action((name: string, _opts, cmd: Command) => {
        const key = configKey(name);
        const profile = selected(cmd);
        const values = profile ? getProfileConfig(profile) : DEFAULT_CONFIG;
        emitResult({ key, value: values[key], source: profile?.config && Object.hasOwn(profile.config, key) ? 'profile' : 'default' }, cmd.optsWithGlobals());
    });
    config.command('set').argument('<key>').argument('<value>').description('修改一个配置项').action((name: string, value: string, _opts, cmd: Command) => {
        const key = configKey(name);
        const parsed = parseConfigValue(key, value);
        const profile = selected(cmd);
        if (!profile) throw new ZentaoError('E1006');
        setProfileConfig(profile, key, parsed);
        emitResult({ key, value: parsed, source: 'profile' }, cmd.optsWithGlobals());
    });
    config.command('unset').argument('<key>').description('恢复默认值').action((name: string, _opts, cmd: Command) => {
        const key = configKey(name);
        const profile = selected(cmd);
        if (!profile) throw new ZentaoError('E1006');
        setProfileConfig(profile, key, undefined);
        emitResult({ key, value: DEFAULT_CONFIG[key], source: 'default' }, cmd.optsWithGlobals());
    });
}
