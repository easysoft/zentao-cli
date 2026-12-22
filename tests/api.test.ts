import { describe, test, expect } from 'bun:test';
import { runCliWithoutAuth } from './helpers.js';
import { ZentaoClient, createClient, getServerConfig } from '../src/api/index';
import { ZentaoError } from '../src/errors';

describe('createClient', () => {
    test('constructs correct base URL', () => {
        const client = createClient('https://zentao.example.com', 'token123');
        expect(client.baseUrl).toBe('https://zentao.example.com/api.php/v2');
    });

    test('trims trailing slashes from server URL', () => {
        const client = createClient('https://zentao.example.com///', 'token123');
        expect(client.baseUrl).toBe('https://zentao.example.com/api.php/v2');
    });

    test('preserves port in server URL', () => {
        const client = createClient('https://zentao.example.com:8080', 'token123');
        expect(client.baseUrl).toBe('https://zentao.example.com:8080/api.php/v2');
    });

    test('exposes siteUrl without the API suffix', () => {
        const client = createClient('https://zentao.example.com/', 'token123');
        expect(client.siteUrl).toBe('https://zentao.example.com');
    });

    test('returns an SDK ZentaoClient instance', () => {
        expect(createClient('https://example.com', 'tok')).toBeInstanceOf(ZentaoClient);
    });
});

describe('ZentaoClient HTTP behavior (SDK)', () => {
    function createMockServer(handler: (req: Request) => Response | Promise<Response>) {
        return Bun.serve({ port: 0, fetch: handler });
    }

    function makeClient(server: { url: URL }, token = 'test-token') {
        return createClient(server.url.toString(), token);
    }

    test('sends correct token header', async () => {
        let receivedToken: string | undefined;
        const server = createMockServer((req) => {
            receivedToken = req.headers.get('Token') ?? undefined;
            return Response.json({ status: 'success', data: {} });
        });
        try {
            await makeClient(server).get('/test');
            expect(receivedToken).toBe('test-token');
        } finally {
            server.stop();
        }
    });

    test('appends query parameters to URL', async () => {
        let receivedUrl: string | undefined;
        const server = createMockServer((req) => {
            receivedUrl = req.url;
            return Response.json({ status: 'success', data: {} });
        });
        try {
            await makeClient(server).get('/items', { query: { page: 1, recPerPage: 20 } });
            const url = new URL(receivedUrl!);
            expect(url.searchParams.get('page')).toBe('1');
            expect(url.searchParams.get('recPerPage')).toBe('20');
        } finally {
            server.stop();
        }
    });

    test('sends POST with JSON body', async () => {
        let receivedBody: unknown;
        let receivedMethod: string | undefined;
        const server = createMockServer(async (req) => {
            receivedMethod = req.method;
            receivedBody = await req.json();
            return Response.json({ status: 'success', data: { id: 1 } });
        });
        try {
            await makeClient(server).post('/items', { name: 'test' });
            expect(receivedMethod).toBe('POST');
            expect(receivedBody).toEqual({ name: 'test' });
        } finally {
            server.stop();
        }
    });

    test('does not send body for GET requests', async () => {
        let receivedMethod: string | undefined;
        const server = createMockServer((req) => {
            receivedMethod = req.method;
            return Response.json({ status: 'success', data: {} });
        });
        try {
            await makeClient(server).get('/items', { query: { name: 'test' } });
            expect(receivedMethod).toBe('GET');
        } finally {
            server.stop();
        }
    });

    test('returns parsed JSON on success', async () => {
        const server = createMockServer(() =>
            Response.json({ status: 'success', products: [{ id: 1, name: '产品1' }] }),
        );
        try {
            const result = await makeClient(server).get<Record<string, unknown>>('/products');
            expect(result.status).toBe('success');
            expect((result.products as Array<{ name: string }>)[0].name).toBe('产品1');
        } finally {
            server.stop();
        }
    });

    test('PUT sends correct method', async () => {
        let receivedMethod: string | undefined;
        const server = createMockServer(async (req) => {
            receivedMethod = req.method;
            return Response.json({ status: 'success', data: {} });
        });
        try {
            await makeClient(server).put('/items/1', { name: 'updated' });
            expect(receivedMethod).toBe('PUT');
        } finally {
            server.stop();
        }
    });

    test('DELETE sends correct method', async () => {
        let receivedMethod: string | undefined;
        const server = createMockServer((req) => {
            receivedMethod = req.method;
            return Response.json({ status: 'success', data: {} });
        });
        try {
            await makeClient(server).delete('/items/1');
            expect(receivedMethod).toBe('DELETE');
        } finally {
            server.stop();
        }
    });

    test('rejects on custom timeout', async () => {
        const server = createMockServer(async () => {
            await Bun.sleep(200);
            return Response.json({ status: 'success' });
        });
        try {
            const client = createClient(server.url.toString(), 'tok', { timeout: 50 });
            await expect(client.get('/test')).rejects.toThrow();
        } finally {
            server.stop();
        }
    });
});

