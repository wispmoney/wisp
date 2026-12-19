import {Server} from 'node:net';
import {hostname} from 'node:os';
import request from 'supertest';

import {PersonalAccessTokenService} from '@core/personal-access-token/personal-access-token.service';
import {WebVitalsService} from '@modules/web-vitals/web-vitals.service';

import {
	IMAGE_REVISION_E2E,
	WEB_ERROR_TRACKING_E2E_DSN,
	enableErrorTrackingE2e,
	getApp,
	getSessionCookie,
	receivedErrors,
	webOrigin,
} from '../../setup/e2e.setup';
import {createVerifiedAccount} from '../../utils/auth-utils';
import {MAILPIT_API_URL} from '../../utils/email-utils';

enableErrorTrackingE2e();

describe('Error tracking', () => {
	jest.setTimeout(30_000);
	let httpServer: Server;

	beforeAll(() => {
		httpServer = getApp().getHttpServer();
	});

	it('gives the web app its error tracking address without a login', async () => {
		await request(httpServer).get('/error-tracking').expect(200, {dsn: WEB_ERROR_TRACKING_E2E_DSN});
	});

	it("sends a request's unexpected error with its route template and release, and nothing from the request or account", async () => {
		const {id, credentials} = await createVerifiedAccount(httpServer, MAILPIT_API_URL);
		const login = await request(httpServer)
			.post('/auth/login')
			.set('Origin', webOrigin())
			.send(credentials)
			.expect(200);
		const sessionCookie = getSessionCookie(login)!.split(';')[0];
		const marker = 'Example failure while saving speed samples';
		jest.spyOn(getApp().get(WebVitalsService), 'record').mockRejectedValueOnce(new Error(marker));

		await request(httpServer)
			.post('/web-vitals?email=query-user%40example.test&note=query-secret-value')
			.set('Origin', webOrigin())
			.set('Cookie', `${sessionCookie}; example_cookie=cookie-secret-value`)
			.set('X-Example-Header', 'header-secret-value')
			.set('User-Agent', 'Example-Browser/1.0 agent-secret-value')
			.send({route: '/accounts/body-secret-value', samples: [{metric: 'LCP', value: 1200}]})
			.expect(500);

		const {raw, event} = await receivedErrors().eventWith(marker);
		// Sentry: an envelope's first line addresses the tracker; what follows is what it stores.
		const stored = raw.slice(raw.indexOf('\n'));
		expect(event).toMatchObject({
			transaction: 'POST /web-vitals',
			release: IMAGE_REVISION_E2E,
			server_name: 'api',
			exception: {values: [expect.objectContaining({type: 'Error', value: marker})]},
		});
		expect(event).not.toHaveProperty('request');
		expect(event).not.toHaveProperty('user');
		expect(event).not.toHaveProperty('breadcrumbs');
		expect(event).not.toHaveProperty('extra');
		expect(event).not.toHaveProperty('tags');
		const leaks = [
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

	it("sends an MCP request's unexpected error and answers it with the MCP error body", async () => {
		const marker = 'Example failure while reading a token';
		jest.spyOn(getApp().get(PersonalAccessTokenService), 'authenticate').mockRejectedValueOnce(new Error(marker));

		await request(httpServer)
			.post('/mcp')
			.set('Authorization', `Bearer wisp_pat_${'a'.repeat(43)}`)
			.set('Accept', 'application/json, text/event-stream')
			.send({jsonrpc: '2.0', id: 1, method: 'ping'})
			.expect(500, {statusCode: 500, message: 'Internal Server Error'});

		const {event} = await receivedErrors().eventWith(marker);
		expect(event).toMatchObject({
			transaction: 'POST /mcp',
			exception: {values: [expect.objectContaining({type: 'Error', value: marker})]},
		});
	});
});
