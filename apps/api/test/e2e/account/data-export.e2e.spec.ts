import {INestApplication} from '@nestjs/common';
import {
	AUTH_ERROR_MESSAGES,
	type BankConnection,
	type BankTransaction,
	DATA_EXPORT_ERROR_MESSAGES,
	DATA_EXPORT_VALID_HOURS,
	type DataExport,
} from '@wisp/contracts';
import {Server} from 'node:net';
import request from 'supertest';
import TestAgent from 'supertest/lib/agent';
import {DataSource} from 'typeorm';

import {Clock} from '@core/time/clock';
import {RecurringSeriesCancellation} from '@modules/banking/recurring/recurring-series-cancellation.entity';
import {DATA_EXPORT_QUEUE, REMOVE_EXPIRED_DATA_EXPORTS_JOB} from '@modules/data-export/data-export-queue.constants';
import {DataExport as DataExportRow} from '@modules/data-export/data-export.entity';
import {DATA_EXPORT_READY_SUBJECT} from '@modules/data-export/data-export.service';
import {END_OF_CENTRAL_DIRECTORY, LOCAL_FILE_HEADER} from '@modules/file-import/parsers/containers/zip-format';
import {readZipEntries} from '@modules/file-import/parsers/containers/zip-reader';

import {camt053} from '../../fixtures/statement-file.fixture';
import {enableFileImportE2e, getApp} from '../../setup/e2e.setup';
import {expectInvalidField} from '../../utils/auth-utils';
import {
	connectBank,
	enableBankProviderHttpE2e,
	mockBankProvider,
	synchronizeProviderRows,
} from '../../utils/bank-provider';
import {EmailUtils, MAILPIT_API_URL} from '../../utils/email-utils';
import {importFile} from '../../utils/import-utils';
import {runJob} from '../../utils/job-utils';
import {ORIGIN} from '../../utils/origin';
import {createOwner} from '../../utils/owner';
import {waitFor} from '../../utils/wait-utils';

enableFileImportE2e();
enableBankProviderHttpE2e();

function binary(response: request.Response, callback: (error: Error | null, body: Buffer) => void) {
	const chunks: Buffer[] = [];
	response.on('data', (chunk: Buffer) => chunks.push(chunk));
	response.on('end', () => callback(null, Buffer.concat(chunks)));
}

function zipDirectory(archive: Buffer) {
	const signature = Buffer.alloc(4);
	signature.writeUInt32LE(END_OF_CENTRAL_DIRECTORY);
	const end = archive.lastIndexOf(signature);
	const entries: {name: string; size: number; modifiedAt: string; localHeaderRepeatsDirectory: boolean}[] = [];
	let offset = archive.readUInt32LE(end + 16);
	for (let index = 0; index < archive.readUInt16LE(end + 10); index++) {
		const nameLength = archive.readUInt16LE(offset + 28);
		const name = archive.subarray(offset + 46, offset + 46 + nameLength);
		const local = archive.readUInt32LE(offset + 42);
		const time = archive.readUInt16LE(offset + 12);
		const date = archive.readUInt16LE(offset + 14);
		entries.push({
			name: name.toString('utf8'),
			size: archive.readUInt32LE(offset + 24),
			modifiedAt: new Date(
				Date.UTC(
					1980 + (date >> 9),
					((date >> 5) & 15) - 1,
					date & 31,
					time >> 11,
					(time >> 5) & 63,
					(time & 31) * 2,
				),
			).toISOString(),
			localHeaderRepeatsDirectory:
				archive.readUInt32LE(local) === LOCAL_FILE_HEADER &&
				archive.subarray(local + 4, local + 30).equals(archive.subarray(offset + 6, offset + 32)) &&
				archive.subarray(local + 30, local + 30 + nameLength).equals(name),
		});
		offset += 46 + nameLength + archive.readUInt16LE(offset + 30) + archive.readUInt16LE(offset + 32);
	}
	return entries;
}

async function transactionsOf(agent: TestAgent): Promise<BankTransaction[]> {
	const response = await agent.get('/bank-transactions?pagination[pageSize]=100&sort[by]=date&sort[order]=ASC');
	expect(response.status).toBe(200);
	return response.body.transactions;
}

