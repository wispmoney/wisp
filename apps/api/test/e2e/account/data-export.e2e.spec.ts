import {INestApplication} from '@nestjs/common';
import type {BankTransaction, DataExport} from '@wisp/contracts';
import {Server} from 'node:net';
import request from 'supertest';
import TestAgent from 'supertest/lib/agent';
import {DataSource} from 'typeorm';

import {Clock} from '@core/time/clock';
import {INVALID_PASSWORD} from '@modules/auth/api/constants/api-messages.constants';
import {BankTransaction as BankTransactionRow} from '@modules/banking/bank-transaction.entity';
import {DATA_EXPORT_READY_SUBJECT, DataExportService} from '@modules/data-export/data-export.service';
import {readZipEntries} from '@modules/file-import/parsers/zip-reader';

import {camt053} from '../../fixtures/statement-file.fixture';
import {enableFileImportE2e, getApp} from '../../setup/e2e.setup';
import {createVerifiedAccount} from '../../utils/auth-utils';
import {EmailUtils, MAILPIT_API_URL} from '../../utils/email-utils';
import {waitFor} from '../../utils/wait-utils';

enableFileImportE2e();

const ORIGIN = 'http://localhost:5173';

function binary(response: request.Response, callback: (error: Error | null, body: Buffer) => void) {
	const chunks: Buffer[] = [];
	response.on('data', (chunk: Buffer) => chunks.push(chunk));
	response.on('end', () => callback(null, Buffer.concat(chunks)));
}

async function importFile(agent: TestAgent, file: Buffer) {
	return agent.post('/bank-imports').set('Origin', ORIGIN).attach('files', file, 'upload-0.bin').expect(201);
}

async function transactionsOf(agent: TestAgent): Promise<BankTransaction[]> {
	const response = await agent.get('/bank-transactions?pagination[pageSize]=100&sort[by]=date&sort[order]=ASC');
	expect(response.status).toBe(200);
	return response.body.transactions;
}

const ledger = (transactions: readonly BankTransaction[]) =>
	transactions.map(({date, amount, currency}) => `${date} ${Number(amount).toFixed(2)} ${currency}`).sort();

/** Each account's ledger and total, by the account's name. */
const byAccount = (transactions: readonly BankTransaction[]) =>
	Object.fromEntries(
		[...new Set(transactions.map(({bankAccountName}) => bankAccountName))].map((name) => {
			const rows = transactions.filter(({bankAccountName}) => bankAccountName === name);
			return [
				name,
				{ledger: ledger(rows), total: rows.reduce((sum, {amount}) => sum + Number(amount), 0).toFixed(2)},
			];
		}),
	);

