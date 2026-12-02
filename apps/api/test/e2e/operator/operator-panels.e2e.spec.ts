import {INestApplication} from '@nestjs/common';
import {getRepositoryToken} from '@nestjs/typeorm';
import type {OperatorAiSpend, OperatorBanks} from '@wisp/contracts';
import {Server} from 'node:net';
import TestAgent from 'supertest/lib/agent';
import {DataSource, Repository} from 'typeorm';

import {ConfigurationService} from '@core/config/config.service';
import {Clock} from '@core/time/clock';
import {Account} from '@modules/account/account.entity';

import {getApp} from '../../setup/e2e.setup';
import {createVerifiedAccount} from '../../utils/auth-utils';
import {MAILPIT_API_URL} from '../../utils/email-utils';
import {signedInOperator} from '../../utils/operator-utils';

/** 11:00 in Amsterdam, mid-March. */
const NOW = new Date('2026-03-15T10:00:00.000Z');

describe('Operator panels', () => {
	jest.setTimeout(60_000);

	let app: INestApplication;
	let httpServer: Server;
	let dataSource: DataSource;
	let operator: TestAgent;
	let now: jest.SpyInstance<Date, []>;

	beforeAll(async () => {
		app = getApp();
		httpServer = app.getHttpServer();
		dataSource = app.get(DataSource);
		operator = (await signedInOperator(app)).agent;
		now = jest.spyOn(app.get(Clock), 'now').mockReturnValue(NOW);
	});

	afterAll(() => {
		now.mockRestore();
	});

	async function account(notCounted = false): Promise<string> {
		const {id} = await createVerifiedAccount(httpServer, MAILPIT_API_URL);
		if (notCounted) await app.get<Repository<Account>>(getRepositoryToken(Account)).update({id}, {notCounted});
		return id;
	}

	it("gives the credit period's AI spend at list price against the credit, every account included", async () => {
		const counted = await account();
		const notCounted = await account(true);
		const usage = async (accountId: string | null, kind: string, costUsd: string | null, createdAt: string) =>
			dataSource.query(
				`INSERT INTO ai_usage_records
					("accountId", "kind", "model", "inputTokens", "cacheReadTokens", "cacheWriteTokens", "outputTokens", "searches", "costUsd", "createdAt")
				VALUES ($1, $2, 'claude-haiku-5-5', 1000, 0, 0, 100, 0, $3, $4)`,
				[accountId, kind, costUsd, createdAt],
			);
		await usage(counted, 'CATEGORIZE', '0.500000000', '2026-03-02T09:00:00Z');
		await usage(notCounted, 'CATEGORIZE', '0.250000000', '2026-03-14T09:00:00Z');
		await usage(null, 'COLUMN_MAPPER', '1.000000000', '2026-03-10T09:00:00Z');
		await usage(counted, 'MERCHANT_IDENTIFICATION', null, '2026-03-11T09:00:00Z');
		// 23:30 on 28 February in UTC is 1 March in Amsterdam; 22:30 is still February.
		await usage(counted, 'CATEGORIZE', '0.125000000', '2026-02-28T23:30:00Z');
		await usage(counted, 'CATEGORIZE', '5.000000000', '2026-02-28T22:30:00Z');

		const {body} = await operator.get('/operator/ai-spend').expect(200);
		expect(body as OperatorAiSpend).toEqual({
			periodStart: '2026-03-01',
			periodEnd: '2026-03-31',
			creditUsd: 100,
			spentUsd: 1.875,
			unpricedCalls: 1,
			kinds: [
				{kind: 'COLUMN_MAPPER', calls: 1, costUsd: 1},
				{kind: 'CATEGORIZE', calls: 3, costUsd: 0.875},
				{kind: 'MERCHANT_IDENTIFICATION', calls: 1, costUsd: 0},
			],
		});

		// A credit renewing on the 10th: its period runs from 10 March, Amsterdam time, to 9 April.
		const configuration = app.get(ConfigurationService);
		const get = configuration.get.bind(configuration);
		let renewalDay = 10;
		const renewal = jest
			.spyOn(configuration, 'get')
			.mockImplementation(((key: string) =>
				key === 'AI_CREDIT_RENEWAL_DAY' ? renewalDay : get(key as never)) as never);
		try {
			// 23:30 on 9 March in UTC is 10 March in Amsterdam; 22:30 is still 9 March.
			await usage(counted, 'CATEGORIZE', '0.062500000', '2026-03-09T23:30:00Z');
			await usage(counted, 'CATEGORIZE', '3.000000000', '2026-03-09T22:30:00Z');
			const renewed = await operator.get('/operator/ai-spend').expect(200);
			expect(renewed.body as OperatorAiSpend).toEqual({
				periodStart: '2026-03-10',
				periodEnd: '2026-04-09',
				creditUsd: 100,
				spentUsd: 1.3125,
				unpricedCalls: 1,
				kinds: [
					{kind: 'COLUMN_MAPPER', calls: 1, costUsd: 1},
					{kind: 'CATEGORIZE', calls: 2, costUsd: 0.3125},
					{kind: 'MERCHANT_IDENTIFICATION', calls: 1, costUsd: 0},
				],
			});

			// Renewing on the 16th, the 15th is still in the period that began in February.
			renewalDay = 16;
			const before = await operator.get('/operator/ai-spend').expect(200);
			expect(before.body as OperatorAiSpend).toMatchObject({
				periodStart: '2026-02-16',
				periodEnd: '2026-03-15',
				spentUsd: 9.9375,
			});
		} finally {
			renewal.mockRestore();
		}
	});

	it('gives bank requests, confirmed layouts per picked bank and missed layouts per verified bank, from counted accounts', async () => {
		const first = await account();
		const second = await account();
		const notCounted = await account(true);
		const request = (accountId: string, bankName: string, country: string, createdAt: string) =>
			dataSource.query(
				`INSERT INTO bank_requests ("accountId", "bankName", "country", "fileTypes", "createdAt")
				VALUES ($1, $2, $3, '["csv"]', $4)`,
				[accountId, bankName, country, createdAt],
			);
		await request(first, 'Example  Bank', 'NL', '2026-03-01T09:00:00Z');
		await request(second, 'example bank', 'DE', '2026-03-02T09:00:00Z');
		await request(first, 'Example Bank', 'NL', '2026-03-03T09:00:00Z');
		await request(second, 'Other Example Bank', 'BE', '2026-03-04T09:00:00Z');
		await request(notCounted, 'Other Example Bank', 'FR', '2026-03-05T09:00:00Z');

		const layout = (accountId: string, bankId: string | null, bankName: string) =>
			dataSource.query(
				`INSERT INTO bank_import_layouts ("accountId", "layout", "bankName", "bankId") VALUES ($1, '{}', $2, $3)`,
				[accountId, bankName, bankId],
			);
		await layout(first, 'boursobank', 'Bourso');
		await layout(second, 'boursobank', 'BoursoBank');
		await layout(second, null, 'Example Bank');
		await layout(notCounted, null, 'Example Bank');

		const miss = (accountId: string, bankId: string, createdAt: string) =>
			dataSource.query(
				`INSERT INTO bank_import_layout_misses ("accountId", "bankId", "outcome", "createdAt")
				VALUES ($1, $2, 'mapper', $3)`,
				[accountId, bankId, createdAt],
			);
		await miss(first, 'ing-nl', '2026-03-10T09:00:00Z');
		// 23:30 UTC on 12 March is 13 March in Amsterdam.
		await miss(second, 'ing-nl', '2026-03-12T23:30:00Z');
		await miss(first, 'rabobank', '2026-03-01T09:00:00Z');
		await miss(notCounted, 'rabobank', '2026-03-14T09:00:00Z');

		const {body} = await operator.get('/operator/banks').expect(200);
		expect(body as OperatorBanks).toEqual({
			requests: [
				{bank: 'Example Bank', countries: ['DE', 'NL'], requests: 3, accounts: 2},
				{bank: 'Other Example Bank', countries: ['BE'], requests: 1, accounts: 1},
			],
			layouts: [
				{bank: 'BoursoBank', layouts: 2, accounts: 2},
				{bank: 'Example Bank', layouts: 1, accounts: 1},
			],
			misses: [
				{bankId: 'ing-nl', bank: 'ING', misses: 2, accounts: 2, lastOn: '2026-03-13'},
				{bankId: 'rabobank', bank: 'Rabobank', misses: 1, accounts: 1, lastOn: '2026-03-01'},
			],
		});
	});

	it('refuses the panels to an account that is not the operator', async () => {
		const {agent} = await createVerifiedAccount(httpServer, MAILPIT_API_URL);
		for (const path of ['/operator/ai-spend', '/operator/banks']) {
			expect((await agent.get(path).expect(403)).body.code).toBe('not_operator');
		}
	});
});
