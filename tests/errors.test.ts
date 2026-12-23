import { describe, test, expect } from 'bun:test';
import { ZentaoError as SdkZentaoError } from 'zentao-api';
import { ZentaoError, ERROR_CODES, fileRecoveryDetails, formatError, mapSdkError } from '../src/errors';
import { runCliWithoutAuth } from './helpers';

describe('ZentaoError', () => {
    test('creates error with code and default message', () => {
        const error = new ZentaoError('E1001');
        expect(error.code).toBe('1001');
        expect(error.message).toBe(ERROR_CODES.E1001);
        expect(error.name).toBe('ZentaoError');
    });

    test('replaces placeholders in message', () => {
        const error = new ZentaoError('E1002', { url: 'https://example.com' });
        expect(error.message).toBe('所提供的禅道服务地址 https://example.com 无法访问');
    });

    test('stores details', () => {
        const details = { extra: 'info' };
        const error = new ZentaoError('E2008', undefined, details);
        expect(error.details).toEqual(details);
    });

    test('replaces multiple placeholders', () => {
        const error = new ZentaoError('E2003', { fields: 'name,type', module: 'product' });
        expect(error.message).toContain('name,type');
        expect(error.message).toContain('product');
    });
});

describe('formatError', () => {
    test('formats as markdown', () => {
        const error = new ZentaoError('E1001');
        const result = formatError(error, 'markdown');
        expect(result).toBe('Error(E1001): 必须提供有效的禅道服务地址、用户名和密码或 TOKEN');
    });

    test('formats as json', () => {
        const error = new ZentaoError('E1001');
        const result = formatError(error, 'json');
        const parsed = JSON.parse(result);
        expect(parsed.error.code).toBe('1001');
        expect(parsed.error.message).toBe(ERROR_CODES.E1001);
    });

    test('formats as json with details', () => {
        const error = new ZentaoError('E2008', undefined, { status: 500 });
        const result = formatError(error, 'json');
        const parsed = JSON.parse(result);
        expect(parsed.error.details).toEqual({ status: 500 });
    });

    test('formats as raw same as json', () => {
        const error = new ZentaoError('E1001');
        const jsonResult = formatError(error, 'json');
        const rawResult = formatError(error, 'raw');
        expect(rawResult).toBe(jsonResult);
    });
});

describe('file recovery details', () => {
    test('keeps only valid batch identifiers and documented warning fields', () => {
        const warning = { stage: 'cleanup', code: 'E_HTTP_ERROR', message: '清理失败', field: 'desc',
            path: 'image.png', name: '截图', fileID: 5, uid: 'batch_1', objectType: 'product', objectID: 1 } as const;
        const data = { uid: 'batch_1', fileIDs: [5, 0, '6', null, -1, 1.5], cause: Error('private'),
            fileWarnings: [{ ...warning, token: 'private' }, { ...warning, stage: 'invalid' }, null] };
        expect(fileRecoveryDetails(data)).toEqual({ uid: 'batch_1', fileIDs: [5], fileWarnings: [warning] });
        expect(fileRecoveryDetails({ uid: 'bad\nuid', fileIDs: [], fileWarnings: [false], token: 'private' })).toBeUndefined();
    });

    test.each([
        ['E_HTTP_ERROR', '2008'], ['E_ABORTED', '5003'], ['E_TIMEOUT', '5001'], ['E_FILE_SAVE_UNCONFIRMED', '2016'],
    ] as const)('keeps %s a failure and reports the identifiers for reconciliation', (code, cliCode) => {
        const sdk = new SdkZentaoError(code, undefined, { status: 500, uid: 'batch-1', fileIDs: [7, 8] });
        const error = mapSdkError(sdk) as ZentaoError;
        expect(fileRecoveryDetails(error.details)).toEqual({ uid: 'batch-1', fileIDs: [7, 8] });
        expect(JSON.parse(formatError(error, 'json'))).toMatchObject({ ok: false, error: { code: cliCode } });
        const text = formatError(error, 'table');
        expect(text).toContain('uid=batch-1');
        expect(text).toContain('fileIDs=7,8');
        expect(text).toContain('重试前请先核对');
    });
});