describe('Export all data', () => {
	let app: INestApplication<Server>;
	let httpServer: Server;

	beforeAll(() => {
		app = getApp();
		httpServer = app.getHttpServer();
	});

	afterEach(() => jest.restoreAllMocks());

	it('builds the export after the password check, for the owner only and for 24 hours, and its CSV imports again', async () => {
		await EmailUtils.clearEmails(MAILPIT_API_URL);
		const owner = await createVerifiedAccount(httpServer, MAILPIT_API_URL);
		const other = await createVerifiedAccount(httpServer, MAILPIT_API_URL);
		await importFile(
			owner.agent,
			Buffer.from(
				camt053([
					{
						iban: 'NL91ABNA0417164300',
						entries: [
							{amount: '2500.00', indicator: 'CRDT', bookingDate: '2026-10-01', info: 'Example Employer'},
							{amount: '12.40', indicator: 'DBIT', bookingDate: '2026-10-05', info: '=Example Bakery'},
							{
								amount: '30.00',
								indicator: 'DBIT',
								bookingDate: '2026-10-06',
								info: 'Example Garage, Main St',
							},
						],
					},
				]),
			),
		);
		const [bankAccountId] = (await transactionsOf(owner.agent)).map((transaction) => transaction.bankAccountId);
		// Two accounts without an IBAN, in the same currency at the same bank.
		await importFile(
			owner.agent,
			Buffer.from(
				camt053([
					{
						otherId: '123456789',
						entries: [
							{amount: '40.00', indicator: 'CRDT', bookingDate: '2026-10-02', info: '+Example Refund'},
						],
					},
					{
						otherId: '987654321',
						entries: [
							{amount: '7.50', indicator: 'DBIT', bookingDate: '2026-10-03', info: 'Example Kiosk'},
						],
					},
				]),
			),
		);
		const imported = await transactionsOf(owner.agent);
		expect(imported).toHaveLength(5);
		expect(Object.keys(byAccount(imported))).toHaveLength(3);
		await owner.agent.put(`/import-reminders/${bankAccountId}`).send({day: 5}).expect(200);
		const garage = imported.find(({amount}) => Number(amount) === -30)!;
		await owner.agent
			.patch(`/bank-transactions/${garage.id}/note`)
			.send({note: 'Winter tyres, "both"'})
			.expect(200);
		const tag = (await owner.agent.post('/tags').send({name: 'Example car'}).expect(201)).body;
		await owner.agent
			.put(`/bank-transactions/${garage.id}/tags`)
			.send({tagIds: [tag.id]})
			.expect(200);

		// The password is asked again first.
		await owner.agent.post('/data-exports').send({}).expect(400);
		const refused = await owner.agent.post('/data-exports').send({password: 'example-wrong-password'}).expect(401);
		expect(refused.body).toMatchObject({code: 'invalid_password', message: INVALID_PASSWORD});
		expect((await owner.agent.get('/data-exports/latest').expect(200)).body).toEqual({export: null});

		const started = await owner.agent
			.post('/data-exports')
			.send({password: owner.credentials.password})
			.expect(202);
		expect(started.body).toMatchObject({status: 'building', expiresAt: null});
		const ready = (await waitFor(
			async () => (await owner.agent.get('/data-exports/latest')).body.export as DataExport | null,
			(latest) => latest?.status === 'ready',
		))!;
		expect(ready.id).toBe(started.body.id);
		const email = await EmailUtils.findEmailByRecipient(
			owner.credentials.email,
			MAILPIT_API_URL,
			DATA_EXPORT_READY_SUBJECT,
		);
		expect(email?.Text).toContain(`${ORIGIN}/settings/data`);

		const download = await owner.agent
			.get(`/data-exports/${ready.id}/file`)
			.buffer(true)
			.parse(binary)
			.expect(200)
			.expect('Content-Type', 'application/zip');
		const files = Object.fromEntries(
			readZipEntries(download.body as Buffer).map(({name, content}) => [name, content.toString('utf8')]),
		);
		expect(Object.keys(files).sort()).toEqual(['wisp-data.json', 'wisp-transactions.csv']);
		const csv = files['wisp-transactions.csv'];
		expect(csv).toContain(`"Winter tyres, ""both""","Example car"`);
		// Text a spreadsheet would run as a formula starts with an apostrophe.
		expect(csv).toContain(`"'=Example Bakery"`);
		const data = JSON.parse(files['wisp-data.json']);
		expect(data.account).toMatchObject({
			email: owner.credentials.email,
			aiCategorizationEnabled: true,
			monthStartDay: 1,
		});
		expect(data.bankAccounts).toEqual(
			expect.arrayContaining([
				expect.objectContaining({iban: 'NL91ABNA0417164300', currency: 'EUR', importReminderDay: 5}),
			]),
		);
		expect(data.tags).toEqual([expect.objectContaining({id: tag.id, name: 'Example car', color: 'blue'})]);
		expect(data.transactions).toHaveLength(5);
		expect(data.transactions.find(({id}: {id: string}) => id === garage.id)).toMatchObject({
			amount: '-30.00',
			note: 'Winter tyres, "both"',
			tags: ['Example car'],
			status: 'booked',
		});
		expect(JSON.stringify(data)).not.toMatch(/password|twoFactor|providerSessionId|importReminderToken/i);

		// Another account can neither see nor download it.
		expect((await other.agent.get('/data-exports/latest').expect(200)).body).toEqual({export: null});
		await other.agent.get(`/data-exports/${ready.id}/file`).expect(404);
		await request(httpServer).get(`/data-exports/${ready.id}/file`).expect(401);

		// The CSV imports into a fresh account as the same accounts, with the same rows and totals and the text as it was.
		await importFile(other.agent, Buffer.from(csv, 'utf8'));
		const reimported = await transactionsOf(other.agent);
		expect(byAccount(reimported)).toEqual(byAccount(imported));
		const descriptions = (rows: readonly BankTransaction[]) =>
			rows.map(({displayDescription}) => displayDescription).sort();
		expect(descriptions(reimported)).toEqual(descriptions(imported));
		expect(descriptions(reimported)).toEqual(expect.arrayContaining(['=Example Bakery', '+Example Refund']));

		// After 24 hours the file is gone.
		const clock = app.get(Clock);
		jest.spyOn(clock, 'now').mockReturnValue(new Date(new Date(ready.expiresAt!).getTime() + 1));
		await owner.agent.get(`/data-exports/${ready.id}/file`).expect(404);
		expect((await owner.agent.get('/data-exports/latest').expect(200)).body).toEqual({export: null});
		expect(await app.get(DataExportService).removeExpired()).toBe(1);
	}, 60_000);
	it('exports the rows a Transactions filter matches as the same CSV, oldest first', async () => {
		const {agent} = await createVerifiedAccount(httpServer, MAILPIT_API_URL);
		await importFile(
			agent,
			Buffer.from(
				camt053([
					{
						iban: 'NL91ABNA0417164300',
						entries: [
							{amount: '12.40', indicator: 'DBIT', bookingDate: '2026-10-05', info: 'Example Bakery'},
							{amount: '30.00', indicator: 'DBIT', bookingDate: '2026-10-06', info: 'Example Garage'},
							{amount: '8.10', indicator: 'DBIT', bookingDate: '2026-10-08', info: 'Example Bakery'},
						],
					},
				]),
			),
		);

		// A row the AI could not place goes by the name the owner knows it by.
		await app
			.get(DataSource)
			.getRepository(BankTransactionRow)
			.update({bookingDate: '2026-10-08'}, {category: 'NEEDS_REVIEW'});

		const response = await agent
			.get('/bank-transactions/export?filter[search]=Bakery')
			.expect(200)
			.expect('Content-Type', 'text/csv; charset=utf-8');
		expect(response.headers['content-disposition']).toMatch(
			/^attachment; filename="wisp-transactions-\d{4}-\d{2}-\d{2}\.csv"$/,
		);
		const [header, ...rows] = response.text.trim().split('\r\n');
		expect(header.split(',')).toEqual([
			'Booking date',
			'Value date',
			'Transaction date',
			'Account',
			'Account IBAN',
			'Currency',
			'Amount',
			'Status',
			'Counterparty',
			'Counterparty IBAN',
			'Description',
			'Category',
			'Note',
			'Tags',
		]);
		expect(rows.map((row) => [row.split(',')[0], row.split(',')[6], row.split(',')[11]])).toEqual([
			['2026-10-05', '-12.40', ''],
			['2026-10-08', '-8.10', '"Uncategorized"'],
		]);
	});
});
