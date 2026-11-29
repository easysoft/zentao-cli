import { expect, test } from 'bun:test';
import { architectureViolations, runtimeImports } from '../scripts/architecture.js';

test('production runtime modules are acyclic and shared code stays independent of transport adapters', () => {
    expect(architectureViolations(runtimeImports())).toEqual([]);
});

test('architecture diagnostics identify the dependency that closes a cycle or crosses an adapter boundary', () => {
    expect(architectureViolations({
        'src/mcp/tools.ts': ['src/modules/params.ts'],
        'src/modules/params.ts': ['src/mcp/tools.ts', 'commander'],
        'src/commands/register-modules.ts': ['src/mcp/tools.ts'],
        'src/commands/mcp.ts': ['src/mcp/tools.ts'],
    })).toEqual([
        'Adapter dependency: src/modules/params.ts -> src/mcp/tools.ts',
        'Cycle: src/mcp/tools.ts -> src/modules/params.ts -> src/mcp/tools.ts',
        'Adapter dependency: src/modules/params.ts -> commander',
        'Adapter dependency: src/commands/register-modules.ts -> src/mcp/tools.ts',
    ]);
});
