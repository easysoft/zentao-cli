import { execFileSync } from 'node:child_process';

// WorkBuddy runs on Node.js 22. Keep the developer's Node.js for the other checks.
const workbuddy = ['bun', 'run', 'build:workbuddy', '--local'];
if (!execFileSync('node', ['--version'], { encoding: 'utf8' }).startsWith('v22.')) {
    if (!Bun.which('fnm') || !Bun.spawnSync(['fnm', 'exec', '--using=22', 'node', '--version']).success) {
        console.error('WorkBuddy 验证需要 Node.js 22。请切换到 Node.js 22，或通过 fnm 安装该版本。');
        process.exit(1);
    }
    workbuddy.unshift('fnm', 'exec', '--using=22');
}

for (const command of [
    ['bun', 'run', 'check'],
    ['bun', 'run', 'scripts/verify-build-artifacts.ts'],
    ['npm', 'pack', '--dry-run', '--ignore-scripts', '--cache=.cache/npm'],
    ['bun', 'run', 'build:site'],
    ['bun', 'run', 'scripts/verify-site-build.ts'],
    workbuddy,
]) {
    console.log('$ ' + command.join(' '));
    const result = Bun.spawnSync(command, { stdout: 'inherit', stderr: 'inherit' });
    if (!result.success) process.exit(result.exitCode || 1);
}
