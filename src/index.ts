import { getModule } from './modules/helper.js';
import { brandText } from './brand.js';
import { kebabCase } from './modules/contract.js';
import { CommanderError } from 'commander';
import { createProgram, createRootCommand } from './cli.js';
import { registerAllCommands } from './commands/index.js';
import { checkHelpTarget } from './commands/help.js';
import { completionOptions } from './commands/autocomplete.js';
import { discoveryVersion } from './commands/discovery.js';
import type { GlobalOptions } from './types/index.js';
import { ZentaoError, fileRecoveryDetails, formatError, mapSdkError } from './errors.js';
import { setConfigPath } from './config/store.js';
import { startCommandLifecycle, commandAbortReason } from './utils/lifecycle.js';
import { notifySkillUpdates } from './skills/notice.js';

const argv = process.argv.slice(2);
function argumentValue(name: string): string | undefined {
    let result: string | undefined;
    for (let index = 0; index < argv.length; index++) {
        const arg = argv[index];
        if (arg === '--') break;
        const separator = arg.indexOf('=');
        const flag = separator < 0 ? arg : arg.slice(0, separator);
        const option = program.options.find(option => option.long === flag || option.short === flag);
        if (!option) continue;
        // Required values can look like flags, including --assistant '--config=...'.
        const value = separator >= 0 ? arg.slice(separator + 1) : option.required ? argv[++index] : undefined;
        if (option.long === name) result = value;
    }
    return result;
}

function showsModuleHelp(module: string | undefined, action: string | undefined, remaining: string[]): boolean {
    if (!remaining.length) return !action;
    const isHelp = (word: string) => word === '--help' || word === '-h';
    if (!remaining.some(isHelp)) return false;
    if (!action || isHelp(remaining[0])) return true;
    // A required business option can consume a literal "--help" as its value.
    const resource = createProgram().commands.find(cmd => cmd.name() === module);
    const command = resource?.commands.find(cmd => cmd.name() === action);
    return (command?.parseOptions(remaining).unknown ?? remaining).some(isHelp);
}

const program = createRootCommand();
let cleanup: (() => void) | undefined;
program.hook('preAction', (_root, command) => {
    const options = command.optsWithGlobals();
    if (options.format === 'raw' && command.name() !== 'token' && !getModule(command.parent?.name() ?? '')?.actions.some(action => kebabCase(action.name) === command.name())) {
        throw new ZentaoError('E2009', { option: 'raw', reason: 'raw 仅适用于具有原始服务端响应的业务命令' });
    }
    cleanup ??= startCommandLifecycle(options);
});
try {
    const { operands, unknown } = program.parseOptions(argv);
    const [name, action] = operands;
    const options = program.opts<GlobalOptions>();
    // Completion scripts pass the command being completed after "--", including its global options.
    const completing = name === 'completion' && action === 'candidates';
    const siteOptions = completing ? completionOptions(program, operands.slice(2)) : options;
    const path = siteOptions.config ?? process.env[brandText('ZENTAO_CONFIG_FILE')];
    if (path?.trim()) setConfigPath(path);
    const listing = completing || (name === 'help' && (!action || getModule(action)))
        || ((!name || getModule(name)) && showsModuleHelp(name, action, unknown));
    let version: string | undefined;
    if (listing && options.format !== 'raw') {
        cleanup = startCommandLifecycle(siteOptions);
        version = await discoveryVersion(siteOptions, completing);
        if (version && !completing) {
            const [module, operation] = name === 'help' ? operands.slice(1) : operands;
            checkHelpTarget(module, operation, version);
        }
    }
    registerAllCommands(program, version);
    program.hook('postAction', (_root, command) => {
        if (!process.exitCode) notifySkillUpdates(name, command.optsWithGlobals());
    });
    await program.parseAsync(process.argv);
} catch (error) {
    if (error instanceof CommanderError && error.exitCode === 0) {
        process.exitCode = 0;
    } else {
        const aborted = commandAbortReason();
        const recovery = aborted && error && typeof error === 'object' && 'details' in error ? fileRecoveryDetails(error.details) : undefined;
        const normalized = aborted ? new ZentaoError(aborted === 'deadline' ? 'E5001' : 'E5003', undefined, recovery)
            : error instanceof CommanderError ? new ZentaoError('E2009', { option: 'argv', reason: error.message.replace(/^error: /, '').trim() })
                : error instanceof ZentaoError ? error : mapSdkError(error);
        const domain = normalized instanceof ZentaoError ? normalized : new ZentaoError('E2008', { url: '', status: '', serverResponse: normalized instanceof Error ? normalized.message : String(normalized) });
        process.stderr.write(formatError(domain, argumentValue('--format') ?? 'table') + '\n');
        process.exitCode = aborted === 'interrupt' || ['5003', '1008'].includes(domain.code) ? 130
            : error instanceof CommanderError || ['2001', '2003', '2004', '2005', '2007', '2009'].includes(domain.code) ? 2 : 1;
    }
} finally { cleanup?.(); }
