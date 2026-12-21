import {Server} from 'node:net';
import request from 'supertest';
import TestAgent from 'supertest/lib/agent';
import {DataSource} from 'typeorm';

import {dateInAppTimeZone} from '@core/time/app-time-zone';
import {Clock} from '@core/time/clock';
import {Account} from '@modules/account/account.entity';
import {WebVitalsService} from '@modules/web-vitals/web-vitals.service';

import {getApp, webOrigin} from '../../setup/e2e.setup';
import {createVerifiedAccount, expectInvalidField} from '../../utils/auth-utils';
import {MAILPIT_API_URL} from '../../utils/email-utils';
import {authenticatorCode, enableTwoFactor} from '../../utils/two-factor-utils';

const DAY_MS = 24 * 60 * 60 * 1000;

describe('Web vitals', () => {
	let httpServer: Server;
	let dataSource: DataSource;
	let agent: TestAgent;

	beforeAll(async () => {
		httpServer = getApp().getHttpServer();
		dataSource = getApp().get(DataSource);
		({agent} = await createVerifiedAccount(httpServer, MAILPIT_API_URL));
	});

	beforeEach(async () => {
		await dataSource.query(`DELETE FROM "web_vital_samples"`);
	});

	async function signedInOperator(): Promise<TestAgent> {
		const {id, credentials, agent: own} = await createVerifiedAccount(httpServer, MAILPIT_API_URL);
		await dataSource.getRepository(Account).update({id}, {isOperator: true, notCounted: true});
		const {secret} = await enableTwoFactor(own, credentials.password);
		const signedIn = request.agent(httpServer).set('Origin', webOrigin());
		await signedIn
			.post('/auth/login')
			.send({...credentials, twoFactorCode: authenticatorCode(secret, 1)})
			.expect(200);
		return signedIn;
	}

	const storedSamples = () =>
		dataSource.query<Record<string, unknown>[]>(
			`SELECT to_jsonb(s) - 'id' AS "row" FROM "web_vital_samples" s ORDER BY s."metric"`,
		);

	it("stores a signed-in page load's samples with the route template, the metric, the value and the day", async () => {
		await agent
			.post('/web-vitals')
			.send({
				route: '/accounts/$accountId',
				samples: [
					{metric: 'LCP', value: 1834.5},
					{metric: 'CLS', value: 0.042},
				],
			})
			.expect(204);

		const today = dateInAppTimeZone(new Date());
		expect(await storedSamples()).toEqual([
			{row: {route: '/accounts/$accountId', metric: 'CLS', value: 0.042, day: today}},
			{row: {route: '/accounts/$accountId', metric: 'LCP', value: 1834.5, day: today}},
		]);
	});

	it.each([
		['/accounts/0b6f3c1e-8d2a-4f5b-9c7e-1a2b3c4d5e6f', '/accounts/$id'],
		['/insights/months/2026-11?view=list#top', '/insights/months/$id'],
		['/insights/categories/GROCERIES', '/insights/categories/$id'],
		['/merchants/k_0123456789abcdef0123456789abcdef/', '/merchants/$id'],
		['/settings/security', '/settings/security'],
		['/', '/'],
	])('stores a page at %s as %s', async (route, template) => {
		await agent
			.post('/web-vitals')
			.send({route, samples: [{metric: 'TTFB', value: 120}]})
			.expect(204);

		expect(await storedSamples()).toEqual([{row: expect.objectContaining({route: template})}]);
	});

	it.each([
		['no samples', {route: '/', samples: []}, 'samples'],
		['an unknown metric', {route: '/', samples: [{metric: 'FID', value: 1}]}, 'samples.0.metric'],
		['a value over the cap', {route: '/', samples: [{metric: 'LCP', value: 600_001}]}, 'samples.0.value'],
		['a route over the cap', {route: `/${'a'.repeat(200)}`, samples: [{metric: 'LCP', value: 1}]}, 'route'],
	])('refuses a report with %s and stores nothing', async (_, body, field) => {
		const refused = await agent.post('/web-vitals').send(body).expect(400);

		expectInvalidField(refused, field);
		expect(await storedSamples()).toEqual([]);
	});

	it('gives the operator each route and metric at the 75th percentile over the last 28 days, and deletes older samples', async () => {
		const operator = await signedInOperator();
		const now = jest.spyOn(getApp().get(Clock), 'now');
		const asOf = new Date(`${dateInAppTimeZone(new Date())}T11:00:00.000Z`);
		const daysAgo = (days: number) => new Date(asOf.getTime() - days * DAY_MS);
		const report = async (days: number, route: string, metric: string, value: number) => {
			now.mockReturnValue(daysAgo(days));
			await agent
				.post('/web-vitals')
				.send({route, samples: [{metric, value}]})
				.expect(204);
		};
		try {
			await report(28, '/transactions', 'LCP', 9000);
			await report(27, '/transactions', 'LCP', 100);
			await report(10, '/transactions', 'LCP', 400);
			await report(0, '/transactions', 'LCP', 300);
			await report(0, '/transactions', 'LCP', 200);
			await report(0, '/transactions', 'CLS', 0.1);
			await report(3, '/', 'INP', 64);

			now.mockReturnValue(asOf);
			const {body} = await operator.get('/operator/web-vitals').expect(200);

			expect(body).toEqual({
				from: dateInAppTimeZone(daysAgo(27)),
				to: dateInAppTimeZone(asOf),
				vitals: [
					{route: '/', metric: 'INP', p75: 64, samples: 1},
					{route: '/transactions', metric: 'LCP', p75: 325, samples: 4},
					{route: '/transactions', metric: 'CLS', p75: 0.1, samples: 1},
				],
			});

			await getApp().get(WebVitalsService).deleteOld();
			const days = await dataSource.query<{day: string}[]>(`SELECT "day"::text FROM "web_vital_samples"`);
			expect(days.map(({day}) => day).sort()[0]).toBe(dateInAppTimeZone(daysAgo(27)));
			expect(days).toHaveLength(6);
		} finally {
			now.mockRestore();
		}
	});

	it('refuses a report without a session and stores nothing', async () => {
		await request(httpServer)
			.post('/web-vitals')
			.set('Origin', webOrigin())
			.send({route: '/transactions', samples: [{metric: 'LCP', value: 900}]})
			.expect(401);

		expect(await storedSamples()).toEqual([]);
	});
});
