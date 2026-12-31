import {INestApplication} from '@nestjs/common';
import {getRepositoryToken} from '@nestjs/typeorm';
import {randomUUID} from 'node:crypto';
import {Server} from 'node:net';
import sharp from 'sharp';
import request from 'supertest';
import TestAgent from 'supertest/lib/agent';
import {DataSource, Repository} from 'typeorm';

import {AiUsageRecord} from '@core/anthropic/ai-usage-record.entity';
import {BankTransaction} from '@modules/banking/bank-transaction.entity';
import {ClaudeBankTransactionCategorizationProvider} from '@modules/banking/categorization/providers/claude-bank-transaction-categorization.provider';
import {LogoDevClient} from '@modules/banking/merchant-logos/logo-dev.client';
import {MerchantLogo} from '@modules/banking/merchant-logos/merchant-logo.entity';
import {MerchantSiteFetcher} from '@modules/banking/merchant-logos/merchant-site-fetcher';
import {Merchant} from '@modules/banking/merchant-logos/merchant.entity';
import {RecurringContinuationUnlink} from '@modules/banking/recurring/recurring-continuation-unlink.entity';
import {EnableBankingClient} from '@modules/banking/sync/enable-banking.client';
import {BankImportDoubtfulRow} from '@modules/file-import/importing/bank-import-doubtful-row.entity';
import {BankImportLayoutMiss} from '@modules/file-import/saved-layouts/bank-import-layout-miss.entity';
import {LayoutMapper} from '@modules/file-import/saved-layouts/mapper/layout-mapper';
import {LayoutAnswer} from '@modules/file-import/saved-layouts/mapper/layout-mapper.contract';
import {WebPushSender} from '@modules/notifications/web-push.sender';

import {camt053} from '../../fixtures/statement-file.fixture';
import {
	enableFileImportMapperE2e,
	enableMerchantLogosE2e,
	enableWebPushE2e,
	getApp,
	loginAgent,
	registeredQueues,
} from '../../setup/e2e.setup';
import {closeDemo, openDemo, removeDemos, startDemo} from '../../utils/demo-utils';
import {createOwner} from '../../utils/owner';
import {registeredRoutes} from '../../utils/registered-routes';
import {waitFor} from '../../utils/wait-utils';
import {CROSS_ACCOUNT_CALLS, CrossAccountCall, PUSH_KEYS, SeededOwner, layoutFile} from './cross-account-routes';

const ROUTES_FILE = 'test/e2e/security/cross-account-routes.ts';

enableFileImportMapperE2e();
enableMerchantLogosE2e();
enableWebPushE2e();
const mapLayout = jest.spyOn(LayoutMapper.prototype, 'mapLayout');

const OWNED_ROWS: Record<string, string> = {
	accounts: 't.id = $1',
	personal_access_tokens: 't."accountId" = $1',
	bank_connections: 't."accountId" = $1',
	bank_accounts: 't."bankConnectionId" IN (SELECT id FROM bank_connections WHERE "accountId" = $1)',
	bank_sync_runs: 't."bankConnectionId" IN (SELECT id FROM bank_connections WHERE "accountId" = $1)',
	bank_account_balances: `t."bankAccountId" IN (SELECT a.id FROM bank_accounts a
		JOIN bank_connections c ON c.id = a."bankConnectionId" WHERE c."accountId" = $1)`,
	bank_transactions: `t."bankAccountId" IN (SELECT a.id FROM bank_accounts a
		JOIN bank_connections c ON c.id = a."bankConnectionId" WHERE c."accountId" = $1)`,
	merchants: 't."accountId" = $1',
	closed_tasks: 't."accountId" = $1',
	recurring_snapshots: 't."accountId" = $1',
	recurring_series_hides: 't."accountId" = $1',
	recurring_series_cancellations: 't."accountId" = $1',
	recurring_continuation_unlinks: 't."accountId" = $1',
	bank_imports: 't."accountId" = $1',
	bank_import_doubtful_rows: 't."importId" IN (SELECT id FROM bank_imports WHERE "accountId" = $1)',
	bank_import_layouts: 't."accountId" = $1',
	bank_account_kept_apart: 't."accountId" = $1',
	bank_import_layout_proposals: 't."accountId" = $1',
	bank_import_layout_misses: 't."accountId" = $1',
	bank_requests: 't."accountId" = $1',
	push_preferences: 't."accountId" = $1',
	push_subscriptions: 't."accountId" = $1',
	bank_history_changes: 't."accountId" = $1',
	ai_usage_records: 't."accountId" = $1',
	tags: 't."accountId" = $1',
	bank_transaction_tags: 't."tagId" IN (SELECT id FROM tags WHERE "accountId" = $1)',
	correction_undos: 't."accountId" = $1',
	correction_undo_rows: 't."undoId" IN (SELECT id FROM correction_undos WHERE "accountId" = $1)',
	bank_account_join_undos: 't."accountId" = $1',
	bank_account_join_undo_rows: 't."undoId" IN (SELECT id FROM bank_account_join_undos WHERE "accountId" = $1)',
	data_exports: 't."accountId" = $1',
};
const SHARED_TABLES = [
	'account_tallies',
	'bank_logos',
	'bank_transaction_fx_rates',
	'brave_search_months',
	'merchant_logos',
	'operator_changes',
	'operator_settings',
	'pending_provider_deletes',
	'sign_up_days',
	'typeorm_metadata',
	'web_vital_samples',
];