describe('getServerConfig', () => {
    function createMockServer(handler: (req: Request, url: URL) => Response | Promise<Response>) {
        return Bun.serve({
            port: 0,
            fetch(req) {
                return handler(req, new URL(req.url));
            },
        });
    }

    test('fetches the getconfig endpoint from siteUrl', async () => {
        let receivedPath: string | undefined;
        let receivedMode: string | null = null;
        let receivedToken: string | null = null;
        let requests = 0;
        const server = createMockServer((req, url) => {
            requests++;
            receivedPath = url.pathname;
            receivedMode = url.searchParams.get('mode');
            receivedToken = req.headers.get('Token');
            return Response.json({ version: '22.0' });
        });
        try {
            const client = createClient(server.url.toString(), 'tok');
            const config = await getServerConfig(client);
            expect(receivedPath).toBe('/');
            expect(receivedMode as string | null).toBe('getconfig');
            expect(config.version).toBe('22.0');
            expect(receivedToken).toBeNull();
            expect(await getServerConfig(client)).toEqual(config);
            expect(await client.getZentaoConfig()).toEqual(config);
            expect(requests).toBe(1);
        } finally {
            server.stop();
        }
    });

    test.each([
        [{ status: 'success' }, '2012'],
        [{ version: '22.5.beta1' }, '2011'],
    ])('reports invalid config and version responses: %j', async (body, code) => {
        const server = createMockServer(() => Response.json(body));
        try {
            await expect(getServerConfig(createClient(server.url.toString()))).rejects.toMatchObject({ code });
        } finally {
            server.stop();
        }
    });

    test('preserves a ZenTao subdirectory while using the SDK transport', async () => {
        let receivedPath: string | undefined;
        const server = createMockServer((_req, url) => {
            receivedPath = url.pathname;
            return Response.json({ version: '22.0' });
        });
        try {
            const siteUrl = new URL('zentao/', server.url).toString();
            await getServerConfig(createClient(siteUrl, 'tok'));
            expect(receivedPath).toBe('/zentao/');
        } finally {
            server.stop();
        }
    });

    test('throws ZentaoError on non-ok response', async () => {
        const server = createMockServer(() => new Response('boom', { status: 500 }));
        try {
            await expect(
                getServerConfig(createClient(server.url.toString(), 'tok')),
            ).rejects.toBeInstanceOf(ZentaoError);
        } finally {
            server.stop();
        }
    });

    test('uses the client timeout and maps it to E5001', async () => {
        const server = createMockServer(async () => {
            await Bun.sleep(100);
            return Response.json({ version: '22.0' });
        });
        try {
            await expect(
                getServerConfig(createClient(server.url.toString(), 'tok', { timeout: 10 })),
            ).rejects.toMatchObject({ code: '5001' });
        } finally {
            server.stop();
        }
    });
});

