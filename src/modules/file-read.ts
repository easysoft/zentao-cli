import { readFile, ZentaoError as SdkError, type FileResponseType, type ZentaoClient } from 'zentao-api';
import { ZentaoError } from '../errors.js';
import type { ModuleActionOptions } from '../types/index.js';
import type { DocumentImage } from './file-url.js';

/** The SDK verifies the document and gid before fetching any bytes. */
export async function readDocumentImage<T extends FileResponseType>(
    client: ZentaoClient, image: DocumentImage, responseType: T, options: ModuleActionOptions,
) {
    try {
        const { data } = await readFile(image, {
            client, responseType, actionAssistant: options.assistant,
            timeout: options.timeout, insecure: options.insecure, signal: options.signal,
        });
        return data;
    } catch (error) {
        if (error instanceof SdkError && error.code === 'E_FILE_REFERENCE_MISMATCH') {
            throw new ZentaoError('E2013', { path: `文档 #${image.docID} 中的图片` });
        }
        throw error;
    }
}
