import { z } from 'zod';

export const OUTPUT_FORMATS = ['table', 'json', 'markdown', 'raw'] as const;

const pageSize = z.number().int().positive().max(1000);
export const preferences = z.object({
    autoAssistant: z.boolean(),
    defaultOutputFormat: z.enum(OUTPUT_FORMATS),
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
    defaultRecPerPage: 20,
    insecure: false,
    timeout: 10000,
    htmlToMarkdown: true,
    batchFailFast: false,
    pagers: {},
    jsonPretty: false,
};
