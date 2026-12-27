import { z } from 'zod';

export const OUTPUT_FORMATS = ['table', 'json', 'markdown', 'raw'] as const;
export const FIELD_VIEWS = ['basic', 'standard', 'full'] as const;
export type FieldView = typeof FIELD_VIEWS[number];

const pageSize = z.number().int().positive().max(1000);
export const preferences = z.object({
    autoAssistant: z.boolean(),
    defaultOutputFormat: z.enum(OUTPUT_FORMATS),
    defaultListView: z.enum(FIELD_VIEWS),
    defaultDetailView: z.enum(FIELD_VIEWS),
    defaultRecPerPage: pageSize,
    insecure: z.boolean(),
    timeout: z.number().int().positive(),
    htmlToMarkdown: z.boolean(),
    batchFailFast: z.boolean(),
    pagers: z.record(z.string(), pageSize),
    jsonPretty: z.boolean(),
});

export type UserConfig = Partial<z.infer<typeof preferences>>;
export type OutputFormat = typeof OUTPUT_FORMATS[number];

/** 用户配置默认值，当 Profile 中未设置对应字段时使用 */
export const DEFAULT_CONFIG: Required<UserConfig> = {
    autoAssistant: true,
    defaultOutputFormat: 'table',
    defaultListView: 'basic',
    defaultDetailView: 'standard',
    defaultRecPerPage: 20,
    insecure: false,
    timeout: 10000,
    htmlToMarkdown: true,
    batchFailFast: false,
    pagers: {},
    jsonPretty: false,
};
