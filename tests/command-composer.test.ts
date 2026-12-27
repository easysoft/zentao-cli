import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { readCommandReference } from '../site/command-explorer.js';
import {
    callParts,
    commandFields,
    composeCommand,
    composedText,
    describeParameter,
    quoteArgument,
    type Contract,
} from '../scripts/command-composer.js';

const entries = new Map(readCommandReference(readFileSync('docs/command-reference.html', 'utf8')).entries.map(entry => [entry.id, entry]));

function compose(id: string, values: Record<string, string> = {}) {
    const entry = entries.get(id)!;
    const contract = entry.contract as Contract;
    const fields = commandFields(contract);
    const result = composeCommand(entry.title, contract, fields, values);
    return { fields, result, cli: composedText(result.cli), ask: composedText(result.request) };
}

test('a create command starts with placeholders and becomes a runnable call', () => {
    const empty = compose('action-bug-create');
    expect(empty.cli).toBe("zentao bug create --product-id '<所属产品>' --title '<Bug标题>' --opened-build '<影响版本>'");
    expect(empty.result.missing.map(field => field.label)).toEqual(['所属产品', 'Bug标题', '影响版本']);
    expect(empty.ask).toContain('还没有确定，请先问我');
    expect(empty.ask).toContain('我确认后再执行');

    const filled = compose('action-bug-create', {
        productID: '1', title: '登录 后白屏', openedBuild: 'trunk,12', severity: '2', type: 'codeerror',
    });
    expect(filled.cli).toBe("zentao bug create --product-id 1 --title '登录 后白屏' --opened-build trunk --opened-build 12 --severity 2 --type codeerror");
    expect(filled.result.mcp).toEqual({
        name: 'zentao_bug',
        arguments: { action: 'create', params: { productID: 1, title: '登录 后白屏', openedBuild: ['trunk', '12'], severity: 2, type: 'codeerror' } },
    });
    expect(filled.ask).toBe('请用禅道创建Bug：所属产品 1，Bug标题「登录 后白屏」，影响版本 trunk、12，严重程度 2，Bug类型 代码错误。提交前先列出要写入的内容，我确认后再执行。');
    expect(filled.result.missing).toEqual([]);
    expect(composedText(callParts(filled.result.mcp, filled.fields))).toContain('"productID": 1');
});

test('list scope, batch ids and CLI-only output stay consistent across the three views', () => {
    const list = compose('action-bug-list', { scope: 'products', scopeID: '1', browseType: 'assigntome', $view: 'full', $format: 'json' });
    expect(list.cli).toBe('zentao bug list --product 1 --browse-type assigntome --view full --format json');
    expect(list.result.mcp.arguments).toMatchObject({ action: 'list', product: 1, params: { browseType: 'assigntome' } });
    expect(list.result.mcp.arguments).not.toHaveProperty('format');
    expect(list.result.mcp.arguments).not.toHaveProperty('view');

    const batch = compose('action-task-get', { taskID: '108,109', $fields: 'id,name' });
    expect(batch.cli).toBe('zentao task get --ids 108,109 --fields id,name');
    expect(batch.result.mcp.arguments as Record<string, unknown>).toEqual({ action: 'get', ids: [108, 109], pick: 'id,name' });
    expect(batch.ask).toContain('任务ID 108、109');
    expect(batch.ask).not.toContain('确认后再执行');
});

test('invalid numbers stay visible and shell arguments are quoted', () => {
    const bad = compose('action-bug-create', { productID: 'abc', title: 'x', openedBuild: 'trunk' });
    expect(bad.result.invalid.map(item => item.field.label)).toEqual(['所属产品']);
    expect(quoteArgument("it's")).toBe("'it'\\''s'");
    expect(quoteArgument('trunk')).toBe('trunk');
    expect(describeParameter({
        name: 'steps', flag: '--steps', role: 'body', type: 'string', textType: 'html', description: '重现步骤(HTML)',
    }).hint).toBe('(HTML)');
});
