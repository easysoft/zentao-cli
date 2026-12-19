import type { Command } from 'commander';
import { getModule } from '../modules/helper.js';
import { kebabCase } from '../modules/contract.js';
import { cliActionContract } from '../modules/cli-input.js';
import { emitResult } from '../utils/output.js';
import { ZentaoError } from '../errors.js';

/** A direct help lookup can explain why a known command was omitted from the list. */
export function checkHelpTarget(name: string | undefined, actionName: string | undefined, version: string): void {
    const mod = name && getModule(name);
    if (!mod) return;
    const available = getModule(mod.name, version);
    if (!actionName && !available) {
        throw new ZentaoError('E2009', { option: mod.name, reason: `当前站点版本 ${version} 没有此模块的可用操作` });
    }
    const action = actionName && mod.actions.find(item => kebabCase(item.name) === actionName);
    if (action && !available?.actions.some(item => item.name === action.name)) {
        throw new ZentaoError('E2010', { action: `${mod.name}/${action.name}`, version, minVersion: action.minVersion.join(' / ') });
    }
}

export function commandDefinition(command: Command): unknown {
    return { name: command.name(), description: command.description(),
        arguments: command.registeredArguments.map(arg => ({ name: arg.name(), required: arg.required, variadic: arg.variadic, description: arg.description })),
        options: command.options.map(option => ({ flags: option.flags, description: option.description, default: option.defaultValue, choices: option.argChoices })),
        commands: command.commands.map(child => ({ name: child.name(), description: child.description() })) };
}
export function registerHelpCommand(program: Command): void {
    program.command('help').description('查看命令定义与当前站点支持的操作').argument('[command]').argument('[action]')
        .action((name: string | undefined, actionName: string | undefined, _opts, cmd: Command) => {
            const options = cmd.optsWithGlobals();
            const resource = name ? program.commands.find(item => item.name() === name) : program;
            const action = actionName ? resource?.commands.find(item => item.name() === actionName) : resource;
            if (!action) throw new ZentaoError('E2009', { option: 'help', reason: '未找到指定命令或操作' });
            if (options.format !== 'json') { action.outputHelp(); return; }
            const mod = name ? getModule(name) : undefined;
            const definition = mod?.actions.find(item => kebabCase(item.name) === actionName);
            emitResult(definition ? cliActionContract(mod!, definition) : commandDefinition(action), options);
        });
}
