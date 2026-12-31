import { Command, Help, Option } from 'commander';
import { FIELD_VIEWS, OUTPUT_FORMATS } from './config/defaults.js';
import { registerAllCommands } from './commands/index.js';
import { getModuleNames } from './modules/helper.js';
import { getCliVersion } from './utils/version.js';
import { ZentaoError } from './errors.js';
import { brandText } from './brand.js';
import { validateAssistant } from './api/assistant.js';

function formatHelp(command: Command, helper: Help): string {
    if (command.parent) return Help.prototype.formatHelp(command, helper);

    const moduleNames = new Set(getModuleNames());
    const width = helper.padWidth(command, helper);
    const builtins: string[] = [];
    const modules: string[] = [];
    for (const child of helper.visibleCommands(command)) {
        const group = moduleNames.has(child.name()) ? modules : builtins;
        group.push(helper.formatItem(helper.subcommandTerm(child), width, helper.subcommandDescription(child), helper));
    }

    // Let Commander render usage and options at the same width as both command groups.
    helper.visibleCommands = () => [];
    helper.padWidth = () => width;
    const lines = [Help.prototype.formatHelp(command, helper)];
    if (builtins.length) lines.push('内置命令:', ...builtins, '');
    if (modules.length) lines.push(brandText('禅道模块命令:'), ...modules, '');
    return lines.join('\n');
}

function positiveMilliseconds(option: string, value: string): number {
    if (!/^\d+$/.test(value) || !Number.isSafeInteger(Number(value)) || Number(value) < 1) {
        throw new ZentaoError('E2009', { option, reason: '必须为正安全整数（毫秒）' });
    }
    return Number(value);
}
export function createRootCommand(): Command {
    const program = new Command();
    const localize = (text: string) => text.replace(/^Usage:/gm, '用法:').replace(/^Options:/gm, '选项:')
        .replace(/^Commands:/gm, '命令:').replace(/display help for command/g, '显示命令帮助');
    program.configureOutput({ writeOut: text => process.stdout.write(localize(text)), writeErr: text => process.stderr.write(localize(text)), outputError: () => {} });
    program.configureHelp({ formatHelp });
    program.name(brandText('zentao')).description(brandText('禅道命令行工具'))
        .version(getCliVersion(), '-V, --version', '显示 CLI 版本号')
        .helpOption('-h, --help', '显示命令帮助')
        .addOption(new Option('--format <format>', '输出格式').choices(OUTPUT_FORMATS))
        .addOption(new Option('--view <view>', '查询字段视图：基础（列表默认）、常用（详情默认）或全部，--fields 优先').choices(FIELD_VIEWS))
        .option('--profile <key>', '仅本次命令选择账号（优先于环境凭据）')
        .option('--prefer-password', '同时提供密码和 Token 时，本次优先用密码获取新 Token')
        .option('--assistant <value>', '本次操作来源标记；空字符串关闭标记', validateAssistant)
        .option('--config <file>', brandText('配置文件路径（也支持 ZENTAO_CONFIG_FILE）'))
        .option('--no-input', '禁止浏览器、输入提示和选择菜单')
        .option('-y, --yes', '确认操作，不补全缺失参数')
        .option('--quiet', '压制进度和提示，保留结果和错误')
        .addOption(new Option('--output-color <mode>', '终端输出颜色').choices(['auto', 'always', 'never']).default('auto'))
        .option('--insecure', '跳过 TLS 证书验证')
        .option('--timeout <ms>', '单次 HTTP 请求超时', value => positiveMilliseconds('--timeout', value))
        .option('--command-timeout <ms>', '整条命令的超时时间，含认证和预取', value => positiveMilliseconds('--command-timeout', value))
        .exitOverride();
    program.action(() => program.outputHelp());
    return program;
}

export function createProgram(): Command {
    const program = createRootCommand();
    registerAllCommands(program);
    return program;
}