describe('HTTP Basic authentication', () => {
    const site = 'https://pm.example.com/zentao';
    const env = {
        ZENTAO_BASIC_URL: site + '/',
        ZENTAO_BASIC_USER: 'gateway',
        ZENTAO_BASIC_PASSWORD: 'test:密码',
    };

    function withGateway(run: (requests: Headers[]) => Promise<void>) {
        return async () => {
            const original = globalThis.fetch;
            const previous = Object.fromEntries(Object.keys(env).map(key => [key, process.env[key]]));
            const requests: Headers[] = [];
            Object.assign(process.env, env);
            globalThis.fetch = (async (_url: unknown, init: RequestInit) => {
                requests.push(new Headers(init.headers));
                return Response.json({ version: '23.0', status: 'success' });
            }) as unknown as typeof fetch;
            try {
                await run(requests);
            } finally {
                globalThis.fetch = original;
                for (const key of Object.keys(env)) {
                    if (previous[key] === undefined) delete process.env[key];
                    else process.env[key] = previous[key];
                }
            }
        };
    }

    test('covers login, config and authenticated requests without replacing Token', withGateway(async requests => {
        const client = createClient(site);
        await client.post('/users/login', { account: 'demo' });
        await client.getZentaoConfig();
        await createClient(site, 'api-token').get('/bugs');
        expect(requests).toHaveLength(3);
        for (const headers of requests) {
            expect(headers.get('Authorization')).toBe('Basic ' + Buffer.from('gateway:test:密码').toString('base64'));
        }
        expect(requests.map(h => h.get('Token'))).toEqual([null, null, 'api-token']);
    }));

    test('limits credentials to the configured HTTPS site and respects explicit headers', withGateway(async requests => {
        const client = createClient(site);
        await client.fetch(site + '?mode=getconfig', {});
        expect(requests.shift()?.get('Authorization')).toStartWith('Basic ');
        await client.fetch('https://other.example.com/zentao/', {});
        await client.fetch(site + '-other/', {});
        await client.fetch(site + '/../other/', {});
        await createClient('https://other.example.com').get('/bugs');
        await client.get('/bugs', { headers: { authorization: 'Bearer custom' } });
        process.env.ZENTAO_BASIC_URL = 'http://pm.example.com';
        await createClient('http://pm.example.com').get('/bugs');
        expect(requests.map(h => h.get('Authorization'))).toEqual([null, null, null, null, 'Bearer custom', null]);
    }));

    test('both login commands reject unpaired gateway flags without printing credentials', async () => {
        for (const command of [['login'], ['auth', 'login']]) {
            const result = await runCliWithoutAuth([
                ...command, '-s', site, '-u', 'test', '-t', 'fake-api-token', '--basic-password', 'fake-proxy-password',
            ]);
            expect(result.exitCode).not.toBe(0);
            expect(result.stderr).toContain('E2009');
            expect(result.stderr).toContain('--basic-user / --basic-password');
            expect(result.stderr + result.stdout).not.toMatch(/fake-api-token|fake-proxy-password/);
        }
    });

    test('explicit credentials override environment credentials and require verified HTTPS', withGateway(async requests => {
        const basicAuth = { user: 'specific', password: 'example' };
        await createClient(site, 'token', { basicAuth }).get('/bugs');
        expect(requests[0].get('Authorization')).toBe('Basic ' + Buffer.from('specific:example').toString('base64'));
        expect(() => createClient(site, undefined, { basicAuth, insecure: true })).toThrow(ZentaoError);
        expect(() => createClient('http://pm.example.com', undefined, { basicAuth })).toThrow(ZentaoError);
        expect(() => createClient(site, undefined, { basicAuth: { ...basicAuth, user: 'a:b' } })).toThrow(ZentaoError);
    }));

    test('rejects incomplete credentials only for the configured site', withGateway(async () => {
        delete process.env.ZENTAO_BASIC_PASSWORD;
        expect(() => createClient(site)).toThrow(ZentaoError);
        expect(() => createClient('https://other.example.com')).not.toThrow();
    }));
});
