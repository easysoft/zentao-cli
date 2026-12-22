import type { WriteOutcome } from 'zentao-api';
import { fileRecoveryDetails, ZentaoError } from '../errors.js';
import type { ModuleExecutionResult } from './executor.js';

export function resultMeta(execution: ModuleExecutionResult): Record<string, unknown> | undefined {
    const { meta, fileWarnings, resultObjectType } = execution;
    if (!resultObjectType && !fileWarnings?.length) return meta;
    return { ...meta, ...(resultObjectType && { resultObjectType }), ...(fileWarnings?.length && { fileWarnings }) };
}

type BatchItem<E> =
    | { objectID: number; ok: true; data: unknown; meta?: Record<string, unknown> }
    | { objectID: number; ok: false; error: E }
    | { objectID: number; ok: false; skipped: true };

export interface BatchResult<E> {
    data: BatchItem<E>[];
    meta: { success: number; failed: number; skipped: number };
}

/** Execute validated targets sequentially. Each write has its own receipt and recovery details. */
export async function executeBatch<E>(ids: number[], options: {
    signal?: AbortSignal;
    failFast?: boolean;
    execute: (id: number, onWriteOutcome: (outcome: WriteOutcome) => void) => Promise<ModuleExecutionResult>;
    toError: (error: unknown, writeOutcome?: WriteOutcome) => E;
}): Promise<BatchResult<E>> {
    const { signal, failFast, execute, toError } = options;
    const data: BatchItem<E>[] = [];
    const meta = { success: 0, failed: 0, skipped: 0 };
    for (const objectID of ids) {
        signal?.throwIfAborted();
        if (failFast && meta.failed) {
            data.push({ objectID, ok: false, skipped: true });
            meta.skipped++;
            continue;
        }
        let writeOutcome: WriteOutcome | undefined;
        try {
            const result = await execute(objectID, outcome => { writeOutcome = outcome; });
            const itemMeta = resultMeta(result);
            data.push({ objectID, ok: true, data: result.action.type === 'delete' ? null : result.data ?? null,
                ...(itemMeta && { meta: itemMeta }) });
            meta.success++;
        } catch (error) {
            if (signal?.aborted && error instanceof ZentaoError && fileRecoveryDetails(error.details)) throw error;
            signal?.throwIfAborted();
            data.push({ objectID, ok: false, error: toError(error, writeOutcome) });
            meta.failed++;
        }
    }
    return { data, meta };
}
