import { z } from 'zod';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import type { FileWarning, WriteOutcome } from 'zentao-api';
import { fileRecoveryDetails, mapSdkError, ZentaoError } from '../errors.js';
import type { BatchResult } from '../modules/batch.js';
import type { ListPagerInfo } from '../types/index.js';

const fileWarningsSchema = z.array(z.object({
    stage: z.enum(['resolve', 'upload', 'cleanup']), code: z.string(), message: z.string(),
    field: z.string().optional(), path: z.string().optional(), name: z.string().optional(),
    fileID: z.number().optional(), uid: z.string().optional(),
    objectType: z.string().optional(), objectID: z.number().optional(),
}));

const errorSchema = z.object({
    code: z.string(), message: z.string(), module: z.string().optional(), action: z.string().optional(),
    writeOutcome: z.enum(['not-sent', 'rejected', 'unknown', 'confirmed']).optional(),
});

export const outputSchema = z.object({ data: z.unknown(), resultObjectType: z.string().optional(), error: errorSchema.optional() });
const listMeta = z.object({
    processingScope: z.enum(['page', 'all']),
    returnedCount: z.number().int().nonnegative(),
    totalScope: z.literal('serverBeforeLocalProcessing').optional(),
});
const listOutputSchema = outputSchema.extend({
    pager: z.object({ pageID: z.number(), recPerPage: z.number(), recTotal: z.number() }).optional(),
    meta: listMeta.optional(),
});

const fileFields = {
    fileWarnings: fileWarningsSchema.optional(),
    error: errorSchema.extend({
        details: z.object({
            uid: z.string().optional(), fileIDs: z.array(z.number()).optional(), fileWarnings: fileWarningsSchema.optional(),
        }).optional(),
    }).optional(),
};
const batchMeta = z.object({
    success: z.number().int().nonnegative(),
    failed: z.number().int().nonnegative(),
    skipped: z.number().int().nonnegative(),
});
const batchStatus = z.enum(['success', 'partial', 'fail']).optional().describe('批量结果按输入顺序列在 data 中，每项包含 objectID、ok 和 data、error 或 skipped');
const batchOutputSchema = outputSchema.extend({ status: batchStatus, meta: batchMeta.optional() });
const batchListOutputSchema = listOutputSchema.extend({
    status: batchStatus, meta: z.union([listMeta, batchMeta]).optional(),
});

export function moduleOutputSchema(hasList: boolean, hasHtmlBody: boolean, hasBatch: boolean) {
    const schema = hasList ? (hasBatch ? batchListOutputSchema : listOutputSchema) : (hasBatch ? batchOutputSchema : outputSchema);
    return hasHtmlBody ? schema.extend(fileFields) : schema;
}

export function toolResult(data: unknown, extra?: {
    pager?: ListPagerInfo;
    meta?: z.infer<typeof batchListOutputSchema>['meta'];
    status?: z.infer<typeof batchOutputSchema>['status'];
    fileWarnings?: FileWarning[];
    resultObjectType?: string;
}): CallToolResult {
    const structuredContent = { data: data ?? null, ...extra };
    const textData = extra?.meta || extra?.fileWarnings?.length ? structuredContent : data ?? null;
    return {
        structuredContent,
        content: [{ type: 'text', text: JSON.stringify(textData, null, 2) }],
    };
}

export function toolBatchResult({ data, meta }: BatchResult<ReturnType<typeof toolErrorData>>): CallToolResult {
    const status = meta.failed === 0 ? 'success' : meta.success === 0 ? 'fail' : 'partial';
    return { ...toolResult(data, { status, meta }), ...(status === 'fail' && { isError: true }) };
}

type ErrorContext = { module: string; action: string; writeOutcome?: WriteOutcome };

export function toolErrorData(error: unknown, context?: ErrorContext) {
    error = mapSdkError(error);
    const code = error instanceof ZentaoError ? `E${error.code}` : 'E_INTERNAL';
    const message = error instanceof Error ? error.message : String(error);
    const details = code !== 'E2009' && error instanceof Error && 'details' in error ? fileRecoveryDetails(error.details) : undefined;
    return { code, message, ...context, ...(details && { details }) };
}

export function toolError(error: unknown, context?: ErrorContext): CallToolResult {
    const result = toolErrorData(error, context);
    const { code, message, details } = result;
    const textDetails = context?.writeOutcome ? { writeOutcome: context.writeOutcome, ...details } : details;
    return {
        isError: true,
        structuredContent: { data: null, error: result },
        content: [{ type: 'text', text: `${code}: ${message}${textDetails ? '\n' + JSON.stringify(textDetails) : ''}` }],
    };
}