const LAYOUT_ANSWER: LayoutAnswer = {
	bankName: null,
	dateFormat: 'DD/MM/YYYY',
	bookingDate: 0,
	valueDate: null,
	transactionDate: null,
	pending: null,
	amount: {kind: 'signed', column: 3},
	decimalMark: '.',
	thousandsSeparator: ',',
	currency: null,
	balance: {column: 4, when: 'after'},
	counterpartyName: null,
	counterpartyAccount: null,
	description: [1],
	account: null,
};
const MONTHS = ['2026-05', '2026-06', '2026-07', '2026-08', '2026-09', '2026-10'];

type Owner = SeededOwner & {agent: TestAgent; token: string};

describe('Cross-account access', () => {
	let app: INestApplication;
	let httpServer: Server;
	let dataSource: DataSource;
	let owner: Owner;
	let other: Owner;
	let ownerRowsBefore: Record<string, string[]>;
	let leakMarkers: string[];

	beforeAll(async () => {
		app = getApp();
		httpServer = app.getHttpServer();
		dataSource = app.get(DataSource);
		mapLayout.mockResolvedValue(LAYOUT_ANSWER);
		jest.spyOn(app.get(WebPushSender), 'send').mockResolvedValue(undefined);
		jest.spyOn(app.get(ClaudeBankTransactionCategorizationProvider), 'identifyMerchants').mockImplementation(
			async (inputs) =>
				inputs.map(({correlationId}) => ({
					correlationId,
					kind: 'UNCLEAR',
					brand: null,
					company: null,
					domain: null,
					domainConfident: false,
				})),
		);
		jest.spyOn(app.get(LogoDevClient), 'findLogo').mockResolvedValue({status: 'none'});
		jest.spyOn(MerchantSiteFetcher.prototype, 'fetch').mockRejectedValue(new Error('Synthetic offline site'));
		const enableBanking = app.get(EnableBankingClient);
		jest.spyOn(enableBanking, 'getAspsps').mockResolvedValue([
			{name: 'Example Bank', country: 'NL', maximumConsentValiditySeconds: 60 * 60 * 24 * 90},
		]);
		jest.spyOn(enableBanking, 'startAuthorization').mockResolvedValue({
			url: 'https://auth.example.test/authorize',
			authorizationId: randomUUID(),
		});
		jest.spyOn(enableBanking, 'deleteSession').mockResolvedValue(undefined);

		owner = await seedOwner('Alpha');
		other = await seedOwner('Beta');
		await settle();
		ownerRowsBefore = await ownedRows(owner.accountId);
		const otherValues = new Set(
			Object.values(await ownedRows(other.accountId))
				.flat()
				.flatMap(stringsOf),
		);
		leakMarkers = [
			...new Set(
				Object.values(ownerRowsBefore)
					.flat()
					.flatMap(stringsOf)
					.filter((value) => value.length >= 8 && !otherValues.has(value) && Number.isNaN(Date.parse(value))),
			),
		];
	}, 60_000);

	afterAll(() => jest.restoreAllMocks());

	async function seedOwner(label: string): Promise<Owner> {
		const {
			id: accountId,
			agent,
			credentials,
			bankData: [bank],
		} = await createOwner({
			bankData: [
				{
					bankName: `${label} Example Bank`,
					accounts: [
						{
							name: `${label} Example Account`,
							balance: '100.00',
							transactions: [
								{bookingDate: '2026-10-01', amount: '-12.00', description: `${label} Example Shop`},
							],
						},
					],
				},
			],
		});
		const {
			connectionId,
			bankAccounts: [{id: bankAccountId}],
		} = bank;

		const token = (
			await agent
				.post('/personal-access-tokens')
				.send({name: `${label} example client`, password: credentials.password})
				.expect(201)
		).body;
		await agent.patch('/notifications/preferences').send({bankConnections: false}).expect(200);
		const pushEndpoint = `https://fcm.googleapis.com/fcm/send/example-${label.toLowerCase()}-${randomUUID()}`;
		await agent
			.put('/notifications/subscriptions')
			.send({
				endpoint: pushEndpoint,
				keys: PUSH_KEYS,
			})
			.expect(204);
		await agent
			.post('/bank-imports/bank-requests')
			.send({bankName: `${label} Example Bank`, country: 'NL', fileTypes: ['csv']})
			.expect(204);

		const imported = (
			await agent
				.post('/bank-imports')
				.attach(
					'files',
					Buffer.from(
						camt053([
							{
								entries: MONTHS.map((month, index) => ({
									amount: '29.99',
									indicator: 'DBIT',
									bookingDate: `${month}-03`,
									reference: `${label.toUpperCase()}${index}`,
									info: `${label} Example Gym`,
								})),
							},
						]),
					),
					'statement.xml',
				)
				.expect(201)
		).body;
		const fileBankAccountId: string = imported.accounts[0].id;
		await agent.put(`/import-reminders/${fileBankAccountId}`).send({day: 5}).expect(200);
		await agent
			.put('/closed-tasks')
			.send({kind: 'statement', bankAccountId: fileBankAccountId, coveredThrough: null})
			.expect(200);
		await app
			.get(DataSource)
			.query(
				`INSERT INTO "bank_account_kept_apart" ("accountId", "importedBankAccountId", "syncedBankAccountId") VALUES ($1, $2, $3)`,
				[accountId, fileBankAccountId, bankAccountId],
			);
		const {body: connections} = await agent.get('/bank-connections').expect(200);
		const fileConnectionId: string = connections.find(({id}: {id: string}) => id !== connectionId).id;
		const transaction = await dataSource.getRepository(BankTransaction).findOneOrFail({
			where: {bankAccountId: fileBankAccountId},
			order: {bookingDate: 'ASC'},
		});
		const row = (amount: string) => ({
			bookingDate: '2026-10-07',
			valueDate: '2026-10-07',
			transactionDate: null,
			amount,
			creditDebitIndicator: 'DBIT' as const,
			currency: 'EUR',
			balanceAfter: null,
			bankReference: null,
			counterpartyName: null,
			counterpartyIban: null,
			remittanceInformation: `${label} Example Shop`,
			description: null,
			bankTransactionCode: null,
			bankTransactionSubCode: null,
			referenceNumber: null,
		});
		const keptRows = app.get<Repository<BankImportDoubtfulRow>>(getRepositoryToken(BankImportDoubtfulRow));
		const [doubtfulRow, neverSentRow] = await keptRows.save([
			keptRows.create({
				importId: imported.id,
				bankAccountId: fileBankAccountId,
				kind: 'doubtful',
				row: row('3.00'),
				candidateTransactionIds: [transaction.id],
			}),
			keptRows.create({
				importId: imported.id,
				bankAccountId: fileBankAccountId,
				kind: 'not_in_bank',
				row: row('4.00'),
				candidateTransactionIds: [],
			}),
		]);

		const propose = (description: string) =>
			agent
				.post('/bank-imports/layout-proposals')
				.attach('files', layoutFile(description), 'statement.csv')
				.expect(201)
				.then(({body}) => body.id as string);
		const confirmed = await propose(`${label} Example Cafe`);
		await agent
			.post(`/bank-imports/layout-proposals/${confirmed}/confirm`)
			.send({bankName: `${label} Example Bank`, currency: 'EUR'})
			.expect(201);
		const layoutId: string = (await agent.get('/bank-imports/layouts').expect(200)).body[0].id;
		const proposalId = await propose(`${label} Example Grocer`);
		await app
			.get<Repository<BankImportLayoutMiss>>(getRepositoryToken(BankImportLayoutMiss))
			.save({accountId, bankId: 'abn-amro', outcome: 'mapper'});
		await app.get<Repository<AiUsageRecord>>(getRepositoryToken(AiUsageRecord)).save({
			accountId,
			kind: 'COLUMN_MAPPER',
			model: 'claude-sonnet-5-5',
			inputTokens: 900,
			cacheReadTokens: 0,
			cacheWriteTokens: 0,
			outputTokens: 120,
			searches: 0,
			costUsd: '0.003000000',
		});

		const recurring = (await agent.get('/recurring-series?asOf=2026-10-18').expect(200)).body;
		const seriesKey: string = recurring.expenses.series.find(({name}: {name: string}) => name.includes(label)).key;
		await agent.patch(`/recurring-series/${seriesKey}/hidden`).send({hidden: true}).expect(204);
		await agent.patch(`/recurring-series/${seriesKey}/cancelled`).send({cancelledOn: '2026-10-18'}).expect(204);
		await app.get<Repository<RecurringContinuationUnlink>>(getRepositoryToken(RecurringContinuationUnlink)).save({
			accountId,
			olderTransactionIds: [transaction.id],
			newerTransactionIds: [transaction.id],
		});

		const tagId: string = (
			await agent
				.post('/tags')
				.send({name: `${label} Example trip`})
				.expect(201)
		).body.id;
		await agent
			.put(`/bank-transactions/${transaction.id}/tags`)
			.send({tagIds: [tagId]})
			.expect(200);
		await agent
			.patch(`/bank-transactions/${transaction.id}/note`)
			.send({note: `${label} example note about the gym`})
			.expect(200);

		const undoId: string = (
			await agent
				.patch('/bank-transactions/bulk-left-out-of-totals')
				.send({transactionIds: [transaction.id], leftOutOfTotals: true})
				.expect(200)
		).body.undoId;
		const [{id: joinUndoId}] = await app.get(DataSource).query<Array<{id: string}>>(
			`INSERT INTO "bank_account_join_undos" ("accountId", "importedBankAccountId", "syncedBankAccountId", "fingerprint",
				"before")
			VALUES ($1, gen_random_uuid(), $2, md5(''), '{}'::jsonb) RETURNING "id"`,
			[accountId, bankAccountId],
		);
		await app.get(DataSource).query(
			`INSERT INTO "bank_account_join_undo_rows" ("undoId", "transactionId", "before", "tagIds")
				SELECT $1, t."id", to_jsonb(t), '{}' FROM "bank_transactions" t WHERE t."id" = $2`,
			[joinUndoId, transaction.id],
		);

		await settle();
		const merchantGroupId: string = (await agent.get('/merchants').expect(200)).body.merchants.find(
			({name}: {name: string}) => name.includes(`${label} Example Gym`),
		).id;
		const logo = await app.get<Repository<MerchantLogo>>(getRepositoryToken(MerchantLogo)).save({
			domain: `${label.toLowerCase()}.example.test`,
			status: 'READY',
			version: 'a'.repeat(64),
			image: await sharp({create: {width: 32, height: 32, channels: 4, background: '#2233cc'}})
				.png()
				.toBuffer(),
			fetchedAt: new Date(),
		});
		await app
			.get<Repository<Merchant>>(getRepositoryToken(Merchant))
			.update({accountId}, {status: 'IDENTIFIED', domain: logo.domain, domainConfident: true, logoId: logo.id});

		const exportId: string = (await agent.post('/data-exports').send({password: credentials.password}).expect(202))
			.body.id;
		await settle();

		const sessionId: string = (await agent.get('/auth/sessions').expect(200)).body[0].id;
		return {
			accountId,
			email: credentials.email,
			password: credentials.password,
			agent,
			token: token.token,
			tokenId: token.id,
			sessionId,
			pushEndpoint,
			connectionId,
			bankAccountId,
			fileConnectionId,
			fileBankAccountId,
			transactionId: transaction.id,
			importId: imported.id,
			doubtfulRowId: doubtfulRow.id,
			neverSentRowId: neverSentRow.id,
			layoutId,
			proposalId,
			merchantGroupId,
			seriesKey,
			tagId,
			undoId,
			joinUndoId,
			exportId,
			logoPath: `/merchant-logos/${logo.id}/${logo.version}`,
		};
	}

	async function settle() {
		for (const queue of registeredQueues())
			await waitFor(
				() => queue.getJobCounts('active', 'waiting', 'prioritized'),
				(counts) => Object.values(counts).every((count) => count === 0),
				20_000,
			);
	}

	async function ownedRows(accountId: string): Promise<Record<string, string[]>> {
		const rows: Record<string, string[]> = {};
		for (const [table, owned] of Object.entries(OWNED_ROWS)) {
			const found: {row: string}[] = await dataSource.query(
				`SELECT to_jsonb(t)::text AS row FROM "${table}" t WHERE ${owned} ORDER BY 1`,
				[accountId],
			);
			rows[table] = found.map(({row}) => row);
		}
		return rows;
	}

	function stringsOf(row: string): string[] {
		const strings: string[] = [];
		const walk = (value: unknown) => {
			if (typeof value === 'string') strings.push(value);
			else if (Array.isArray(value)) value.forEach(walk);
			else if (value && typeof value === 'object') Object.values(value).forEach(walk);
		};
		walk(JSON.parse(row));
		return strings;
	}

	async function sendAsOther(call: CrossAccountCall) {
		if ((await other.agent.get('/accounts/me')).status === 401)
			other.agent = await loginAgent(httpServer, other.email, other.password);
		return send(call, other.agent);
	}

	async function send(call: CrossAccountCall, agent: TestAgent) {
		const method = call.route.split(' ')[0] as 'get' | 'post' | 'put' | 'patch' | 'delete' | 'head';
		const sent = call.request(owner, other);
		const test = sent.bearer
			? request(httpServer)
					[method](sent.path)
					.auth(other.token, {type: 'bearer'})
					.set('Accept', 'application/json, text/event-stream')
			: agent[method](sent.path);
		if (sent.file) {
			for (const [name, value] of Object.entries(sent.fields ?? {})) test.field(name, value);
			test.attach('files', sent.file, 'statement.xml');
		} else if (method !== 'head') test.send(sent.body ?? {});
		const response = await test.buffer(true).parse((stream, done) => {
			const chunks: Buffer[] = [];
			stream.on('data', (chunk: Buffer) => chunks.push(chunk));
			stream.on('end', () => done(null, Buffer.concat(chunks)));
		});
		return {sent, response, text: `${JSON.stringify(response.headers)}\n${(response.body as Buffer).toString()}`};
	}

	it('lists every route the app registers, and only those', () => {
		const registered = registeredRoutes(app).map(({method, path}) => `${method} ${path}`);
		const listed = new Set(CROSS_ACCOUNT_CALLS.map(({route}) => route));

		expect(registered.length).toBeGreaterThan(0);
		expect({
			[`add to ${ROUTES_FILE}`]: registered.filter((route) => !listed.has(route)),
			[`remove from ${ROUTES_FILE}`]: [...listed].filter((route) => !registered.includes(route)),
		}).toEqual({[`add to ${ROUTES_FILE}`]: [], [`remove from ${ROUTES_FILE}`]: []});
	});

	it('seeds the owner with rows in every table an account owns', async () => {
		const tables: {name: string}[] = await dataSource.query(
			`SELECT table_name AS name FROM information_schema.tables
			WHERE table_schema = 'public' AND table_type = 'BASE TABLE' ORDER BY 1`,
		);
		const known = new Set([...Object.keys(OWNED_ROWS), ...SHARED_TABLES]);

		expect(tables.map(({name}) => name).filter((name) => !known.has(name))).toEqual([]);
		expect(Object.keys(OWNED_ROWS).filter((table) => ownerRowsBefore[table].length === 0)).toEqual([]);
		expect(leakMarkers).toEqual(expect.arrayContaining([owner.accountId, owner.transactionId, owner.email]));
	});

	it.each(CROSS_ACCOUNT_CALLS.map((call, index) => [index + 1, call.route, call] as const))(
		'%i. %s answers another owner without the owner’s data',
		async (_index, _route, call) => {
			const {sent, response, text} = await sendAsOther(call);
			const asked = JSON.stringify(sent);

			const readable = /json|text/.test(String(response.headers['content-type']));
			expect(`${response.status} ${readable ? (response.body as Buffer).toString().slice(0, 300) : ''}`).toMatch(
				new RegExp(`^${call.status} `),
			);
			expect(leakMarkers.filter((marker) => !asked.includes(marker) && text.includes(marker))).toEqual([]);
		},
	);

	it('answers a demo on every route without the owner’s data', async () => {
		await openDemo();
		try {
			let {agent} = await startDemo();
			const wrong: string[] = [];
			for (const call of CROSS_ACCOUNT_CALLS) {
				if ((await agent.get('/accounts/me')).status === 401) ({agent} = await startDemo());
				const {sent, response, text} = await send(call, agent);
				const asked = JSON.stringify(sent);
				const leaked = leakMarkers.some((marker) => !asked.includes(marker) && text.includes(marker));
				if (leaked || response.status >= 500) wrong.push(`${call.route} ${response.status}`);
			}
			expect(wrong).toEqual([]);
		} finally {
			await removeDemos();
			await closeDemo();
		}
	}, 60_000);

	it('leaves the owner’s rows, session and token as they were', async () => {
		await settle();

		expect(await ownedRows(owner.accountId)).toEqual(ownerRowsBefore);
		await owner.agent.get('/accounts/me').expect(200);
		await request(httpServer).get('/bank-connections').auth(owner.token, {type: 'bearer'}).expect(200);
	});
});
