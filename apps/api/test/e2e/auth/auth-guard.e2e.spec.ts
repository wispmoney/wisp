import {AUTH_ERROR_MESSAGES, PERSONAL_ACCESS_TOKEN_ERROR_MESSAGES} from '@wisp/contracts';
import {randomUUID} from 'node:crypto';
import {Server} from 'node:net';
import request from 'supertest';
import TestAgent from 'supertest/lib/agent';
import {DataSource} from 'typeorm';

import {PersonalAccessTokenService} from '@core/personal-access-token/personal-access-token.service';
import {Account} from '@modules/account/account.entity';

import {
	UNVERIFIED_ACCOUNT_EMAIL,
	UNVERIFIED_ACCOUNT_PASSWORD,
	VERIFIED_ACCOUNT_EMAIL,
	VERIFIED_ACCOUNT_PASSWORD,
} from '../../../scripts/seed-data/seed.constants';
import {getApp, loginAgent, webOrigin} from '../../setup/e2e.setup';
import {ACCESS_TOKEN_REFUSED_BODY} from '../../utils/auth-utils';
import {ORIGIN} from '../../utils/origin';
import {createOwner} from '../../utils/owner';
import {registeredRoutes, routeFor} from '../../utils/registered-routes';

type Method = 'get' | 'post' | 'put' | 'patch' | 'delete' | 'head';
type GuardedRoute = [method: Method, path: string];

const SESSION_ID = 'a'.repeat(32);
const RESOURCE_ID = randomUUID();
const SERIES_KEY = 'b'.repeat(32);
const MERCHANT_GROUP_ID = `k_${'c'.repeat(32)}`;
const MCP_TOKEN_ROUTES: GuardedRoute[] = [
	['post', '/mcp'],
	['get', '/mcp'],
	['delete', '/mcp'],
	['head', '/mcp'],
];

const SESSION_ROUTES: GuardedRoute[] = [
	['post', '/auth/logout'],
	['get', '/accounts/me'],
];

const TOKEN_READABLE_PATHS = [
	'/bank-connections',
	'/bank-connections/coverage?asOf=2026-10-18',
	'/bank-transactions',
	'/bank-transactions/totals',
	'/bank-transactions/day-totals',
	'/bank-transactions/summary?month=2026-10&asOf=2026-10-18',
	'/bank-transactions/spending-pace?asOf=2026-10-18',
	'/bank-transactions/stands-out?asOf=2026-10-18',
	'/bank-transactions/one-off-purchases?interval=month&period=2026-10-01&asOf=2026-10-18',
	'/bank-transactions/cash-flow?interval=month&from=2026-01-01&to=2026-10-18&asOf=2026-10-18',
	'/bank-transactions/balance-trend?interval=month&from=2026-01-01&to=2026-10-18&asOf=2026-10-18',
	'/bank-transactions/breakdown?interval=year&by=category&from=2026-01-01&to=2026-10-18&asOf=2026-10-18',
	'/bank-transactions/period-spending?interval=month&period=2026-10-01&asOf=2026-10-18',
	'/bank-transactions/review-counts',
	'/bank-transactions/counts',
	'/recurring-series?asOf=2026-10-18',
	'/recurring-series/summary?asOf=2026-10-18',
	'/recurring-series/changes?month=2026-10&asOf=2026-10-18',
	'/recurring-series/expected?asOf=2026-10-18&from=2026-10-18&to=2026-11-17',
	'/merchants',
	'/merchants/ranking?interval=month&period=2026-10-01&asOf=2026-10-18',
	'/tags',
	'/tags/spending?interval=month&period=2026-10-01&asOf=2026-10-18',
	`/bank-transactions/${RESOURCE_ID}`,
	`/bank-transactions/${RESOURCE_ID}/recurring?asOf=2026-10-18`,
	`/merchants/${MERCHANT_GROUP_ID}`,
	`/merchants/${MERCHANT_GROUP_ID}/periods?interval=month&from=2026-01-01&to=2026-10-18&asOf=2026-10-18`,
];
const MISSING_RESOURCE_PATHS = new Set(TOKEN_READABLE_PATHS.slice(-4));

