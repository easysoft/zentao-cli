import { parseFileReference } from 'zentao-api/url';
import { ZentaoError } from '../errors.js';

export function supportsFileUrl(moduleName: string, actionName: string): boolean {
    return moduleName === 'file' && (actionName === 'get' || actionName === 'read');
}

function invalidFileUrl(): ZentaoError {
    return new ZentaoError('E2009', { option: 'url', reason: '请提供当前站点的附件读取或下载链接' });
}

/** Distinguish a checked editor URL from an arbitrary object in MCP params. */
export class DocumentImage {
    readonly type = 'documentImage';
    constructor(readonly docID: number, readonly gid: string) {}
}

export function fileTargetAtSite(url: string, siteUrl?: string): number | DocumentImage {
    const ref = parseFileReference(url, siteUrl);
    if (ref?.type === 'documentImage') return new DocumentImage(ref.docID, ref.gid);
    // Bare IDs and file:ID are SDK references, but the url field requires a page route.
    if (ref?.method) return ref.fileID;
    throw invalidFileUrl();
}

/** Check the route before looking up credentials. Only qualified URLs also need a site check. */
export function resolveFileUrl(url: string, action: string, checkSite?: (url: string) => void): number | DocumentImage {
    let origin: string | undefined;
    if (/^(?:https?:)?\/\//i.test(url.trim())) {
        if (!checkSite) throw invalidFileUrl();
        try { origin = new URL(url, 'https://zentao.invalid/').origin; } catch { throw invalidFileUrl(); }
    }
    const target = fileTargetAtSite(url, origin);
    if (target instanceof DocumentImage && action !== 'read') throw invalidFileUrl();
    if (origin) checkSite!(url);
    return target;
}