const ledger = (transactions: readonly BankTransaction[]) =>
	transactions.map(({date, amount, currency}) => `${date} ${Number(amount).toFixed(2)} ${currency}`).sort();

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
		const owner = await createOwner();
		const other = await createOwner();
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
							{
								amount: '9.10',
								indicator: 'DBIT',
								bookingDate: null,
								valueDate: '2026-10-07',
								info: 'Example Florist',
							},
						],
					},
				]),
			),
		);
		const [bankAccountId] = (await transactionsOf(owner.agent)).map((transaction) => transaction.bankAccountId);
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
		expect(imported).toHaveLength(6);
		const datesOf = (rows: readonly BankTransaction[]) => {
			const {date, bookingDate, valueDate} = rows.find(
				({displayDescription}) => displayDescription === 'Example Florist',
			)!;
			return {date, bookingDate, valueDate};
		};
		expect(datesOf(imported)).toEqual({date: '2026-10-07', bookingDate: null, valueDate: '2026-10-07'});
		expect(Object.keys(byAccount(imported))).toHaveLength(3);
		await owner.agent.put(`/import-reminders/${bankAccountId}`).send({day: 5}).expect(200);
		const [fileConnection] = (await owner.agent.get('/bank-connections').expect(200)).body as BankConnection[];
		await owner.agent
			.patch(`/bank-connections/${fileConnection.id}/accounts/${bankAccountId}`)
			.send({bankName: 'Example Bank'})
			.expect(200);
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

		await app
			.get(DataSource)
			.getRepository(RecurringSeriesCancellation)
			.insert([
				{
					accountId: owner.id,
					seriesKey: 'example-series',
					transactionIds: [garage.id],
					cancelledOn: '2026-10-17',
					cadence: 'MONTHLY',
					amountKind: 'FIXED',
				},
				{
					accountId: owner.id,
					seriesKey: 'other-series',
					transactionIds: [garage.id],
					cancelledOn: null,
					cadence: 'YEARLY',
					amountKind: 'FIXED',
				},
			]);

		await app
			.get(DataSource)
			.query('UPDATE "accounts" SET "name" = $1 WHERE "id" = $2', ['Example Name', owner.id]);

		expectInvalidField(await owner.agent.post('/data-exports').send({}).expect(400), 'password');
		const refused = await owner.agent
			.post('/data-exports')
			.send({password: 'example-wrong-password', twoFactorCode: null})
			.expect(401);
		expect(refused.body).toMatchObject({code: 'invalid_password', message: AUTH_ERROR_MESSAGES.invalid_password});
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
		expect(email?.Text).toContain("If you didn't ask for this, reset your password from the login page.");

		const download = await owner.agent
			.get(`/data-exports/${ready.id}/file`)
			.buffer(true)
			.parse(binary)
			.expect(200)
			.expect('Content-Type', 'application/zip');
		const builtAt = Date.parse(ready.expiresAt!) - DATA_EXPORT_VALID_HOURS * 60 * 60 * 1000;
		const stampedAt = new Date(Math.floor(builtAt / 2000) * 2000).toISOString();
		const entries = readZipEntries(download.body as Buffer);
		expect(zipDirectory(download.body as Buffer)).toEqual(
			entries.map(({name, content}) => ({
				name,
				size: content.length,
				modifiedAt: stampedAt,
				localHeaderRepeatsDirectory: true,
			})),
		);
		const files = Object.fromEntries(entries.map(({name, content}) => [name, content.toString('utf8')]));
		expect(Object.keys(files).sort()).toEqual(['wisp-data.json', 'wisp-transactions.csv']);
		const csv = files['wisp-transactions.csv'];
		expect(csv).toContain(`"Winter tyres, ""both""","Example car"`);
		expect(csv).toContain(`"'=Example Bakery"`);
		expect(csv.split('\r\n').find((line) => line.includes('Example Florist'))).toMatch(/^2026-10-07,2026-10-07,,/);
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
		const banks = Object.fromEntries(data.bankAccounts.map(({id, bank}: {id: string; bank: string}) => [id, bank]));
		expect(banks[bankAccountId]).toBe('Example Bank');
		const connections = (await owner.agent.get('/bank-connections').expect(200)).body as BankConnection[];
		expect(banks).toEqual(
			Object.fromEntries(
				connections.flatMap(({bankAccounts}) => bankAccounts.map(({id, bankName}) => [id, bankName])),
			),
		);
		expect(data.tags).toEqual([expect.objectContaining({id: tag.id, name: 'Example car', color: 'blue'})]);
		expect(data.recurringPayments).toEqual({
			hidden: [],
			cancelled: [expect.objectContaining({transactionIds: [garage.id], cancelledOn: '2026-10-17'})],
			goingOn: [{seriesKey: 'other-series', transactionIds: [garage.id], createdAt: expect.any(String)}],
			unlinked: [],
		});
		expect(data.transactions).toHaveLength(6);
		expect(data.transactions.find(({id}: {id: string}) => id === garage.id)).toMatchObject({
			amount: '-30.00',
			note: 'Winter tyres, "both"',
			tags: ['Example car'],
			status: 'booked',
		});
		expect(JSON.stringify(data)).not.toMatch(/password|twoFactor|providerSessionId|importReminderToken/i);
		expect(JSON.stringify(data)).not.toContain('Example Name');

		expect((await other.agent.get('/data-exports/latest').expect(200)).body).toEqual({export: null});
		await other.agent.get(`/data-exports/${ready.id}/file`).expect(404);
		await request(httpServer).get(`/data-exports/${ready.id}/file`).expect(401);

		await importFile(other.agent, Buffer.from(csv, 'utf8'));
		const reimported = await transactionsOf(other.agent);
		expect(byAccount(reimported)).toEqual(byAccount(imported));
		expect(datesOf(reimported)).toMatchObject({date: '2026-10-07', valueDate: '2026-10-07'});
		const descriptions = (rows: readonly BankTransaction[]) =>
			rows.map(({displayDescription}) => displayDescription).sort();
		expect(descriptions(reimported)).toEqual(descriptions(imported));
		expect(descriptions(reimported)).toEqual(expect.arrayContaining(['=Example Bakery', '+Example Refund']));

		const clock = app.get(Clock);
		jest.spyOn(clock, 'now').mockReturnValue(new Date(new Date(ready.expiresAt!).getTime() + 1));
		expect((await owner.agent.get(`/data-exports/${ready.id}/file`).expect(404)).body).toEqual({
			statusCode: 404,
			code: 'data_export_not_found',
			message: DATA_EXPORT_ERROR_MESSAGES.data_export_not_found,
		});
		expect((await owner.agent.get('/data-exports/latest').expect(200)).body).toEqual({export: null});
		await runJob({queue: DATA_EXPORT_QUEUE, job: REMOVE_EXPIRED_DATA_EXPORTS_JOB});
		expect(await app.get(DataSource).getRepository(DataExportRow).existsBy({id: ready.id})).toBe(false);
	}, 60_000);

	it('exports the rows a Transactions filter matches as the same CSV, oldest first, with a pending row’s booking date only when one is stored', async () => {
		const provider = await mockBankProvider();
		const {agent, connection} = await connectBank(provider);
		const gymMonths = ['06', '07', '08', '09'];
		const row = (name: string, amount: string, status: 'BOOK' | 'PDNG', dates: Record<string, string>) => ({
			transaction_id: `example-${name}-${Object.values(dates)[0]}`,
			transaction_amount: {amount, currency: 'EUR'},
			credit_debit_indicator: 'DBIT',
			status,
			remittance_information: [name],
			...dates,
		});
		await synchronizeProviderRows(provider, connection.id, [
			...gymMonths.map((month) => {
				const day = `2026-${month}-12`;
				return row('Example Gym', '20.00', 'BOOK', {booking_date: day, value_date: day});
			}),
			row('Example Garage', '30.00', 'BOOK', {booking_date: '2026-10-06', value_date: '2026-10-06'}),
			row('Example Bakery', '12.40', 'BOOK', {value_date: '2026-10-05'}),
			row('Example Bakery', '8.10', 'PDNG', {value_date: '2026-10-08'}),
			row('Example Bakery', '9.20', 'BOOK', {booking_date: '2026-10-10', transaction_date: '2026-10-09'}),
			row('Example Bakery', '10.30', 'PDNG', {transaction_date: '2026-10-12'}),
		]);
		const unknown = (await transactionsOf(agent)).find(({amount}) => Number(amount) === -8.1)!;
		await agent.patch(`/bank-transactions/${unknown.id}/category`).send({category: 'NEEDS_REVIEW'}).expect(200);

		const response = await agent
			.get('/bank-transactions/export?filter[search]=Bakery')
			.expect(200)
			.expect('Content-Type', 'text/csv; charset=utf-8');
		expect(response.headers['content-disposition']).toMatch(
			/^attachment; filename="wisp-transactions-\d{4}-\d{2}-\d{2}\.csv"$/,
		);
		const [header, ...lines] = response.text.trim().split('\r\n');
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
		expect(lines.map((line) => [0, 1, 2, 6, 7, 11].map((column) => line.split(',')[column]))).toEqual([
			['2026-10-05', '2026-10-05', '', '-12.40', 'booked', ''],
			['', '2026-10-08', '', '-8.10', 'pending', '"Uncategorized"'],
			['2026-10-10', '2026-10-09', '2026-10-09', '-9.20', 'booked', ''],
			['2026-10-12', '2026-10-12', '2026-10-12', '-10.30', 'pending', ''],
		]);

		const gym = (await transactionsOf(agent)).find(({displayDescription}) => displayDescription === 'Example Gym')!;
		const {body: series} = await agent
			.get(`/bank-transactions/${gym.id}/recurring`)
			.query({asOf: '2026-09-20'})
			.expect(200);
		const seriesExport = await agent
			.get('/bank-transactions/export')
			.query({filter: {recurringSeriesKey: series.key}})
			.expect(200);
		expect(
			seriesExport.text
				.trim()
				.split('\r\n')
				.slice(1)
				.map((line) => [0, 6, 10].map((column) => line.split(',')[column])),
		).toEqual(gymMonths.map((month) => [`2026-${month}-12`, '-20.00', '"Example Gym"']));
	});
});