const VERIFIED_SESSION_ONLY_ROUTES: GuardedRoute[] = [
	['post', '/auth/change-email/request'],
	['get', '/auth/change-email'],
	['delete', '/auth/change-email'],
	['post', '/auth/change-email/verify'],
	['post', '/auth/change-password'],
	['post', '/auth/two-factor/setup'],
	['post', '/auth/two-factor/enable'],
	['post', '/auth/two-factor/disable'],
	['get', '/auth/sessions'],
	['delete', '/auth/sessions'],
	['delete', `/auth/sessions/${SESSION_ID}`],
	['get', '/accounts/me/ai-allowance'],
	['patch', '/accounts/me'],
	['delete', '/accounts/me'],
	['post', '/data-exports'],
	['get', '/data-exports/latest'],
	['get', `/data-exports/${RESOURCE_ID}/file`],
	['get', '/bank-transactions/export'],
	['get', '/operator/stats'],
	['get', '/operator/web-vitals'],
	['get', '/operator/ai-spend'],
	['get', '/operator/banks'],
	['get', '/operator/settings'],
	['patch', '/operator/settings'],
	['put', '/operator/not-counted'],
	['get', '/operator/changes'],
	['post', '/web-vitals'],
	['post', '/test-data/bank-connections'],
	['get', '/personal-access-tokens'],
	['post', '/personal-access-tokens'],
	['delete', `/personal-access-tokens/${RESOURCE_ID}`],
	['post', '/bank-transactions/bulk-category/preview'],
	['patch', '/bank-transactions/bulk-category'],
	['patch', '/bank-transactions/bulk-left-out-of-totals'],
	['patch', `/bank-transactions/${RESOURCE_ID}/left-out-of-totals`],
	['patch', '/bank-transactions/bulk-tag'],
	['post', `/bank-transactions/undo/${RESOURCE_ID}`],
	['patch', `/bank-transactions/${RESOURCE_ID}/note`],
	['put', `/bank-transactions/${RESOURCE_ID}/tags`],
	['post', '/tags'],
	['patch', `/tags/${RESOURCE_ID}`],
	['delete', `/tags/${RESOURCE_ID}`],
	['post', `/tags/${RESOURCE_ID}/merge`],
	['get', `/bank-transactions/${RESOURCE_ID}/category-impact?category=TRAVEL`],
	['patch', `/bank-transactions/${RESOURCE_ID}/category`],
	['patch', `/bank-transactions/${RESOURCE_ID}/own-transfer`],
	['patch', `/recurring-series/${SERIES_KEY}/hidden`],
	['patch', `/recurring-series/${SERIES_KEY}/cancelled`],
	['patch', `/recurring-series/${SERIES_KEY}/continuation`],
	['post', '/bank-connections/authorize'],
	['post', `/bank-connections/${RESOURCE_ID}/refresh`],
	['get', '/bank-connections/aspsps'],
	['get', '/bank-connections/aspsps/logos/XX/Example'],
	['get', `/bank-connections/aspsps/logos/XX/Example/colour-v2/${'a'.repeat(64)}`],
	['delete', `/bank-connections/${RESOURCE_ID}`],
	['get', `/bank-connections/${RESOURCE_ID}/transactions`],
	['put', `/bank-connections/${RESOURCE_ID}/accounts/${RESOURCE_ID}/balance`],
	['patch', `/bank-connections/${RESOURCE_ID}/accounts/${RESOURCE_ID}`],
	['delete', `/bank-connections/${RESOURCE_ID}/accounts/${RESOURCE_ID}`],
	['get', '/bank-connections/join-candidates'],
	['post', '/bank-connections/join'],
	['post', `/bank-connections/join/undo/${RESOURCE_ID}`],
	['post', '/bank-imports'],
	['post', '/bank-imports/preview'],
	['get', '/bank-imports'],
	['delete', `/bank-imports/${RESOURCE_ID}`],
	['get', `/bank-imports/${RESOURCE_ID}/doubtful-rows`],
	['get', `/bank-imports/${RESOURCE_ID}/decided-rows`],
	['post', `/bank-imports/${RESOURCE_ID}/doubtful-rows/${RESOURCE_ID}/resolve`],
	['get', `/bank-imports/${RESOURCE_ID}/never-sent-rows`],
	['post', `/bank-imports/${RESOURCE_ID}/never-sent-rows/add`],
	['post', '/bank-imports/layout-proposals'],
	['post', `/bank-imports/layout-proposals/${RESOURCE_ID}/confirm`],
	['post', `/bank-imports/layout-proposals/${RESOURCE_ID}/correct`],
	['post', `/bank-imports/layout-proposals/${RESOURCE_ID}/reject`],
	['get', '/bank-imports/layouts'],
	['get', `/bank-imports/layout-proposals/${RESOURCE_ID}/banks`],
	['delete', `/bank-imports/layouts/${RESOURCE_ID}`],
	['post', '/bank-imports/bank-requests'],
	['get', `/merchant-logos/${RESOURCE_ID}/${'a'.repeat(64)}`],
	['get', '/notifications'],
	['get', '/reporting-currency'],
	['put', '/reporting-currency'],
	['put', '/reporting-currency/closed-note'],
	['patch', '/notifications/preferences'],
	['put', '/notifications/subscriptions'],
	['delete', '/notifications/subscriptions'],
	['put', '/accounts/me/add-data-reminder'],
	['delete', '/accounts/me/add-data-reminder'],
	['post', '/accounts/me/computer-link'],
	['get', '/closed-tasks'],
	['put', '/closed-tasks'],
	['get', '/import-reminders'],
	['put', `/import-reminders/${RESOURCE_ID}`],
];

