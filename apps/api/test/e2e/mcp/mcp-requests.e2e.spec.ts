import {Logger} from '@nestjs/common';
import {Throttle, seconds} from '@nestjs/throttler';
import {TOO_MANY_REQUESTS_CODE} from '@wisp/contracts';
import {createConnection} from 'node:net';
import request from 'supertest';
import {DataSource} from 'typeorm';

import {McpController} from '@modules/banking/api/mcp.controller';

import {getApp, webOrigin, withRequestLimitsE2e} from '../../setup/e2e.setup';
import {ACCESS_TOKEN_REFUSED_BODY} from '../../utils/auth-utils';
import {listenOnLoopback} from '../../utils/http-server';
import {createAccessToken, mcpUrl, sessionCookieOf} from '../../utils/mcp-utils';
import {ORIGIN} from '../../utils/origin';
import {createOwner} from '../../utils/owner';
import {expectSessionsUntouched} from '../../utils/session-monitor';

const INITIALIZE = {
	jsonrpc: '2.0',
	id: 1,
	method: 'initialize',
	params: {protocolVersion: '2025-11-25', capabilities: {}, clientInfo: {name: 'example-client', version: '1'}},
};
const METHODS = ['post', 'get', 'delete', 'head'] as const;

describe('Hosted MCP requests', () => {
	beforeAll(listenOnLoopback);

	async function signedInCaller() {
		const [owner, other] = [await createOwner(), await createOwner()];
		const [cookie, staleCookie] = [await sessionCookieOf(other), await sessionCookieOf(other)];
		await request(getApp().getHttpServer())
			.post('/auth/logout')
			.set('Origin', webOrigin())
			.set('Cookie', staleCookie)
			.expect(204);
		return {owner, token: (await createAccessToken(owner)).token, cookie, staleCookie};
	}

	function http(method: (typeof METHODS)[number], path = '/mcp') {
		return request(getApp().getHttpServer())[method](path).set('Accept', 'application/json, text/event-stream');
	}

	function raw(method: string, path: string, headers: Record<string, string>, body = '') {
		return new Promise<{status: number; headers: Record<string, string>}>((resolve, reject) => {
			const socket = createConnection({host: mcpUrl().hostname, port: Number(mcpUrl().port)});
			const chunks: Buffer[] = [];
			socket.setTimeout(5000, () => socket.destroy(new Error('Synthetic HTTP request timed out')));
			socket.on('error', reject);
			socket.on('data', (chunk: Buffer) => {
				chunks.push(chunk);
				const response = Buffer.concat(chunks).toString('latin1');
				if (!response.includes('\r\n\r\n')) return;
				const [statusLine, ...lines] = response.split('\r\n\r\n')[0].split('\r\n');
				resolve({
					status: Number(statusLine.split(' ')[1]),
					headers: Object.fromEntries(
						lines.map((line) => {
							const colon = line.indexOf(':');
							return [line.slice(0, colon).toLowerCase(), line.slice(colon + 1).trim()];
						}),
					),
				});
				socket.destroy();
			});
			socket.on('connect', () => {
				const head = [
					`${method} ${path} HTTP/1.1`,
					`Host: ${mcpUrl().host}`,
					'Connection: close',
					`Content-Length: ${Buffer.byteLength(body)}`,
					...Object.entries(headers).map(([key, value]) => `${key}: ${value}`),
					'',
					'',
				].join('\r\n');
				// Node.js: its HTTP client may re-encode non-ASCII headers.
				socket.write(Buffer.concat([Buffer.from(head, 'latin1'), Buffer.from(body)]));
			});
		});
	}

	it.each(METHODS)('%s accepts only the configured Origin or an absent Origin', async (method) => {
		const {token, cookie} = await signedInCaller();
		await expectSessionsUntouched(async () => {
			for (const origin of [
				undefined,
				ORIGIN,
				'null',
				'invalid',
				'https://untrusted.example.test',
				`${ORIGIN}/`,
				`${ORIGIN}.example.test`,
			]) {
				const req = http(method).auth(token, {type: 'bearer'}).set('Cookie', cookie);
				if (origin !== undefined) req.set('Origin', origin);
				const allowedStatus = method === 'post' ? 200 : 405;
				const response = await (method === 'post' ? req.send(INITIALIZE) : req).expect(
					origin === undefined || origin === ORIGIN ? allowedStatus : 403,
				);
				expect(response.headers['set-cookie']).toBeUndefined();
				expect(response.headers.allow).toBe(response.status === 405 ? 'POST' : undefined);
			}
		});
	});

	it('refuses unexpected Origins on absolute-form request targets', async () => {
		const {cookie} = await signedInCaller();
		await expectSessionsUntouched(async () => {
			const response = await raw('OPTIONS', 'http://example.test/mcp', {Origin: 'null', Cookie: cookie});
			expect(response.status).toBe(403);
			expect(response.headers['set-cookie']).toBeUndefined();
		});
	});

	it('refuses cookie-only absolute-form requests without reading sessions', async () => {
		const {cookie} = await signedInCaller();
		await expectSessionsUntouched(async () => {
			const response = await raw(
				'POST',
				'http://example.test/mcp',
				{
					'Content-Type': 'application/json',
					Accept: 'application/json, text/event-stream',
					Cookie: cookie,
				},
				JSON.stringify(INITIALIZE),
			);
			expect(response.status).toBe(401);
			expect(response.headers['www-authenticate']).toBe('Bearer');
			expect(response.headers['set-cookie']).toBeUndefined();
		});
	});

	it.each(['/mcp', '/mcp/', '/MCP', '/McP/?example=1'])(
		'%s refuses missing, malformed and unknown credentials without reading sessions',
		async (path) => {
			const {token, cookie, staleCookie} = await signedInCaller();
			await expectSessionsUntouched(async () => {
				for (const sessionCookie of [cookie, staleCookie]) {
					for (const authorization of [
						undefined,
						'Basic example',
						'Bearer wisp_pat_invalid',
						`Bearer wisp_pat_${'A'.repeat(43)}`,
						'Bearer',
						`Bearer ${token} extra`,
					]) {
						const req = http('post', path).set('Cookie', sessionCookie).send(INITIALIZE);
						if (authorization) req.set('Authorization', authorization);
						const response = await req.expect(401);
						expect(response.body).toEqual(ACCESS_TOKEN_REFUSED_BODY);
						expect(response.headers['www-authenticate']).toBe('Bearer');
						expect(response.headers['set-cookie']).toBeUndefined();
					}
				}
			});
		},
	);

	it.each(['options', 'patch', 'put'] as const)(
		'%s refuses an unexpected Origin before CORS or routing',
		async (method) => {
			const {cookie} = await signedInCaller();
			await expectSessionsUntouched(async () => {
				const response = await request(getApp().getHttpServer())
					[method]('/mcp')
					.set('Origin', 'null')
					.set('Cookie', cookie)
					.expect(403);
				expect(response.headers['set-cookie']).toBeUndefined();
				expect(response.headers['x-content-type-options']).toBe('nosniff');
			});
		},
	);

	it.each(['expired', 'revoked'] as const)(
		'refuses an %s token on every method without reading the supplied session',
		async (state) => {
			const {owner, cookie} = await signedInCaller();
			const created = await createAccessToken(owner);
			if (state === 'revoked') await owner.agent.delete(`/personal-access-tokens/${created.id}`).expect(204);
			else
				await getApp()
					.get(DataSource)
					.query(
						'UPDATE personal_access_tokens SET "expiresAt" = CURRENT_TIMESTAMP - INTERVAL \'1 second\' WHERE id = $1',
						[created.id],
					);
			await expectSessionsUntouched(async () => {
				for (const method of METHODS) {
					const req = http(method).auth(created.token, {type: 'bearer'}).set('Cookie', cookie);
					const response = await (method === 'post' ? req.send(INITIALIZE) : req).expect(401);
					expect(response.body).toEqual(method === 'head' ? {} : ACCESS_TOKEN_REFUSED_BODY);
					expect(response.headers['www-authenticate']).toBe('Bearer');
					expect(response.headers['set-cookie']).toBeUndefined();
				}
			});
		},
	);

	it('caps JSON request bodies at 100 KiB without reading sessions', async () => {
		const {token, cookie, staleCookie} = await signedInCaller();
		const message = (size: number) => ({
			...INITIALIZE,
			params: {...INITIALIZE.params, clientInfo: {...INITIALIZE.params.clientInfo, name: 'x'.repeat(size)}},
		});
		await expectSessionsUntouched(async () => {
			const response = await http('post')
				.auth(token, {type: 'bearer'})
				.set('Cookie', cookie)
				.send(message(100 * 1024))
				.expect(413);
			expect(response.headers['set-cookie']).toBeUndefined();
			const accepted = await http('post')
				.auth(token, {type: 'bearer'})
				.set('Cookie', staleCookie)
				.send(message(99 * 1024))
				.expect(200);
			expect(accepted.headers['set-cookie']).toBeUndefined();
			const fallback = await raw(
				'POST',
				'/mcp/',
				{
					'Content-Type': 'application/json\u00a0',
					Accept: 'application/json, text/event-stream',
					Authorization: `Bearer ${token}`,
					Cookie: cookie,
				},
				JSON.stringify({jsonrpc: '2.0', id: 2, method: 'tools/list'}) + ' '.repeat(110 * 1024),
			);
			expect(fallback.status).toBe(413);
			expect(fallback.headers['set-cookie']).toBeUndefined();
		});
	});

	it.each([
		{
			kind: 'parser',
			body: '{"example":"example-private-body",invalid}',
			expected: {statusCode: 400, message: 'Bad Request'},
		},
		{
			kind: 'protocol',
			body: {...INITIALIZE, id: {example: 'example-private-id'}},
			expected: {
				jsonrpc: '2.0',
				error: {code: -32700, message: 'Parse error: Invalid JSON-RPC message'},
				id: null,
			},
		},
	])('returns a safe $kind error without logging request content or reading sessions', async ({body, expected}) => {
		const {token, cookie} = await signedInCaller();
		const log = jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
		try {
			await expectSessionsUntouched(async () => {
				const response = await http('post')
					.auth(token, {type: 'bearer'})
					.set('Cookie', cookie)
					.set('Content-Type', 'application/json')
					.send(body)
					.expect(400);
				expect(response.body).toEqual(expected);
				expect(response.headers['set-cookie']).toBeUndefined();
				expect(log).not.toHaveBeenCalled();
			});
		} finally {
			log.mockRestore();
		}
	});

	it('throttles MCP requests through the global guard with the one 429 body, without reading sessions', async () => {
		const {token, cookie, staleCookie} = await signedInCaller();
		const descriptor = Object.getOwnPropertyDescriptor(McpController.prototype, 'post')!;
		Throttle({default: {limit: 3, ttl: seconds(30), getTracker: () => 'example-mcp-throttle'}})(
			McpController.prototype,
			'post',
			descriptor,
		);
		await withRequestLimitsE2e(() =>
			expectSessionsUntouched(async () => {
				for (let index = 0; index < 3; index++)
					await http('post').auth(token, {type: 'bearer'}).set('Cookie', cookie).send(INITIALIZE).expect(200);
				const response = await http('post')
					.auth(token, {type: 'bearer'})
					.set('Cookie', staleCookie)
					.send(INITIALIZE)
					.expect(429);
				expect(response.body).toMatchObject({code: TOO_MANY_REQUESTS_CODE, retryAfterSeconds: 30});
				expect(response.headers['retry-after']).toBe('30');
				expect(response.headers['set-cookie']).toBeUndefined();
			}),
		);
	});
});