describe('mapSdkError', () => {
    test.each([
        ['E_FILE_RESOLVE_FAILED', '2013', '无法解析富文本图片引用 image.png'],
        ['E_FILE_UPLOAD_FAILED', '2014', '上传响应未提供有效的附件 ID'],
        ['E_FILE_SESSION_CHANGED', '2015', '图片上传期间登录会话已改变'],
        ['E_FILE_SAVE_UNCONFIRMED', '2016', '服务端未确认本次对象的保存结果'],
    ] as const)('localizes %s with only file recovery details', (sdkCode, cliCode, text) => {
        const sdk = new SdkZentaoError(sdkCode, { path: 'image.png' }, { uid: 'batch-1', cause: { token: 'secret' } });
        expect(mapSdkError(sdk)).toMatchObject({ code: cliCode, message: expect.stringContaining(text) });
        expect((mapSdkError(sdk) as ZentaoError).details).toEqual({ uid: 'batch-1' });
    });
    test('maps HTTP 401 to E1004', () => {
        const sdk = new SdkZentaoError('E_HTTP_ERROR', { status: 401, statusText: 'Unauthorized' }, { status: 401, url: 'x' });
        const mapped = mapSdkError(sdk);
        expect(mapped).toBeInstanceOf(ZentaoError);
        expect((mapped as ZentaoError).code).toBe('1004');
    });

    test('maps HTTP 404 to E2002', () => {
        const sdk = new SdkZentaoError('E_HTTP_ERROR', { status: 404, statusText: 'Not Found' }, { status: 404, url: '/x' });
        expect((mapSdkError(sdk) as ZentaoError).code).toBe('2002');
    });

    test('maps HTTP 403 to E2006', () => {
        const sdk = new SdkZentaoError('E_HTTP_ERROR', { status: 403, statusText: 'Forbidden' }, { status: 403 });
        expect((mapSdkError(sdk) as ZentaoError).code).toBe('2006');
    });

    test('maps other HTTP errors to E2008', () => {
        const sdk = new SdkZentaoError('E_HTTP_ERROR', { status: 500, statusText: 'Server Error' }, { status: 500 });
        expect((mapSdkError(sdk) as ZentaoError).code).toBe('2008');
    });

    test('maps timeout to E5001', () => {
        expect((mapSdkError(new SdkZentaoError('E_TIMEOUT')) as ZentaoError).code).toBe('5001');
    });

    test('maps cancellation to E5003', () => {
        expect((mapSdkError(new SdkZentaoError('E_ABORTED')) as ZentaoError).code).toBe('5003');
    });

    test('maps API failure to E2008', () => {
        const sdk = new SdkZentaoError('E_API_FAILED', { message: 'invalid params' });
        expect((mapSdkError(sdk) as ZentaoError).code).toBe('2008');
    });

    test('maps login failure to E1003', () => {
        expect((mapSdkError(new SdkZentaoError('E_LOGIN_FAILED')) as ZentaoError).code).toBe('1003');
    });

    test('maps an invalid login response to E1017 without exposing the upstream payload', () => {
        const sdk = new SdkZentaoError('E_INVALID_LOGIN_RESPONSE', undefined, { body: 'private-token' });
        expect(mapSdkError(sdk)).toMatchObject({ code: '1017', details: undefined });
    });

    test('maps missing param to E2003', () => {
        expect((mapSdkError(new SdkZentaoError('E_MISSING_PARAM', { param: 'title' })) as ZentaoError).code).toBe('2003');
    });

    test('returns CLI ZentaoError unchanged', () => {
        const cli = new ZentaoError('E1006');
        expect(mapSdkError(cli)).toBe(cli);
    });

    test('passes through non-SDK errors', () => {
        const plain = new Error('boom');
        expect(mapSdkError(plain)).toBe(plain);
    });
});

test('CLI reports command errors through the root handler', async () => {
    const domainError = await runCliWithoutAuth(['product', 'list', '--format=json']);
    expect(domainError.exitCode).toBe(1);
    expect(domainError.stdout).toBe('');
    expect(JSON.parse(domainError.stderr).error.code).toBe('1006');

    const plainError = await runCliWithoutAuth(['skill', 'install', 'unknown-agent']);
    expect(plainError.exitCode).toBe(2);
    expect(plainError.stdout).toBe('');
    expect(plainError.stderr).toContain('不支持的 agent: unknown-agent');
});
