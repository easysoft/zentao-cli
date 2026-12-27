import { brandText, brandMetadata } from '../brand.js';
import * as sdk from 'zentao-api';
import type { FieldView, ModuleDefinition, ModuleAction } from '../types/index.js';

// Older servers can reassign a previous upload on a later write with the same token (#25).
const FILE_BINDING_MINIMUMS = ['23.0', 'biz14.0', 'max9.0', 'ipd6.0'];
sdk.extendModuleAction('file', 'create', { minVersion: FILE_BINDING_MINIMUMS });

// SDK 0.9.14 provides numeric visibility but does not export the named levels yet.
const legacyLevels = { Core: 1, Common: 2, Extended: 3 } as const;
const FieldDisplayLevel = 'FieldDisplayLevel' in sdk ? sdk.FieldDisplayLevel as typeof legacyLevels : legacyLevels;

/** 按名称（大小写不敏感）查找模块定义；未注册时返回 undefined */
export function getModule(name: string, version?: string): ModuleDefinition | undefined {
    if (!name) return undefined;
    return brandMetadata(sdk.getModule(name, { version }));
}

/** 返回所有已注册模块名，用于生成动态子命令 */
export function getModuleNames(): string[] {
    return sdk.getModuleNames();
}

/** 返回所有已注册模块定义 */
export function getAllModules(version?: string): ModuleDefinition[] {
    return sdk.getModuleNames().flatMap(name => getModule(name, version) ?? []);
}

/** 返回模块对应对象的属性名及中文说明 */
export function getObjectProps(moduleName: string): Record<string, string> {
    return Object.fromEntries(Object.entries(sdk.getObjectProps(moduleName)).map(([key, { label, textType }]) => [
        key, brandText(textType === 'html' ? `${label} (HTML)` : label),
    ]));
}

/** A full view must retain server-specific fields absent from the SDK registry. */
export function getViewFields(objectType: string | undefined, view: FieldView | undefined): string[] | undefined {
    if (!objectType || !view || view === 'full') return undefined;
    const props = sdk.getObjectProps(objectType);
    const keys = Object.keys(props);
    if (!keys.length) return undefined;
    const maxLevel = view === 'basic' ? FieldDisplayLevel.Core : FieldDisplayLevel.Common;
    return keys.filter(key => (props[key].visibility ?? FieldDisplayLevel.Extended) <= maxLevel);
}

/** 按动作名解析 action：支持 `ls` 别名、基础 CRUD 与扩展 action */
export function getAction(mod: ModuleDefinition, actionName: string): ModuleAction | undefined {
    const name = (actionName === 'ls' ? 'list' : actionName).toLowerCase();
    return mod.actions.find(action => action.name.toLowerCase() === name);
}

// Testcase step fields are string arrays in the SDK schema; the registry
// descriptions still illustrate the nested-object form, which the CLI
// rejects. Describe the array form the CLI actually accepts.
const TESTCASE_STEP_DESCRIPTIONS: Record<string, string> = {
    steps: '用例步骤（字符串数组），例如 ["步骤1", "步骤1.1"]',
    expects: '用例步骤期望（字符串数组），例如 ["期望1", "期望1.1"]',
    stepType: '用例步骤类型（字符串数组，元素为 step 或 group），例如 ["group", "step"]',
};

export function testcaseStepDescription(moduleName: string, actionName: string, paramName: string): string | undefined {
    if (moduleName !== 'testcase' || (actionName !== 'create' && actionName !== 'update')) return undefined;
    return TESTCASE_STEP_DESCRIPTIONS[paramName];
}

export const getModuleActionParams: typeof sdk.getModuleActionParams = (moduleName, actionName, options) => {
    const params = sdk.getModuleActionParams(moduleName, actionName, options);
    for (const param of params) {
        const description = testcaseStepDescription(moduleName, actionName, param.name);
        if (description) param.description = description;
    }
    // The SDK consumes an explicit upload uid even though object schemas omit it.
    if (params.some(param => param.role === 'body' && param.textType === 'html') && !params.some(param => param.name === 'uid')) {
        const action = sdk.getModuleAction(moduleName, actionName)!;
        const method = action.method?.toUpperCase();
        if ((method === 'POST' || method === 'PUT') && (action.requestBody?.mediaType ?? 'application/json') === 'application/json') {
            params.push({
                name: 'uid', role: 'body', type: 'string', required: false,
                description: `预上传图片的批次标识。使用上传时的 Token 和 uid 保存单个对象以绑定图片。需 ${FILE_BINDING_MINIMUMS.join(' / ')} 或更新版本。`,
            });
        }
    }
    return brandMetadata(params);
};
