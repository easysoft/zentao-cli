import { describe, test, expect } from 'bun:test';
import { getModule, getModuleNames, isModuleName, getAllModules, getObjectProps } from '../src/modules';
import { findAction, getAvailableActions, getAction } from '../src/modules';

describe('module registry (zentao-api)', () => {
    test('contains expected modules', () => {
        const names = getModuleNames();
        expect(names).toContain('product');
        expect(names).toContain('bug');
        expect(names).toContain('task');
        expect(names).toContain('story');
        expect(names).toContain('user');
        for (const name of ['issue', 'risk', 'meeting', 'workflow', 'doc', 'todo', 'my', 'db', 'knowledge', 'knowledgelib']) {
            expect(names).toContain(name);
        }
    });

    test('getAllModules returns every registered module', () => {
        expect(getAllModules().length).toBe(getModuleNames().length);
    });

    test('getModule returns module by name', () => {
        const mod = getModule('product');
        expect(mod).toBeDefined();
        expect(mod!.name).toBe('product');
        const listAction = findAction(mod!, 'list');
        expect(listAction).toBeDefined();
        expect(listAction!.path).toBe('/products');
    });

    test('getModule is case insensitive', () => {
        expect(getModule('Product')).toBeDefined();
        expect(getModule('BUG')).toBeDefined();
    });

    test('getModule returns undefined for unknown module', () => {
        expect(getModule('nonexistent')).toBeUndefined();
    });

    test('getObjectProps returns definitions for a module object', () => {
        const props = getObjectProps('product');
        expect(props.id).toBe('编号');
        expect(props.name).toBe('产品名称');
    });

    test('only modules without SDK property metadata have empty definitions', () => {
        const missing = getModuleNames().filter(name => Object.keys(getObjectProps(name)).length === 0);
        expect(missing.sort()).toEqual([
            'auditplan', 'baseline', 'change', 'db', 'deliverable', 'knowledge', 'knowledgelib', 'nc',
            'opportunity', 'process', 'relation', 'repo', 'resourcecalendar', 'setting', 'space', 'weekly', 'workflowgroup',
        ]);
    });

    test('isModuleName identifies valid modules', () => {
        expect(isModuleName('product')).toBe(true);
        expect(isModuleName('unknown')).toBe(false);
    });

    test('bug module has correct actions', () => {
        const bug = getModule('bug')!;
        const actions = bug.actions.map((a) => a.name);
        expect(actions).toContain('resolve');
        expect(actions).toContain('close');
        expect(actions).toContain('activate');
        expect(actions).toContain('confirm');
    });

    test('task module has correct actions', () => {
        const task = getModule('task')!;
        const actions = task.actions.map((a) => a.name);
        expect(actions).toContain('start');
        expect(actions).toContain('finish');
        expect(actions).toContain('close');
        expect(actions).toContain('activate');
    });

    test('product module has list operation', () => {
        const product = getModule('product')!;
        const listAction = findAction(product, 'list');
        expect(listAction).toBeDefined();
        expect(listAction!.name).toBe('list');
    });

    test('bug module has no top-level list (scoped list)', () => {
        const bug = getModule('bug')!;
        const listAction = findAction(bug, 'list');
        expect(listAction).toBeDefined();
        expect(listAction!.path).toBe('/{scope}/{scopeID}/bugs');
    });
});

describe('action lookup', () => {
    test('getAction resolves ls alias to list', () => {
        const mod = getModule('product')!;
        expect(getAction(mod, 'ls')?.type).toBe('list');
        expect(getAction(mod, 'list')?.type).toBe('list');
    });

    test('getAction resolves extension actions', () => {
        const mod = getModule('bug')!;
        expect(getAction(mod, 'resolve')?.name).toBe('resolve');
        expect(getAction(mod, 'RESOLVE')?.name).toBe('resolve');
    });

    test('getAction returns undefined for unknown action', () => {
        const mod = getModule('bug')!;
        expect(getAction(mod, 'nonexistent')).toBeUndefined();
    });

    test('getAvailableActions returns action names', () => {
        const mod = getModule('story')!;
        const actions = getAvailableActions(mod);
        expect(actions).toContain('change');
        expect(actions).toContain('close');
        expect(actions).toContain('activate');
        expect(actions).toContain('getGrades');
        expect(actions).toContain('updateModule');
        expect(actions).not.toContain('list');
        expect(getAvailableActions(getModule('doc')!)).toContain('createMyDoc');
        expect(getAvailableActions(getModule('my')!)).toContain('tasks');
    });
});