const VERIFIED_ROUTES: GuardedRoute[] = [
	...TOKEN_READABLE_PATHS.map((path): GuardedRoute => ['get', path]),
	...VERIFIED_SESSION_ONLY_ROUTES,
];
const TOKEN_DENIED_ROUTES: GuardedRoute[] = [
	...SESSION_ROUTES,
	...VERIFIED_SESSION_ONLY_ROUTES,
	['get', '/bank-connections/callback'],
	['get', '/health'],
	['get', '/support-banner'],
	['post', '/import-reminders/unsubscribe'],
	['get', '/error-tracking'],
	['head', '/bank-transactions'],
	['post', '/auth/login'],
	['post', '/auth/signup'],
	['post', '/auth/signup/resend'],
	['post', '/auth/signup/verify'],
	['post', '/auth/reset-password/request'],
	['post', '/auth/reset-password/verify'],
];

const SESSION_CHANGE_ROUTES = [...SESSION_ROUTES, ...VERIFIED_SESSION_ONLY_ROUTES].filter(
	([method]) => method !== 'get' && method !== 'head',
);

const PUBLIC_CHANGE_ROUTES: [path: string, body: object, status: number][] = [
	['/auth/login', {email: VERIFIED_ACCOUNT_EMAIL, password: VERIFIED_ACCOUNT_PASSWORD}, 200],
	['/auth/signup', {}, 400],
	['/auth/signup/resend', {}, 400],
	['/auth/signup/verify', {}, 400],
	['/auth/reset-password/request', {}, 400],
	['/auth/reset-password/verify', {}, 400],
	['/import-reminders/unsubscribe', {}, 400],
];

const EMAIL_NOT_VERIFIED = {
	statusCode: 403,
	code: 'email_not_verified',
	message: AUTH_ERROR_MESSAGES.email_not_verified,
};

// HTTP: a HEAD request carries no body, and its response omits it.
function send(test: request.Test, method: Method) {
	return method === 'head' ? test : test.send({});
}

function replyBody(method: Method, body: object) {
	return method === 'head' ? {} : body;
}

