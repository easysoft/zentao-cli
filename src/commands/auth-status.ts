import { Command } from 'commander';
import { resolveAuthSource, ensureAuth } from '../auth/flow.js';
import { selectCredential } from '../auth/login.js';
import { verifySession } from '../auth/session.js';
import { getConfigPath } from '../config/store.js';
import { emitResult } from '../utils/output.js';
export function registerAuthStatusCommand(program: Command): void {
    program.command('status').description('显示认证来源；默认离线').option('--verify', '连接服务器验证凭据')
        .action(async (_opts, cmd: Command) => {
            const options = cmd.optsWithGlobals();
            const auth = resolveAuthSource(options.profile);
            if (options.verify) {
                const context = await ensureAuth(options, auth);
                await verifySession(context.client, context.profile);
            }
            emitResult({ source: auth.source, server: auth.server, account: auth.account,
                credentialType: selectCredential(auth, options.preferPassword).type, configFile: auth.source === 'profile' ? getConfigPath() : null,
                verified: Boolean(options.verify) }, options);
        });
}
