import {Logger} from '@nestjs/common';
import {getRepositoryToken} from '@nestjs/typeorm';
import {Server} from 'node:net';
import {hostname} from 'node:os';
import request from 'supertest';
import {QueryFailedError, Repository, SelectQueryBuilder} from 'typeorm';

import {WebVitalSample} from '@modules/web-vitals/web-vital-sample.entity';

import {
	IMAGE_REVISION_E2E,
	WEB_ERROR_TRACKING_E2E_DSN,
	enableErrorTrackingE2e,
	getApp,
	getSessionCookie,
	receivedErrors,
	webOrigin,
} from '../../setup/e2e.setup';
import {createOwner} from '../../utils/owner';

enableErrorTrackingE2e();

function thrownBy(action: () => unknown): Error {
	try {
		action();
	} catch (error) {
		return error as Error;
	}
	throw new Error('The action threw nothing.');
}

async function refuseExampleSamples(): Promise<never> {
	const unreadable = thrownBy(() => JSON.parse('{\n"note": Paid at Example Shop}'));
	const refused = Object.assign(
		new Error(
			'invalid input syntax for type numeric: Example Shop 12.50\nat Example Street (/Example Town 12:30:45)',
		),
		{
			code: '22P02',
		},
	);
	throw Object.assign(new QueryFailedError('INSERT', [], refused), {cause: unreadable});
}

async function refuseExampleToken(): Promise<never> {
	throw new Error('Not a two-decimal amount: Example Shop 12.50');
}

describe('Error tracking', () => {
	let httpServer: Server;

	beforeAll(() => {
		httpServer = getApp().getHttpServer();
	});

	afterEach(() => {
		jest.restoreAllMocks();
	});

	it('gives the web app its error tracking address without a login', async () => {
		await request(httpServer).get('/error-tracking').expect(200, {dsn: WEB_ERROR_TRACKING_E2E_DSN});
	});

	it("sends a request's unexpected error with its type, code, place, route template and release, and nothing from its message, the request or account", async () => {
		const {id, credentials} = await createOwner();
		const login = await request(httpServer)
			.post('/auth/login')
			.set('Origin', webOrigin())
			.send(credentials)
			.expect(200);
		const sessionCookie = getSessionCookie(login)!.split(';')[0];
		jest.spyOn(
			getApp().get<Repository<WebVitalSample>>(getRepositoryToken(WebVitalSample)),
			'insert',
		).mockImplementationOnce(refuseExampleSamples);

		await request(httpServer)
			.post('/web-vitals?email=query-user%40example.test&note=query-secret-value')
			.set('Origin', webOrigin())
			.set('Cookie', `${sessionCookie}; example_cookie=cookie-secret-value`)
			.set('X-Example-Header', 'header-secret-value')
			.set('User-Agent', 'Example-Browser/1.0 agent-secret-value')
			.send({route: '/accounts/body-secret-value', samples: [{metric: 'LCP', value: 1200}]})
			.expect(500);

		const {raw, event} = await receivedErrors().eventFrom('POST /web-vitals');
		// Sentry: an envelope's first line addresses the tracker; what follows is what it stores.
		const stored = raw.slice(raw.indexOf('\n'));
		expect(event).toMatchObject({
			transaction: 'POST /web-vitals',
			release: IMAGE_REVISION_E2E,
			server_name: 'api',
			exception: {
				values: [
					expect.objectContaining({type: 'SyntaxError'}),
					expect.objectContaining({
						type: 'QueryFailedError',
						value: '22P02 at Repository.refuseExampleSamples (error-tracking.e2e.spec.ts)',
					}),
				],
			},
		});
		expect(event).not.toHaveProperty('request');
		expect(event).not.toHaveProperty('user');
		expect(event).not.toHaveProperty('breadcrumbs');
		expect(event).not.toHaveProperty('extra');
		expect(event).not.toHaveProperty('tags');
		const leaks = [
			'Example Shop',
			'12.50',
			'Paid at',
			'Example Street',
			'Example Town',
			'is not valid JSON',
			'query-user',
			'query-secret-value',
			'header-secret-value',
			'agent-secret-value',
			'body-secret-value',
			'cookie-secret-value',
			sessionCookie.split('=')[1],
			decodeURIComponent(sessionCookie.split('=')[1]).slice(2).split('.')[0],
			credentials.email,
			id,
			hostname(),
			'127.0.0.1',
		];
		expect(leaks.filter((value) => stored.includes(value))).toEqual([]);
	});

	it("sends an MCP request's unexpected error, logs it in full and answers it with the MCP error body", async () => {
		const logged = jest.spyOn(Logger.prototype, 'error');
		jest.spyOn(SelectQueryBuilder.prototype, 'getOne').mockImplementationOnce(refuseExampleToken);

		await request(httpServer)
			.post('/mcp')
			.set('Authorization', `Bearer wisp_pat_${'a'.repeat(43)}`)
			.set('Accept', 'application/json, text/event-stream')
			.send({jsonrpc: '2.0', id: 1, method: 'ping'})
			.expect(500, {statusCode: 500, message: 'Internal Server Error'});

		expect(logged).toHaveBeenCalledWith(
			expect.objectContaining({message: 'Not a two-decimal amount: Example Shop 12.50'}),
		);
		const {event} = await receivedErrors().eventFrom('POST /mcp');
		expect(event).toMatchObject({
			transaction: 'POST /mcp',
			exception: {
				values: [
					expect.objectContaining({
						type: 'Error',
						value: 'at SelectQueryBuilder.refuseExampleToken (error-tracking.e2e.spec.ts)',
					}),
				],
			},
		});
	});
});