describe('AuthGuard - protected routes', () => {
	let httpServer: Server;
	let unverifiedAgent: TestAgent;
	let ownerAgent: TestAgent;
	let token: string;
	let unverifiedToken: string;

	beforeAll(async () => {
		httpServer = getApp().getHttpServer();
		unverifiedAgent = await loginAgent(httpServer, UNVERIFIED_ACCOUNT_EMAIL, UNVERIFIED_ACCOUNT_PASSWORD);
		ownerAgent = (await createOwner()).agent;
		const agent = await loginAgent(httpServer, VERIFIED_ACCOUNT_EMAIL, VERIFIED_ACCOUNT_PASSWORD);
		token = (
			await agent
				.post('/personal-access-tokens')
				.set('Origin', ORIGIN)
				.send({name: 'Example route guard client', password: VERIFIED_ACCOUNT_PASSWORD})
				.expect(201)
		).body.token;
		const unverified = await getApp()
			.get(DataSource)
			.getRepository(Account)
			.findOneByOrFail({email: UNVERIFIED_ACCOUNT_EMAIL});
		unverifiedToken = (
			await getApp().get(PersonalAccessTokenService).create(unverified.id, 'Example unverified client', 30)
		).token;
	});

	it('lists every protected route the app registers in the tables above', () => {
		const routes = registeredRoutes(getApp()).filter(({isPublic}) => !isPublic);
		const listed = new Set(
			[...SESSION_ROUTES, ...VERIFIED_ROUTES, ...MCP_TOKEN_ROUTES].map(([method, path]) => {
				const route = routeFor(routes, method, path);
				return route && `${route.method} ${route.path}`;
			}),
		);

		expect(routes.length).toBeGreaterThan(0);
		expect(routes.map(({method, path}) => `${method} ${path}`).filter((route) => !listed.has(route))).toEqual([]);
	});

	it.each(MCP_TOKEN_ROUTES)('%s %s permits a verified personal token', async (method, path) => {
		await send(
			request(httpServer)
				[method](path)
				.auth(token, {type: 'bearer'})
				.set('Accept', 'application/json, text/event-stream'),
			method,
		).expect(method === 'post' ? 400 : 405);
	});

	it.each(MCP_TOKEN_ROUTES)('%s %s requires a verified token owner', async (method, path) => {
		const response = await send(
			request(httpServer)[method](path).auth(unverifiedToken, {type: 'bearer'}),
			method,
		).expect(403);
		expect(response.body).toEqual(replyBody(method, EMAIL_NOT_VERIFIED));
		expect(response.headers['set-cookie']).toBeUndefined();
	});

	it.each(TOKEN_READABLE_PATHS)('%s accepts a read-only personal token', async (path) => {
		await request(httpServer)
			.get(path)
			.auth(token, {type: 'bearer'})
			.expect(MISSING_RESOURCE_PATHS.has(path) ? 404 : 200);
	});

	it.each(TOKEN_DENIED_ROUTES)('%s %s rejects a valid personal token with 403', async (method, path) => {
		const response = await send(request(httpServer)[method](path).auth(token, {type: 'bearer'}), method).expect(
			403,
		);
		expect(response.body).toEqual(
			replyBody(method, {
				statusCode: 403,
				code: 'access_token_not_allowed',
				message: PERSONAL_ACCESS_TOKEN_ERROR_MESSAGES.access_token_not_allowed,
			}),
		);
		expect(response.headers['set-cookie']).toBeUndefined();
	});

	it.each(TOKEN_DENIED_ROUTES)('%s %s rejects an invalid personal token with 401', async (method, path) => {
		const response = await send(
			request(httpServer)[method](path).auth('wisp_pat_invalid', {type: 'bearer'}),
			method,
		).expect(401);
		expect(response.body).toEqual(replyBody(method, ACCESS_TOKEN_REFUSED_BODY));
		expect(response.headers['set-cookie']).toBeUndefined();
	});

	it.each([...SESSION_ROUTES, ...VERIFIED_ROUTES, ...MCP_TOKEN_ROUTES])(
		'%s %s rejects an unauthenticated request with 401',
		async (method, path) => {
			const response = await send(request(httpServer)[method](path), method).expect(401);
			const refused = path === '/mcp' ? ACCESS_TOKEN_REFUSED_BODY : {statusCode: 401, message: 'Unauthorized'};
			expect(response.body).toEqual(replyBody(method, refused));
			expect(response.headers['www-authenticate']).toBe(path === '/mcp' ? 'Bearer' : undefined);
		},
	);

	it.each(SESSION_CHANGE_ROUTES)(
		'%s %s refuses a signed-in change from another origin, an opaque origin or none',
		async (method, path) => {
			// Browsers: send a SameSite=Strict session cookie to a sibling host on the same site too.
			for (const origin of ['https://other-device.example.ts.net', 'null', undefined]) {
				const change = ownerAgent[method](path);
				if (origin === undefined) change.unset('Origin');
				else change.set('Origin', origin);
				const response = await send(change, method).expect(403);
				expect(response.body.message).toBe('Forbidden');
			}
			await ownerAgent.get('/accounts/me').expect(200);
		},
	);

	it.each(PUBLIC_CHANGE_ROUTES)(
		'POST %s refuses a request from another origin, an opaque origin or none, and a body that is not JSON',
		async (path, body, status) => {
			for (const origin of ['https://attacker.example.test', 'null', undefined]) {
				const change = request(httpServer).post(path);
				if (origin !== undefined) change.set('Origin', origin);
				const response = await change.send(body).expect(403);
				expect(response.body.message).toBe('Forbidden');
				expect(response.headers['set-cookie']).toBeUndefined();
			}
			// HTML: a form can send url-encoded fields, or JSON-looking text/plain.
			for (const [type, payload] of [
				['application/x-www-form-urlencoded', new URLSearchParams(body as Record<string, string>).toString()],
				['text/plain', JSON.stringify(body)],
			]) {
				const response = await request(httpServer)
					.post(path)
					.set('Origin', webOrigin())
					.set('Content-Type', type)
					.send(payload)
					.expect(415);
				expect(response.headers['set-cookie']).toBeUndefined();
			}

			const response = await request(httpServer).post(path).set('Origin', webOrigin()).send(body).expect(status);
			expect(response.headers['set-cookie'] !== undefined).toBe(status === 200);
		},
	);

	it.each(VERIFIED_ROUTES)('%s %s rejects an unverified account with 403', async (method, path) => {
		const response = await send(unverifiedAgent[method](path), method).expect(403);
		expect(response.body).toEqual(replyBody(method, EMAIL_NOT_VERIFIED));
	});
});
