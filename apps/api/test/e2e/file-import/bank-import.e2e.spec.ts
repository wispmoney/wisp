import {INestApplication} from '@nestjs/common';
import {getRepositoryToken} from '@nestjs/typeorm';
import {BANK_IMPORT_REQUEST_ERROR_MESSAGES} from '@wisp/contracts';
import type {
	BankAccount as BankAccountResponse,
	BankBalanceTrend,
	BankConnection as BankConnectionResponse,
	BankImportDecidedRow,
	BankImportList,
	BankImportNeverSentRow,
	BankImportSummary,
	BankTransactionsResponse,
	Tag,
} from '@wisp/contracts';
import {
	BANK_REQUEST_MAX_PER_DAY,
	INVALID_REQUEST_MESSAGE,
	OTHER_BANK_ID,
	TOO_MANY_REQUESTS_CODE,
	type TooManyRequestsError,
} from '@wisp/contracts';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {type Server as HttpServer, request as httpRequest} from 'node:http';
import {AddressInfo, Server} from 'node:net';
import {join} from 'node:path';
import {deflateRawSync} from 'node:zlib';
import request from 'supertest';
import TestAgent from 'supertest/lib/agent';
import {DataSource, EntitySubscriberInterface, In, IsNull, Repository} from 'typeorm';

import {dateInAppTimeZone, dateInTimeZone} from '@core/time/app-time-zone';
import {Account} from '@modules/account/account.entity';
import {BankConnectionAlertService} from '@modules/banking/alerts/bank-connection-alert.service';
import {BankTransactionAmountConversionQueueService} from '@modules/banking/amount-conversion/bank-transaction-amount-conversion.queue.service';
import {lockReportingCurrencyForChange} from '@modules/banking/amount-conversion/reporting-currency';
import {BankAccount} from '@modules/banking/bank-account.entity';
import {BankConnection} from '@modules/banking/bank-connection.entity';
import {bicBankIdentity} from '@modules/banking/bank-identity';
import {BANK_TRANSACTION_FINANCIAL_EVENT_TYPES} from '@modules/banking/bank-transaction-financial-event';
import {BankTransaction} from '@modules/banking/bank-transaction.entity';
import {addDays} from '@modules/banking/banking.utils';
import {BankingEncryptionService} from '@modules/banking/connections/banking-encryption.service';
import {FileAccountBalanceService} from '@modules/banking/connections/file-account-balance.service';
import {RecurringSeriesHide} from '@modules/banking/recurring/recurring-series-hide.entity';
import {BankingConnectionLockService} from '@modules/banking/sync/banking-connection-lock.service';
import {BankingSyncQueueService} from '@modules/banking/sync/banking-sync-queue.service';
import {BankingSyncService} from '@modules/banking/sync/banking-sync.service';
import {EnableBankingClient} from '@modules/banking/sync/enable-banking.client';
import {EnableBankingTransaction} from '@modules/banking/sync/enable-banking.types';
import {
	createBankTransactionStableIdentityGroupKey,
	createBankTransactionStableIdentityKey,
} from '@modules/banking/transactions/bank-transaction-identity';
import {BankImportUploadQueue} from '@modules/file-import/api/bank-import-upload-queue';
import {BankCoverageDigestService} from '@modules/file-import/bank-coverage-digest.service';
import {BankImportDoubtfulRow} from '@modules/file-import/bank-import-doubtful-row.entity';
import {BankImportLayoutMiss} from '@modules/file-import/bank-import-layout-miss.entity';
import {BankImportLayoutProposal} from '@modules/file-import/bank-import-layout-proposal.entity';
import {BankImportLayout} from '@modules/file-import/bank-import-layout.entity';
import {BankImport} from '@modules/file-import/bank-import.entity';
import {BankImportService} from '@modules/file-import/bank-import.service';
import {BankRequest} from '@modules/file-import/bank-request.entity';
import {ImportedRowRecordsService} from '@modules/file-import/imported-row-records.service';
import {MAX_DROP_BYTES} from '@modules/file-import/parsers/parse-limits';

import {BankingFixtures} from '../../../scripts/seed-data/banking-fixtures';
import {
	CamtEntry,
	CamtStatement,
	EXAMPLE_IBAN,
	OTHER_EXAMPLE_IBAN,
	camt053,
	createZip,
	exampleAccountsStatement,
	exampleNlIban,
} from '../../fixtures/statement-file.fixture';
import {
	OPERATOR_ALERT_E2E_EMAIL,
	enableFileImportE2e,
	enableOperatorAlertsE2e,
	getApp,
	getSessionCookie,
} from '../../setup/e2e.setup';
import {createVerifiedAccount, expectInvalidField, expectValidationMessage} from '../../utils/auth-utils';
import {EmailUtils, MAILPIT_API_URL} from '../../utils/email-utils';
import {ORIGIN} from '../../utils/origin';
import {refusal} from '../../utils/refusal';
import {lockWaits, waitFor} from '../../utils/wait-utils';

enableFileImportE2e();
enableOperatorAlertsE2e();

const invalidRequest = (field: string, rule: string) => ({
	statusCode: 400,
	code: 'invalid_request',
	message: INVALID_REQUEST_MESSAGE,
	fields: [{field, rule}],
});
const FIXTURES = join(__dirname, '../../fixtures/file-import');
const ARCHIVE = readFileSync(join(FIXTURES, 'camt053-synthetic.zip'));
const STATEMENT_FILES = ['020326', '030326', '040326'].map((day) =>
	readFileSync(join(FIXTURES, `0417164300_99999999_${day}000000.xml`)),
);
const CAMT_FILES = [...STATEMENT_FILES, readFileSync(join(FIXTURES, '0417164300_99999999_050326000000.xml'))];
const MT940_FILE = readFileSync(join(FIXTURES, 'MT940260305120000.STA'));
const TXT_FILE = readFileSync(join(FIXTURES, 'TXT260305120000.TAB'));
const REVOLUT_CSV = readFileSync(join(FIXTURES, 'account-statement_2026-03-01_2026-03-05_en-gb_a0b1c2.csv'));
const REVOLUT_XLSX = readFileSync(join(FIXTURES, 'account-statement_2026-03-01_2026-03-05_en-gb_a0b1c2.xlsx'));
const RABOBANK_CSV = readFileSync(join(FIXTURES, 'rabobank-synthetic.csv'));
const OFX_FILE = readFileSync(join(FIXTURES, 'ofx-sgml-synthetic.ofx'));
const ING_CSV = readFileSync(join(FIXTURES, 'ing-synthetic.csv'));
const CROSS_NUMBERING_CAMT = readFileSync(join(FIXTURES, 'cross-numbering-camt-synthetic.xml'));
const CROSS_NUMBERING_MT940 = readFileSync(join(FIXTURES, 'cross-numbering-mt940-synthetic.sta'));
const NONREF_CAMT = readFileSync(join(FIXTURES, 'nonref-camt-synthetic.xml'));
const TYPE_CODE_MT940 = readFileSync(join(FIXTURES, 'type-code-reference-mt940-synthetic.sta'));
const BANK_CODE_OFX = readFileSync(join(FIXTURES, 'bank-code-account-ofx-synthetic.ofx'));
const BANK_CODE_OTHER_ROWS_OFX = readFileSync(join(FIXTURES, 'bank-code-account-other-rows-ofx-synthetic.ofx'));
const BLZ_MT940 = readFileSync(join(FIXTURES, 'blz-account-mt940-synthetic.sta'));
// Enable Banking: hashes an IBAN account's identification in this shape.
const EXAMPLE_IBAN_HASH = [
	Buffer.from(
		JSON.stringify([
			['account', 'account_id', 'iban'],
			['account', 'currency'],
		]),
	).toString('base64url'),
	createHash('sha256').update(`[\n"${EXAMPLE_IBAN}",\n"EUR"\n]`).digest('base64url'),
].join('.');
const OTHER_STATEMENT = Buffer.from(
	camt053([
		{
			iban: OTHER_EXAMPLE_IBAN,
			sequence: '1',
			entries: [
				{amount: '20.00', reference: 'OTHER-1', bookingDate: '2026-03-05', info: 'Example Cafe'},
				{
					amount: '75.00',
					indicator: 'CRDT',
					reference: 'OTHER-2',
					bookingDate: '2026-03-06',
					info: 'Example refund',
				},
			],
		},
	]),
);
const archiveRow = (
	bookingDate: string,
	valueDate: string,
	amount: string,
	entryReference: string,
	balanceAfterAmount: string,
) => ({bookingDate, valueDate, amount, entryReference, balanceAfterAmount});
// ABN AMRO: its statements list rows newest first.
const ARCHIVE_ROWS = [
	archiveRow('2026-03-02', '2026-03-01', '-12.50000000', '6061000000000001', '987.50000000'),
	archiveRow('2026-03-02', '2026-03-02', '-850.00000000', '6061000000000002', '137.50000000'),
	archiveRow('2026-03-02', '2026-03-02', '2500.00000000', '6061000000000003', '2637.50000000'),
	archiveRow('2026-03-04', '2026-03-03', '-12.50000000', '6063000000000001', '2625.00000000'),
	archiveRow('2026-03-04', '2026-03-03', '-12.50000000', '6063000000000002', '2612.50000000'),
	archiveRow('2026-03-04', '2026-03-04', '-39.99000000', '6063000000000003', '2572.51000000'),
	archiveRow('2026-03-04', '2026-03-04', '-1.95000000', '6063000000000004', '2570.56000000'),
];
type Mt940Row = readonly [bookingDate: string, amount: string];
// MT940: lists rows oldest first, and their balances too.
const OLDEST_FIRST_ROWS: readonly Mt940Row[] = [
	['2026-03-02', '-10.00'],
	['2026-03-02', '-20.00'],
	['2026-03-02', '30.00'],
	['2026-03-04', '-40.00'],
	['2026-03-04', '-50.00'],
];

function mt940OfArchiveAccount(statements: ReadonlyArray<readonly Mt940Row[]>): Buffer {
	let cents = 100_000;
	const money = (value: number) =>
		`${Math.abs(value / 100)
			.toFixed(2)
			.replace('.', ',')}`;
	const lines = statements.flatMap((rows, index) => {
		const opening = cents;
		const entries = rows.flatMap(([day, amount], row) => {
			const value = Math.round(Number(amount) * 100);
			cents += value;
			const date = day.slice(2).replaceAll('-', '');
			return [
				`:61:${date}${date.slice(2)}${value < 0 ? 'D' : 'C'}${money(value)}NTRFNONREF`,
				`:86:Example row ${row + 1}`,
			];
		});
		const last = rows.at(-1)![0].slice(2).replaceAll('-', '');
		const first = rows[0][0].slice(2).replaceAll('-', '');
		return [
			`:20:EXAMPLE-${index + 1}`,
			`:25:${EXAMPLE_IBAN}`,
			`:28C:${index + 1}/1`,
			`:60F:C${first}EUR${money(opening)}`,
			...entries,
			`:62F:C${last}EUR${money(cents)}`,
			'-',
		];
	});
	return Buffer.from([...lines, ''].join('\r\n'));
}
const MARCH_ROWS = [
	...ARCHIVE_ROWS,
	archiveRow('2026-03-05', '2026-03-05', '-24.95000000', '6064000000000001', '2545.61000000'),
];
const REVOLUT_HEADER = 'Type,Product,Started Date,Completed Date,Description,Amount,Fee,Currency,State,Balance';

type RevolutRow = readonly [day: string, amount: string, currency: string];

function revolutStatement(rows: readonly RevolutRow[]): Buffer {
	const cents = new Map<string, number>();
	const lines = rows.map(([day, amount, currency], index) => {
		const balance = (cents.get(currency) ?? 100_000) + Math.round(Number(amount) * 100);
		cents.set(currency, balance);
		return `Card Payment,Current,${day} 10:00:00,${day} 12:00:00,Example Shop ${index + 1},${amount},0,${currency},COMPLETED,${(balance / 100).toFixed(2)}`;
	});
	return Buffer.from([REVOLUT_HEADER, ...lines, ''].join('\r\n'));
}

const SYNCED_REVOLUT_ROWS = [
	['2026-03-01', '-40.00'],
	['2026-03-04', '-41.00'],
	['2026-03-07', '-42.00'],
	['2026-03-10', '-43.00'],
] as const;
const UNSTORED_EUR_ROWS = [
	['2026-03-02', '-3.10', 'EUR'],
	['2026-03-03', '-3.20', 'EUR'],
	['2026-03-05', '-3.30', 'EUR'],
	['2026-03-06', '-3.40', 'EUR'],
	['2026-03-08', '-3.50', 'EUR'],
] as const;

describe('Bank imports', () => {
	jest.setTimeout(60_000);

	let app: INestApplication;
	let httpServer: Server;
	let dataSource: DataSource;
	let fixtures: BankingFixtures;
	let accounts: Repository<Account>;
	let connections: Repository<BankConnection>;
	let bankAccounts: Repository<BankAccount>;
	let transactions: Repository<BankTransaction>;
	let imports: Repository<BankImport>;
	let doubtfulRows: Repository<BankImportDoubtfulRow>;
	let misses: Repository<BankImportLayoutMiss>;
	let bankRequests: Repository<BankRequest>;

	beforeAll(() => {
		app = getApp();
		httpServer = app.getHttpServer();
		dataSource = app.get(DataSource);
		fixtures = new BankingFixtures(app);
		accounts = app.get(getRepositoryToken(Account));
		connections = fixtures.connections;
		bankAccounts = fixtures.bankAccounts;
		transactions = fixtures.transactions;
		imports = app.get(getRepositoryToken(BankImport));
		doubtfulRows = app.get(getRepositoryToken(BankImportDoubtfulRow));
		misses = app.get(getRepositoryToken(BankImportLayoutMiss));
		bankRequests = app.get(getRepositoryToken(BankRequest));
	});

	async function missesOf(owner: Account) {
		const rows = await misses.find({where: {accountId: owner.id}, order: {createdAt: 'ASC', id: 'ASC'}});
		return rows.map(({bankId, outcome, refusalCode}) => ({bankId, outcome, refusalCode}));
	}

	async function createOwner(): Promise<{owner: Account; agent: TestAgent; cookie: string}> {
		const fresh = await createVerifiedAccount(httpServer, MAILPIT_API_URL);
		await accounts.update({id: fresh.id}, {baseCurrency: 'EUR'});
		const login = await request(httpServer)
			.post('/auth/login')
			.set('Origin', ORIGIN)
			.send(fresh.credentials)
			.expect(200);
		const cookie = getSessionCookie(login)!.split(';')[0];
		return {owner: await accounts.findOneByOrFail({id: fresh.id}), agent: fresh.agent, cookie};
	}

	type RawReply = {status: number; body: Record<string, unknown> | null};

	/** Node.js: sends a body without a Content-Length chunked. */
	async function openUpload(cookie: string, files: Buffer[], {declareLength = true} = {}) {
		await listen();
		const boundary = 'example-e2e-boundary';
		const partHeader = (index: number) =>
			Buffer.from(
				`--${boundary}\r\nContent-Disposition: form-data; name="files"; filename="upload-${index}.bin"\r\n` +
					'Content-Type: application/octet-stream\r\n\r\n',
			);
		const head = partHeader(0);
		const rest = Buffer.concat([
			...files.flatMap((file, index) => (index === 0 ? [file] : [Buffer.from('\r\n'), partHeader(index), file])),
			Buffer.from(`\r\n--${boundary}--\r\n`),
		]);
		const upload = httpRequest({
			host: '127.0.0.1',
			port: (httpServer.address() as AddressInfo).port,
			method: 'POST',
			path: '/bank-imports',
			headers: {
				Cookie: cookie,
				Origin: ORIGIN,
				'Content-Type': `multipart/form-data; boundary=${boundary}`,
				...(declareLength && {'Content-Length': head.length + rest.length}),
			},
		});
		const reply = new Promise<RawReply>((resolve, reject) => {
			upload.on('response', (response) => {
				const chunks: Buffer[] = [];
				response.on('data', (chunk: Buffer) => chunks.push(chunk));
				response.on('end', () => {
					const text = Buffer.concat(chunks).toString();
					resolve({status: response.statusCode!, body: text ? JSON.parse(text) : null});
				});
			});
			upload.on('error', reject);
		});
		upload.write(head);
		return {
			reply,
			finish: () => {
				for (let offset = 0; offset < rest.length; offset += 1024 * 1024)
					upload.write(rest.subarray(offset, offset + 1024 * 1024));
				upload.end();
			},
			leave: () => {
				reply.catch(() => undefined);
				upload.destroy();
			},
		};
	}

	function watchUploadSlots() {
		const queue = app.get(BankImportUploadQueue);
		const acquire = queue.acquire.bind(queue);
		const waits: Promise<unknown>[] = [];
		const spy = jest.spyOn(queue, 'acquire').mockImplementation((signal) => {
			const wait = acquire(signal);
			waits.push(wait);
			return wait;
		});
		return {
			waits,
			asked: async (count: number) => {
				while (waits.length < count) await new Promise((resolve) => setTimeout(resolve, 10));
			},
			restore: () => spy.mockRestore(),
		};
	}

	const hasSettled = (promise: Promise<unknown>) =>
		Promise.race([
			promise.then(
				() => true,
				() => true,
			),
			new Promise<boolean>((resolve) => setImmediate(() => resolve(false))),
		]);

	function drop(agent: TestAgent, files: Buffer[], {bankId}: {bankId?: string} = {}) {
		const upload = agent.post('/bank-imports').set('Origin', ORIGIN);
		if (bankId !== undefined) upload.field('bankId', bankId);
		for (const [index, file] of files.entries()) upload.attach('files', file, `upload-${index}.bin`);
		return upload;
	}

	function fileConnection(owner: Account) {
		return connections.findOneBy({accountId: owner.id, provider: 'file'});
	}

	async function ownerRows(owner: Account) {
		return transactions
			.createQueryBuilder('transaction')
			.innerJoin('transaction.bankAccount', 'bankAccount')
			.innerJoin('bankAccount.bankConnection', 'connection')
			.where('connection.accountId = :ownerId', {ownerId: owner.id})
			.orderBy('transaction.bookingDate', 'ASC')
			.addOrderBy('transaction.entryReference', 'ASC')
			.getMany();
	}

	async function listed(agent: TestAgent, field: 'entryReference' | 'amount') {
		const page = await agent.get('/bank-transactions').expect(200);
		const ids: string[] = page.body.transactions.map(({id}: {id: string}) => id);
		const valueById = new Map((await transactions.findBy({id: In(ids)})).map((row) => [row.id, row[field]]));
		return ids.map((id) => valueById.get(id));
	}

	afterEach(async () => {
		if (!httpServer.listening) return;
		(httpServer as HttpServer).closeAllConnections();
		await new Promise<void>((resolve, reject) => httpServer.close((error) => (error ? reject(error) : resolve())));
	});

	/** supertest: starts a server per request on an app that isn't listening, so overlapping requests need one listener. */
	async function listen() {
		if (!httpServer.listening) await new Promise<void>((resolve) => httpServer.listen(0, '127.0.0.1', resolve));
	}

	function ofOtherAccount(entries: Array<{amount: string; bookingDate: string}>): CamtStatement {
		return {
			iban: OTHER_EXAMPLE_IBAN,
			sequence: '1',
			entries: entries.map(({amount, bookingDate}) => ({
				amount: amount.replace('-', ''),
				bookingDate,
				info: 'Example Shop',
			})),
		};
	}

	function pauseNext<T extends object, K extends keyof T & string>(target: T, method: K) {
		const original = (target[method] as (...args: unknown[]) => Promise<unknown>).bind(target);
		let reachedCall!: () => void;
		const reached = new Promise<void>((resolve) => (reachedCall = resolve));
		let release!: () => void;
		const held = new Promise<void>((resolve) => (release = resolve));
		const spy = (jest.spyOn(target, method as never) as unknown as jest.SpyInstance).mockImplementationOnce(
			async (...args: unknown[]) => {
				reachedCall();
				await held;
				return original(...args);
			},
		);
		return {reached, release, restore: () => spy.mockRestore()};
	}

	function pauseNextRecompute() {
		return pauseNext(app.get(FileAccountBalanceService), 'recompute');
	}

	async function balanceFields(bankAccountId: string) {
		const {currentBalanceAmount, currentBalanceType, balanceUpdatedAt} = await bankAccounts.findOneByOrFail({
			id: bankAccountId,
		});
		return {currentBalanceAmount, currentBalanceType, balanceUpdatedAt};
	}

	async function accountReply(agent: TestAgent, bankAccountId: string): Promise<BankAccountResponse | undefined> {
		const reply = await agent.get('/bank-connections').expect(200);
		return (reply.body as BankConnectionResponse[])
			.flatMap(({bankAccounts: accounts}) => accounts)
			.find(({id}) => id === bankAccountId);
	}

	async function marchBalances(agent: TestAgent) {
		const trend = await agent
			.get('/bank-transactions/balance-trend?interval=day&from=2026-03-01&to=2026-03-31&asOf=2026-03-31')
			.expect(200);
		return (trend.body as BankBalanceTrend).periods.map(({end, total}) => [end, total]);
	}

	function setBalance(agent: TestAgent, connectionId: string, bankAccountId: string, amount: unknown) {
		return agent
			.put(`/bank-connections/${connectionId}/accounts/${bankAccountId}/balance`)
			.set('Origin', ORIGIN)
			.send({amount});
	}

	function localAccountStatement(
		servicerBic: string | null,
		entries: CamtEntry[],
		balances: Pick<CamtStatement, 'opening' | 'closing'> = {},
	) {
		return Buffer.from(camt053([{otherId: '001234', servicerBic, ...balances, entries}]));
	}

	async function countAccountReads<T>(work: () => Promise<T>): Promise<{reply: T; reads: number}> {
		let reads = 0;
		const subscriber: EntitySubscriberInterface<BankAccount> = {
			listenTo: () => BankAccount,
			afterLoad: () => {
				reads += 1;
			},
		};
		dataSource.subscribers.push(subscriber);
		try {
			return {reply: await work(), reads};
		} finally {
			dataSource.subscribers.splice(dataSource.subscribers.indexOf(subscriber), 1);
		}
	}

	function debit(amount: string, bookingDate: string, info: string): CamtEntry {
		return {amount, indicator: 'DBIT', bookingDate, info};
	}

	function removeImport(agent: TestAgent, importId: string) {
		return agent.delete(`/bank-imports/${importId}`).set('Origin', ORIGIN).expect(204);
	}

	function statement(
		entries: Array<{amount: string; bookingDate: string | null; valueDate?: string; reference?: string}>,
		balances: Pick<
			CamtStatement,
			'opening' | 'closing' | 'openingDate' | 'closingDate' | 'servicerBic'
		> | null = null,
	): Buffer {
		return Buffer.from(
			camt053([
				{
					sequence: '1',
					...balances,
					entries: entries.map(({amount, ...entry}) => ({
						...entry,
						amount: amount.replace('-', ''),
						indicator: amount.startsWith('-') ? 'DBIT' : 'CRDT',
						info: 'Example Shop',
					})),
				},
			]),
		);
	}

	const rowContent = (row: BankTransaction) =>
		Object.fromEntries(
			(
				[
					'bookingDate',
					'valueDate',
					'transactionDate',
					'amount',
					'currency',
					'creditDebitIndicator',
					'transactionStatus',
					'entryReference',
					'description',
					'displayDescription',
					'merchantKey',
					'counterpartyName',
					'counterpartyIban',
					'remittanceInformation',
					'bankTransactionCode',
					'bankTransactionSubCode',
					'referenceNumber',
					'balanceAfterAmount',
					'balanceAfterCurrency',
					'amountInBaseCurrency',
				] as const
			).map((field) => [field, row[field]]),
		);

	it('imports a statement archive into a new account, adds nothing on a second drop and reads the unzipped files the same way', async () => {
		const {owner, agent} = await createOwner();
		const conversion = jest.spyOn(app.get(BankTransactionAmountConversionQueueService), 'enqueueConversion');

		const first = await drop(agent, [ARCHIVE]).expect(201);
		expect(conversion).toHaveBeenCalledWith(`${owner.id}-rows`);
		conversion.mockRestore();

		const connection = await fileConnection(owner);
		expect(connection).toMatchObject({
			provider: 'file',
			aspspName: 'Imported files',
			aspspCountry: 'ZZ',
			status: 'AUTHORIZED',
			syncStatus: 'IDLE',
			nextSyncAt: null,
			consentValidUntil: null,
			providerSessionId: null,
		});
		const [account] = await bankAccounts.find({where: {bankConnection: {id: connection!.id}}});
		expect(account).toMatchObject({
			iban: EXAMPLE_IBAN,
			providerAccountId: `file:${EXAMPLE_IBAN}:EUR`,
			identificationHash: `file:${createHash('sha256').update(`${EXAMPLE_IBAN}:EUR`).digest('hex')}`,
			name: 'NL91 ABNA 0417 1643 00',
			currency: 'EUR',
			isActive: true,
			currentBalanceAmount: '2570.56000000',
		});
		expect(first.body).toEqual({
			id: expect.any(String),
			bankId: null,
			format: 'camt053',
			layout: null,
			filesCount: 1,
			rowsParsed: 7,
			rowsAdded: 7,
			rowsAlreadyPresent: 0,
			rowsMatchedByReference: 0,
			rowsMatchedByBalance: 0,
			rowsMatchedByDate: 0,
			rowsDoubtful: 0,
			rowsNotInBank: 0,
			rowsRemovedBySync: 0,
			dateFrom: '2026-03-02',
			dateTo: '2026-03-04',
			accounts: [
				{
					id: account.id,
					name: 'NL91 ABNA 0417 1643 00',
					currency: 'EUR',
					created: true,
					removedWithImport: true,
				},
			],
			accountsWithoutBalance: [],
			statementGaps: [],
			createdAt: expect.any(String),
		} satisfies BankImportSummary);

		const rows = await ownerRows(owner);
		expect(
			rows.map(({bookingDate, valueDate, amount, entryReference, balanceAfterAmount}) => ({
				bookingDate,
				valueDate,
				amount,
				entryReference,
				balanceAfterAmount,
			})),
		).toEqual(ARCHIVE_ROWS);
		expect(rows.every((row) => row.importId === first.body.id && row.bankAccountId === account.id)).toBe(true);
		const newestFirst = ARCHIVE_ROWS.map(({entryReference}) => entryReference).reverse();
		expect(await listed(agent, 'entryReference')).toEqual(newestFirst);
		expect(rows[2]).toMatchObject({
			creditDebitIndicator: 'CRDT',
			transactionStatus: 'BOOK',
			counterpartyName: 'Werkgever Example NV',
			counterpartyIban: 'NL39RABO0300065264',
			remittanceInformation: 'Salaris februari & bonus',
			referenceNumber: 'SAL-2026-02',
			balanceAfterCurrency: 'EUR',
			bankTransactionCode: 'RCDT',
			bankTransactionSubCode: 'ESCT',
			amountInBaseCurrency: '2500.00',
			baseAmountMethod: 'SAME',
		});
		expect(rows[0]).toMatchObject({
			creditDebitIndicator: 'DBIT',
			counterpartyName: null,
			description: expect.stringContaining('Bakkerij Voorbeeld'),
		});

		const again = await drop(agent, [ARCHIVE]).expect(201);
		expect(again.body).toMatchObject({
			rowsParsed: 7,
			rowsAdded: 0,
			rowsAlreadyPresent: 7,
			rowsMatchedByReference: 7,
			accounts: [{id: account.id, created: false}],
		});
		expect(await ownerRows(owner)).toHaveLength(7);

		await agent.delete(`/bank-imports/${first.body.id}`).set('Origin', ORIGIN).expect(204);
		expect(await ownerRows(owner)).toEqual([]);
		expect(await bankAccounts.countBy({bankConnection: {id: connection!.id}})).toBe(0);

		const unzipped = await drop(agent, STATEMENT_FILES).expect(201);
		expect(unzipped.body).toMatchObject({filesCount: 3, rowsParsed: 7, rowsAdded: 7, rowsAlreadyPresent: 0});
		expect((await ownerRows(owner)).map(rowContent)).toEqual(rows.map(rowContent));
		expect(await listed(agent, 'entryReference')).toEqual(newestFirst);

		const history = await agent.get('/bank-imports').expect(200);
		expect((history.body as BankImportList).imports.map(({id}) => id)).toEqual([unzipped.body.id, again.body.id]);

		await agent.delete(`/bank-imports/${unzipped.body.id}`).set('Origin', ORIGIN).expect(204);
		const newestFirstAmounts = OLDEST_FIRST_ROWS.map(([, amount]) => `${amount}000000`).reverse();
		for (const statements of [[OLDEST_FIRST_ROWS], [OLDEST_FIRST_ROWS.slice(0, 3), OLDEST_FIRST_ROWS.slice(3)]]) {
			const oldestFirst = await drop(agent, [mt940OfArchiveAccount(statements)]).expect(201);
			expect(oldestFirst.body).toMatchObject({format: 'mt940', rowsAdded: OLDEST_FIRST_ROWS.length});
			expect(await listed(agent, 'amount')).toEqual(newestFirstAmounts);
			await agent.delete(`/bank-imports/${oldestFirst.body.id}`).set('Origin', ORIGIN).expect(204);
		}
	});

	it('says which accounts removing an import leaves empty, then removes exactly the rows it inserted and those accounts, keeping the rows and accounts of another', async () => {
		const {owner, agent} = await createOwner();
		const archive = await drop(agent, [ARCHIVE]).expect(201);
		const extraEntry = Buffer.from(
			camt053([
				{
					sequence: '64',
					entries: [
						{
							amount: '3.00',
							reference: '6064000000000001',
							bookingDate: '2026-03-05',
							info: 'Example Shop',
						},
					],
				},
			]),
		);

		const overlapping = await drop(agent, [STATEMENT_FILES[2], extraEntry, OTHER_STATEMENT]).expect(201);
		expect(overlapping.body).toMatchObject({rowsParsed: 7, rowsAdded: 3, rowsAlreadyPresent: 4});
		const touched = overlapping.body.accounts as BankImportSummary['accounts'];
		const archiveAccount = touched.find(({created}) => !created)!;
		const otherAccount = touched.find(({created}) => created)!;
		expect(archiveAccount.id).toBe(archive.body.accounts[0].id);
		const listedImports = ((await agent.get('/bank-imports').expect(200)).body as BankImportList).imports;
		expect(listedImports.find(({id}) => id === overlapping.body.id)!.accounts).toEqual(
			expect.arrayContaining([
				expect.objectContaining({id: archiveAccount.id, removedWithImport: false}),
				expect.objectContaining({id: otherAccount.id, name: otherAccount.name, removedWithImport: true}),
			]),
		);
		expect(listedImports.find(({id}) => id === archive.body.id)!.accounts).toEqual([
			expect.objectContaining({id: archiveAccount.id, removedWithImport: false}),
		]);

		await agent.delete(`/bank-imports/${overlapping.body.id}`).set('Origin', ORIGIN).expect(204);

		const rows = await ownerRows(owner);
		expect(rows.map(({entryReference}) => entryReference)).toEqual(
			ARCHIVE_ROWS.map(({entryReference}) => entryReference),
		);
		expect(rows.every(({importId}) => importId === archive.body.id)).toBe(true);
		expect(await bankAccounts.findOneBy({id: otherAccount.id})).toBeNull();
		expect(await bankAccounts.findOneBy({id: archiveAccount.id})).not.toBeNull();
		expect(await imports.findOneBy({id: overlapping.body.id})).toBeNull();
		const [left] = ((await agent.get('/bank-imports').expect(200)).body as BankImportList).imports;
		expect(left.accounts).toEqual([expect.objectContaining({id: archiveAccount.id, removedWithImport: true})]);

		await agent
			.delete(`/bank-imports/${overlapping.body.id}`)
			.set('Origin', ORIGIN)
			.expect(404, refusal(404, 'import_not_found'));
	});

	it("gives an imported-files account the last closing balance its statements state, which the balance trend's history follows through the last day they cover", async () => {
		const {agent} = await createOwner();

		const first = await drop(agent, [ARCHIVE]).expect(201);

		const accountId = (first.body as BankImportSummary).accounts[0].id;
		expect(first.body).toMatchObject({accountsWithoutBalance: []});
		expect(await balanceFields(accountId)).toEqual({
			currentBalanceAmount: '2570.56000000',
			currentBalanceType: 'CLBD',
			balanceUpdatedAt: new Date('2026-03-04T00:00:00.000Z'),
		});
		expect(await accountReply(agent, accountId)).toMatchObject({
			currentBalanceAmount: '2570.56000000',
			balanceUpdatedAt: '2026-03-04T00:00:00.000Z',
			balanceSource: 'file',
			latestBalances: [],
		});
		const archiveDays = await marchBalances(agent);
		expect(archiveDays).toEqual([
			['2026-03-02', '2637.50'],
			['2026-03-03', '2637.50'],
			['2026-03-04', '2570.56'],
		]);

		const later = await drop(agent, [CAMT_FILES[3]]).expect(201);

		expect(later.body).toMatchObject({rowsAdded: 1, accountsWithoutBalance: []});
		expect(await balanceFields(accountId)).toMatchObject({
			currentBalanceAmount: '2545.61000000',
			balanceUpdatedAt: new Date('2026-03-05T00:00:00.000Z'),
		});
		const laterDays = await marchBalances(agent);
		expect(laterDays).toEqual([...archiveDays, ['2026-03-05', '2545.61']]);

		await removeImport(agent, later.body.id);

		expect(await balanceFields(accountId)).toEqual({
			currentBalanceAmount: '2570.56000000',
			currentBalanceType: 'CLBD',
			balanceUpdatedAt: new Date('2026-03-04T00:00:00.000Z'),
		});
		expect(await marchBalances(agent)).toEqual(archiveDays);

		await removeImport(agent, first.body.id);

		expect(await bankAccounts.findOneBy({id: accountId})).toBeNull();
		expect(await accountReply(agent, accountId)).toBeUndefined();
		expect(await marchBalances(agent)).toEqual([]);
	});

	it('derives the same balance history from statements without balances once the owner enters the balance of today', async () => {
		const withBalances = await createOwner();
		await drop(withBalances.agent, [ARCHIVE]).expect(201);
		const {owner, agent} = await createOwner();
		const other = await createOwner();
		const sameBookings = statement(
			ARCHIVE_ROWS.map(({bookingDate, valueDate, amount, entryReference}) => ({
				amount: amount.slice(0, -6),
				bookingDate,
				valueDate,
				reference: entryReference,
			})),
		);

		const imported = await drop(agent, [sameBookings]).expect(201);

		const accountId = (imported.body as BankImportSummary).accounts[0].id;
		expect(imported.body).toMatchObject({
			rowsAdded: 7,
			accountsWithoutBalance: [{id: accountId, name: 'NL91 ABNA 0417 1643 00', currency: 'EUR'}],
		});
		expect(await balanceFields(accountId)).toEqual({
			currentBalanceAmount: null,
			currentBalanceType: null,
			balanceUpdatedAt: null,
		});
		expect(await accountReply(agent, accountId)).toMatchObject({balanceSource: null});
		expect(await marchBalances(agent)).toEqual([]);
		const connectionId = (await fileConnection(owner))!.id;
		for (const amount of ['2570.561', '2,570.56', '1e3', '', '+5.00', 2570.56, null]) {
			const refused = await setBalance(agent, connectionId, accountId, amount).expect(400);
			expectValidationMessage(refused, /at most two decimals/);
		}
		await setBalance(other.agent, connectionId, accountId, '1.00').expect(
			404,
			refusal(404, 'bank_account_not_found'),
		);
		expect(await balanceFields(accountId)).toMatchObject({currentBalanceAmount: null});

		const stated = await setBalance(agent, connectionId, accountId, '2570.56').expect(200);

		const today = dateInTimeZone(new Date(), owner.timeZone);
		expect(stated.body).toMatchObject({
			id: accountId,
			currentBalanceAmount: '2570.56000000',
			currentBalanceType: 'CLBD',
			balanceUpdatedAt: `${today}T00:00:00.000Z`,
			balanceSource: 'stated',
			latestBalances: [],
		} satisfies Partial<BankAccountResponse>);
		expect(await bankAccounts.findOneByOrFail({id: accountId})).toMatchObject({
			statedBalanceAmount: '2570.56000000',
			statedBalanceDate: today,
		});
		expect(await marchBalances(agent)).toEqual(await marchBalances(withBalances.agent));
		const history = await agent.get('/bank-imports').expect(200);
		expect((history.body as BankImportList).imports[0]).toMatchObject({
			id: imported.body.id,
			accountsWithoutBalance: [],
		});
	});

	it('moves an entered balance by exactly the rows booked after the day it was entered, until a statement dated after it states one', async () => {
		const {owner, agent} = await createOwner();
		const first = await drop(agent, [
			statement([{amount: '-1.00', bookingDate: '2026-03-02', reference: 'R-1'}]),
		]).expect(201);
		const accountId = (first.body as BankImportSummary).accounts[0].id;
		const connectionId = (await fileConnection(owner))!.id;
		await setBalance(agent, connectionId, accountId, '100.00').expect(200);
		await bankAccounts.update({id: accountId}, {statedBalanceDate: '2026-03-10'});

		await drop(agent, [statement([{amount: '-2.00', bookingDate: '2026-03-05', reference: 'R-2'}])]).expect(201);

		expect(await balanceFields(accountId)).toEqual({
			currentBalanceAmount: '100.00000000',
			currentBalanceType: 'CLBD',
			balanceUpdatedAt: new Date('2026-03-10T00:00:00.000Z'),
		});

		const later = await drop(agent, [
			statement([
				{amount: '-20.00', bookingDate: '2026-03-12', reference: 'R-3'},
				{amount: '5.00', bookingDate: '2026-03-15', reference: 'R-4'},
				{amount: '-11.00', bookingDate: null, valueDate: '2026-03-14'},
				{amount: '-11.00', bookingDate: '2026-03-16'},
			]),
		]).expect(201);

		expect(later.body).toMatchObject({rowsAdded: 4, accountsWithoutBalance: []});
		expect(await transactions.findOneByOrFail({importId: later.body.id, valueDate: '2026-03-14'})).toMatchObject({
			bookingDate: '2026-03-14',
			bookingDateFilled: true,
		});
		expect(await balanceFields(accountId)).toMatchObject({
			currentBalanceAmount: '63.00000000',
			balanceUpdatedAt: new Date('2026-03-16T00:00:00.000Z'),
		});
		expect(await accountReply(agent, accountId)).toMatchObject({
			balanceSource: 'stated',
			balanceSourceDate: '2026-03-10',
		});

		const doubtful = await drop(agent, [statement([{amount: '-11.00', bookingDate: '2026-03-15'}])]).expect(201);
		expect(doubtful.body).toMatchObject({rowsAdded: 0, rowsDoubtful: 1});
		expect(await balanceFields(accountId)).toMatchObject({currentBalanceAmount: '63.00000000'});
		const [row] = (await agent.get(`/bank-imports/${doubtful.body.id}/doubtful-rows`).expect(200)).body;
		await agent
			.post(`/bank-imports/${doubtful.body.id}/doubtful-rows/${row.id}/resolve`)
			.set('Origin', ORIGIN)
			.send({decision: 'new'})
			.expect(200);
		expect(await balanceFields(accountId)).toMatchObject({currentBalanceAmount: '52.00000000'});

		await drop(agent, [
			statement([{amount: '-10.00', bookingDate: '2026-03-08', reference: 'R-5'}], {
				opening: '1000.00',
				closing: '990.00',
			}),
		]).expect(201);
		expect(await balanceFields(accountId)).toMatchObject({currentBalanceAmount: '52.00000000'});
		expect(await accountReply(agent, accountId)).toMatchObject({
			balanceSource: 'stated',
			balanceSourceDate: '2026-03-10',
		});

		await drop(agent, [
			statement([{amount: '-30.00', bookingDate: '2026-03-17', reference: 'R-6'}], {
				opening: '930.00',
				closing: '900.00',
			}),
		]).expect(201);

		expect(await balanceFields(accountId)).toEqual({
			currentBalanceAmount: '900.00000000',
			currentBalanceType: 'CLBD',
			balanceUpdatedAt: new Date('2026-03-17T00:00:00.000Z'),
		});
		expect(await accountReply(agent, accountId)).toMatchObject({
			currentBalanceAmount: '900.00000000',
			balanceSource: 'file',
			balanceSourceDate: '2026-03-17',
		});

		await setBalance(agent, connectionId, accountId, '75.00').expect(200);
		expect(await accountReply(agent, accountId)).toMatchObject({
			currentBalanceAmount: '75.00000000',
			balanceSource: 'stated',
			balanceSourceDate: (await bankAccounts.findOneByOrFail({id: accountId})).statedBalanceDate,
		});
	});

	it("takes the closing balance a statement of any bank states when its rows' order is unknown, until its import is removed", async () => {
		const {agent} = await createOwner();
		const stated = statement(
			[
				{amount: '-10.00', bookingDate: '2026-10-05', reference: 'R1'},
				{amount: '-20.00', bookingDate: '2026-10-06', reference: 'R2'},
			],
			{
				servicerBic: 'EXAMPLEXX',
				opening: '100.00',
				closing: '70.00',
				openingDate: '2026-10-05',
				closingDate: '2026-10-06',
			},
		);

		const first = await drop(agent, [stated]).expect(201);

		const accountId = (first.body as BankImportSummary).accounts[0].id;
		expect(first.body).toMatchObject({rowsAdded: 2, accountsWithoutBalance: [], statementGaps: []});
		expect(await transactions.countBy({bankAccountId: accountId, balanceAfterAmount: IsNull()})).toBe(2);
		expect(await balanceFields(accountId)).toEqual({
			currentBalanceAmount: '70.00000000',
			currentBalanceType: 'CLBD',
			balanceUpdatedAt: new Date('2026-10-06T00:00:00.000Z'),
		});
		expect(await accountReply(agent, accountId)).toMatchObject({balanceSource: 'file'});

		const later = await drop(agent, [
			statement([{amount: '-5.00', bookingDate: '2026-10-08', reference: 'R3'}], {servicerBic: 'EXAMPLEXX'}),
		]).expect(201);
		expect(later.body).toMatchObject({rowsAdded: 1, accountsWithoutBalance: []});
		expect(await balanceFields(accountId)).toMatchObject({
			currentBalanceAmount: '65.00000000',
			balanceUpdatedAt: new Date('2026-10-08T00:00:00.000Z'),
		});

		await removeImport(agent, first.body.id);

		expect(await balanceFields(accountId)).toEqual({
			currentBalanceAmount: null,
			currentBalanceType: null,
			balanceUpdatedAt: null,
		});
	});

	it('imports overlapping statements dropped together as one after the other, and names a gap between statements with its amount', async () => {
		const balances = (opening: string, closing: string, openingDate: string, closingDate: string) => ({
			servicerBic: 'EXAMPLEXX',
			opening,
			closing,
			openingDate,
			closingDate,
		});
		const fifthToSixth = statement(
			[
				{amount: '-10.00', bookingDate: '2026-10-05', reference: 'R1'},
				{amount: '-20.00', bookingDate: '2026-10-06', reference: 'R2'},
			],
			balances('100.00', '70.00', '2026-10-05', '2026-10-06'),
		);
		const sixthToSeventh = statement(
			[
				{amount: '-20.00', bookingDate: '2026-10-06', reference: 'R2'},
				{amount: '-15.00', bookingDate: '2026-10-07', reference: 'R3'},
			],
			balances('90.00', '55.00', '2026-10-06', '2026-10-07'),
		);
		const oneByOne = await createOwner();
		await drop(oneByOne.agent, [fifthToSixth]).expect(201);
		await drop(oneByOne.agent, [sixthToSeventh]).expect(201);
		const {owner, agent} = await createOwner();

		const together = await drop(agent, [sixthToSeventh, fifthToSixth]).expect(201);

		const accountId = (together.body as BankImportSummary).accounts[0].id;
		expect(together.body).toMatchObject({
			rowsParsed: 4,
			rowsAdded: 3,
			rowsAlreadyPresent: 1,
			rowsMatchedByReference: 1,
			rowsDoubtful: 0,
			statementGaps: [],
		});
		expect((await ownerRows(owner)).map(rowContent)).toEqual((await ownerRows(oneByOne.owner)).map(rowContent));
		expect(await balanceFields(accountId)).toMatchObject({currentBalanceAmount: '55.00000000'});

		const ninth = statement(
			[{amount: '-10.00', bookingDate: '2026-10-09', reference: 'R4'}],
			balances('50.00', '40.00', '2026-10-09', '2026-10-09'),
		);
		const gapped = await drop(agent, [sixthToSeventh, ninth]).expect(201);

		const gap = {bankAccountId: accountId, from: '2026-10-07', to: '2026-10-09', amount: '-5.00', currency: 'EUR'};
		expect(gapped.body).toMatchObject({rowsAdded: 1, rowsAlreadyPresent: 2, statementGaps: [gap]});
		expect(await balanceFields(accountId)).toMatchObject({currentBalanceAmount: '40.00000000'});
		const history = (await agent.get('/bank-imports').expect(200)).body as BankImportList;
		expect(history.imports.map(({statementGaps}) => statementGaps)).toEqual([[gap], []]);

		const intoSynced = async (syncCoveredFrom: string) => {
			const synced = await createOwner();
			const connection = await fixtures.createConnection(synced.owner, {
				nextSyncAt: new Date('2030-01-01T00:00:00.000Z'),
			});
			const account = await fixtures.createBankAccount(connection, {iban: EXAMPLE_IBAN});
			await bankAccounts.update(account.id, {syncCoveredFrom, syncCoveredThrough: '2026-11-10'});
			const imported = await drop(synced.agent, [sixthToSeventh, ninth]).expect(201);
			expect(imported.body).toMatchObject({accounts: [{id: account.id}], rowsAdded: 3});
			return {accountId: account.id, gaps: (imported.body as BankImportSummary).statementGaps};
		};
		const partly = await intoSynced('2026-10-08');
		expect(partly.gaps).toEqual([{...gap, bankAccountId: partly.accountId, to: '2026-10-07'}]);
		expect((await intoSynced('2026-10-07')).gaps).toEqual([]);
	});

	it('resolves a doubtful row of an imported-files account from a drop into a synced account alongside a balance save and another such drop', async () => {
		await listen();
		const {owner, agent} = await createOwner();
		const synced = await fixtures.createConnection(owner, {nextSyncAt: new Date('2030-01-01T00:00:00.000Z')});
		await fixtures.createBankAccount(synced, {iban: EXAMPLE_IBAN});
		const first = await drop(agent, [
			Buffer.from(
				camt053([
					ofOtherAccount([
						{amount: '-11.00', bookingDate: '2026-03-14'},
						{amount: '-11.00', bookingDate: '2026-03-16'},
					]),
				]),
			),
		]).expect(201);
		const fileAccountId = (first.body as BankImportSummary).accounts[0].id;
		const mixed = await drop(agent, [
			Buffer.from(
				camt053([
					{sequence: '1', entries: [{amount: '4.00', reference: 'SYNCED-1', bookingDate: '2026-03-15'}]},
					ofOtherAccount([
						{amount: '-11.00', bookingDate: '2026-03-15'},
						{amount: '-11.00', bookingDate: '2026-03-15'},
					]),
				]),
			),
		]).expect(201);
		expect(mixed.body).toMatchObject({rowsDoubtful: 2});
		const [row, otherRow] = (await agent.get(`/bank-imports/${mixed.body.id}/doubtful-rows`).expect(200)).body;
		const fileConnectionId = (await fileConnection(owner))!.id;
		const resolve = (rowId: string) =>
			agent
				.post(`/bank-imports/${mixed.body.id}/doubtful-rows/${rowId}/resolve`)
				.set('Origin', ORIGIN)
				.send({decision: 'new'})
				.then((reply) => reply);

		const {reached: saveReached, release, restore} = pauseNextRecompute();
		try {
			const save = setBalance(agent, fileConnectionId, fileAccountId, '50.00').then((reply) => reply);
			await saveReached;
			const resolution = resolve(row.id);
			await waitFor(
				() => lockWaits(dataSource),
				(waiting) => waiting > 0,
			);
			release();

			expect((await save).status).toBe(200);
			expect((await resolution).status).toBe(200);
		} finally {
			release();
			restore();
		}
		expect(await balanceFields(fileAccountId)).toMatchObject({currentBalanceAmount: '50.00000000'});

		const importer = app.get(BankImportService) as unknown as {
			resolveTargets: (...args: unknown[]) => Promise<unknown>;
		};
		const resolveTargets = importer.resolveTargets.bind(importer);
		let importReached!: () => void;
		const importHolds = new Promise<void>((resolve) => (importReached = resolve));
		let releaseImport!: () => void;
		const importHeld = new Promise<void>((resolve) => (releaseImport = resolve));
		const importSpy = jest.spyOn(importer, 'resolveTargets').mockImplementationOnce(async (...args) => {
			importReached();
			await importHeld;
			return resolveTargets(...args);
		});
		const leases = jest.spyOn(app.get(BankingConnectionLockService), 'acquire');
		try {
			const another = drop(agent, [
				Buffer.from(
					camt053([
						{sequence: '2', entries: [{amount: '6.00', reference: 'SYNCED-2', bookingDate: '2026-03-20'}]},
						ofOtherAccount([{amount: '-7.00', bookingDate: '2026-03-20'}]),
					]),
				),
			]).then((reply) => reply);
			await importHolds;
			const leasesAsked = leases.mock.calls.length;
			const resolution = resolve(otherRow.id);
			await waitFor(
				async () => ({locks: await lockWaits(dataSource), leases: leases.mock.calls.length}),
				({locks, leases: asked}) => locks > 0 || asked > leasesAsked,
			);
			releaseImport();

			expect((await another).status).toBe(201);
			expect((await resolution).status).toBe(200);
		} finally {
			releaseImport();
			importSpy.mockRestore();
			leases.mockRestore();
		}
		expect(await balanceFields(fileAccountId)).toMatchObject({currentBalanceAmount: '50.00000000'});
		expect(await transactions.countBy({bankAccountId: fileAccountId})).toBe(5);
	});

	async function keptAccountWithRemovedRow() {
		await listen();
		const {owner, agent} = await createOwner();
		const synced = await fixtures.createConnection(owner, {nextSyncAt: new Date('2030-01-01T00:00:00.000Z')});
		await fixtures.createBankAccount(synced, {iban: EXAMPLE_IBAN});
		const day = addDays(dateInAppTimeZone(new Date()), -10);
		const first = await drop(agent, [
			Buffer.from(
				camt053([
					ofOtherAccount([
						{amount: '-11.00', bookingDate: addDays(day, -1)},
						{amount: '-11.00', bookingDate: addDays(day, 1)},
					]),
				]),
			),
		]).expect(201);
		const fileAccountId = (first.body as BankImportSummary).accounts[0].id;
		const mixed = await drop(agent, [
			Buffer.from(
				camt053([
					{sequence: '1', entries: [{amount: '4.00', reference: 'SYNCED-1', bookingDate: day}]},
					ofOtherAccount([{amount: '-11.00', bookingDate: day}]),
				]),
			),
		]).expect(201);
		expect(mixed.body).toMatchObject({rowsDoubtful: 1});
		const [row] = (await agent.get(`/bank-imports/${mixed.body.id}/doubtful-rows`).expect(200)).body;
		const {id: _id, ...asked} = await doubtfulRows.findOneByOrFail({id: row.id});
		const {id: removedId} = await doubtfulRows.save(
			doubtfulRows.create({
				...asked,
				kind: 'removed_by_sync',
				candidateTransactionIds: [],
				resolution: null,
				resolvedTransactionId: null,
			}),
		);
		await imports.update({id: mixed.body.id}, {rowsRemovedBySync: 1});
		return {
			owner,
			agent,
			synced,
			fileAccountId,
			fileConnectionId: (await fileConnection(owner))!.id,
			importId: mixed.body.id as string,
			doubtfulId: row.id as string,
			removedId,
			addBack: () =>
				agent
					.post(`/bank-imports/${mixed.body.id}/never-sent-rows/add`)
					.set('Origin', ORIGIN)
					.send({rowIds: [removedId]})
					.then((reply) => reply),
		};
	}

	it('adds back a row a sync removed to an imported-files account from a drop into a synced account once a balance save in progress commits', async () => {
		const {agent, fileAccountId, fileConnectionId, addBack} = await keptAccountWithRemovedRow();
		const {reached: saveReached, release, restore} = pauseNextRecompute();
		try {
			const save = setBalance(agent, fileConnectionId, fileAccountId, '60.00').then((reply) => reply);
			await saveReached;
			const addedBack = addBack();
			await waitFor(
				() => lockWaits(dataSource),
				(waiting) => waiting > 0,
			);
			release();

			expect((await save).status).toBe(200);
			const added = await addedBack;
			expect(added.status).toBe(200);
			expect(added.body).toMatchObject({rowsAdded: 2, rowsRemovedBySync: 0});
		} finally {
			release();
			restore();
		}
		expect(await balanceFields(fileAccountId)).toMatchObject({currentBalanceAmount: '60.00000000'});
		expect(await transactions.countBy({bankAccountId: fileAccountId})).toBe(3);
	});

	it('refuses to add back a row of a drop into a synced account while that connection syncs, also once an authorization took the account back to another bank, and adds nothing', async () => {
		const {owner, synced, fileAccountId, removedId, addBack} = await keptAccountWithRemovedRow();
		const syncRuns = await app.get(BankingConnectionLockService).acquire(synced.id);
		try {
			const busy = await addBack();
			expect(busy.status).toBe(409);
			expect(busy.body).toMatchObject({code: 'account_busy'});

			const otherBank = await fixtures.createConnection(owner, {
				aspspName: 'Example Bank',
				nextSyncAt: new Date('2030-01-01T00:00:00.000Z'),
			});
			await bankAccounts.update(fileAccountId, {bankConnection: {id: otherBank.id}});
			const stillBusy = await addBack();
			expect(stillBusy.status).toBe(409);
			expect(stillBusy.body).toMatchObject({code: 'account_busy'});
		} finally {
			syncRuns.stop();
			await syncRuns.release();
		}
		expect(await doubtfulRows.findOneByOrFail({id: removedId})).toMatchObject({resolution: null});
		expect(await transactions.countBy({bankAccountId: fileAccountId})).toBe(2);
	});

	function takeBackOnNextLease(bankAccountId: string, connectionId: string) {
		const leaseService = app.get(BankingConnectionLockService);
		const acquire = leaseService.acquire.bind(leaseService);
		return jest.spyOn(leaseService, 'acquire').mockImplementationOnce(async (...args) => {
			await bankAccounts.update(bankAccountId, {bankConnection: {id: connectionId}});
			return acquire(...args);
		});
	}

	it('refuses to add back a row whose account an authorization takes back to its bank while the add waits for its locks, and adds nothing', async () => {
		const {synced, fileAccountId, removedId, addBack} = await keptAccountWithRemovedRow();
		const takenBack = takeBackOnNextLease(fileAccountId, synced.id);
		try {
			const busy = await addBack();
			expect(busy.status).toBe(409);
			expect(busy.body).toMatchObject({code: 'account_busy'});
		} finally {
			takenBack.mockRestore();
		}
		expect(await doubtfulRows.findOneByOrFail({id: removedId})).toMatchObject({resolution: null});
		expect(await transactions.countBy({bankAccountId: fileAccountId})).toBe(2);
	});

	it('refuses to answer a doubtful row whose account an authorization takes back to its bank while the answer waits for its locks, and adds nothing', async () => {
		const {agent, synced, fileAccountId, importId, doubtfulId} = await keptAccountWithRemovedRow();
		const takenBack = takeBackOnNextLease(fileAccountId, synced.id);
		try {
			const busy = await agent
				.post(`/bank-imports/${importId}/doubtful-rows/${doubtfulId}/resolve`)
				.set('Origin', ORIGIN)
				.send({decision: 'new'});
			expect(busy.status).toBe(409);
			expect(busy.body).toMatchObject({code: 'account_busy'});
		} finally {
			takenBack.mockRestore();
		}
		expect(await doubtfulRows.findOneByOrFail({id: doubtfulId})).toMatchObject({resolution: null});
		expect(await transactions.countBy({bankAccountId: fileAccountId})).toBe(2);
	});

	it('refuses to remove an import whose account an authorization takes back to its bank while the removal waits for its locks, and deletes nothing', async () => {
		const {agent, synced, fileAccountId, importId, doubtfulId} = await keptAccountWithRemovedRow();
		const takenBack = takeBackOnNextLease(fileAccountId, synced.id);
		try {
			const busy = await agent.delete(`/bank-imports/${importId}`).set('Origin', ORIGIN);
			expect(busy.status).toBe(409);
			expect(busy.body).toMatchObject({code: 'account_busy'});
		} finally {
			takenBack.mockRestore();
		}
		expect(await imports.findOneBy({id: importId})).not.toBeNull();
		expect(await transactions.countBy({importId})).toBe(1);
		expect(await doubtfulRows.findOneByOrFail({id: doubtfulId})).toMatchObject({resolution: null});
	});

	it('keeps an import to its owner', async () => {
		const {owner, agent} = await createOwner();
		const other = await createOwner();
		const imported = await drop(agent, [ARCHIVE]).expect(201);

		await other.agent.get('/bank-imports').expect(200, {imports: [], mapper: false});
		await other.agent
			.delete(`/bank-imports/${imported.body.id}`)
			.set('Origin', ORIGIN)
			.expect(404, refusal(404, 'import_not_found'));

		expect(await ownerRows(owner)).toHaveLength(7);
		expect(await fileConnection(other.owner)).toBeNull();
	});

	it('gives two simultaneous first drops one imported-files connection', async () => {
		const {owner, agent} = await createOwner();

		const [archive, other] = await Promise.all([drop(agent, [ARCHIVE]), drop(agent, [OTHER_STATEMENT])]);

		expect([archive.status, other.status]).toEqual([201, 201]);
		expect(await connections.countBy({accountId: owner.id, provider: 'file'})).toBe(1);
		expect(await ownerRows(owner)).toHaveLength(9);
	});

	it('never syncs, refreshes, re-authorizes or alerts about the imported-files connection', async () => {
		const {owner, agent} = await createOwner();
		await drop(agent, [ARCHIVE]).expect(201);
		const connection = (await fileConnection(owner))!;
		const due = {
			nextSyncAt: new Date(Date.now() - 60_000),
			consentValidUntil: new Date(Date.now() + 60 * 60 * 1000),
		};
		await connections.update({id: connection.id}, due);
		const bankConnection = await fixtures.createConnection(owner, due);
		await connections.query(
			`UPDATE "bank_connections" SET "createdAt" = now() - interval '2 days' WHERE "id" = ANY($1::uuid[])`,
			[[connection.id, bankConnection.id]],
		);

		const dispatched = await app.get(BankingSyncQueueService).dispatchDueConnections();
		await app.get(BankConnectionAlertService).scan();

		expect(dispatched).toBe(1);
		const [fileAfter, bankAfter] = await Promise.all([
			connections.findOneByOrFail({id: connection.id}),
			connections.findOneByOrFail({id: bankConnection.id}),
		]);
		expect(fileAfter).toMatchObject({syncStatus: 'IDLE', consentFinalAlertFor: null, syncAlertFor: null});
		expect(bankAfter.consentFinalAlertFor ?? bankAfter.syncAlertFor).not.toBeNull();

		const refresh = await agent
			.post(`/bank-connections/${connection.id}/refresh`)
			.set('Origin', ORIGIN)
			.expect(409);
		expect(refresh.body.code).toBe('file_connection_not_syncable');
		const reauthorize = await agent
			.post('/bank-connections/authorize')
			.send({aspspName: 'Imported files', aspspCountry: 'ZZ'})
			.expect(409);
		expect(reauthorize.body.code).toBe('file_connection_not_syncable');

		const listed = await agent.get('/bank-connections').expect(200);
		expect(listed.body.find(({id}: {id: string}) => id === connection.id)).not.toHaveProperty('logo');
	});

	it('removes the imported-files connection with its accounts, rows and import history', async () => {
		const {owner, agent} = await createOwner();
		await drop(agent, [ARCHIVE, OTHER_STATEMENT]).expect(201);
		const connection = (await fileConnection(owner))!;
		const rows = await ownerRows(owner);

		await agent
			.delete(`/bank-connections/${connection.id}`)
			.send({keepAccounts: true})
			.expect(400, refusal(400, 'removal_unconfirmed'));
		expect(await ownerRows(owner)).toEqual(rows);
		await agent.delete(`/bank-connections/${connection.id}`).send({confirmation: 'DELETE'}).expect(204);

		expect(await ownerRows(owner)).toEqual([]);
		expect(await bankAccounts.countBy({bankConnection: {id: connection.id}})).toBe(0);
		expect(await imports.countBy({accountId: owner.id})).toBe(0);
	});

	it("removes one imported-files account with its rows and the imports only it holds, and touches no other account's rows or imports", async () => {
		const {owner, agent} = await createOwner();
		const archive = await drop(agent, [ARCHIVE]).expect(201);
		const removedAlone = await drop(agent, [OTHER_STATEMENT]).expect(201);
		const shared = await drop(agent, [
			Buffer.from(
				camt053([
					{
						sequence: '64',
						closing: '1000.00',
						closingDate: '2026-03-05',
						entries: [
							{
								amount: '3.00',
								reference: '6064000000000001',
								bookingDate: '2026-03-05',
								info: 'Example Shop',
							},
						],
					},
					{
						...ofOtherAccount([{amount: '-4.00', bookingDate: '2026-03-07'}]),
						sequence: '2',
						closing: '50.00',
						closingDate: '2026-03-07',
					},
					{
						...ofOtherAccount([{amount: '-6.00', bookingDate: '2026-03-09'}]),
						sequence: '3',
						opening: '40.00',
						openingDate: '2026-03-08',
						closing: '34.00',
						closingDate: '2026-03-09',
					},
				]),
			),
		]).expect(201);
		const keptId: string = archive.body.accounts[0].id;
		const removedId: string = removedAlone.body.accounts[0].id;
		expect((shared.body as BankImportSummary).accounts.map(({id}) => id).sort()).toEqual(
			[keptId, removedId].sort(),
		);
		const connection = (await fileConnection(owner))!;
		const keptRows = async () =>
			transactions.find({where: {bankAccountId: keptId}, order: {bookingDate: 'ASC', entryReference: 'ASC'}});
		const keptBefore = await keptRows();
		expect(keptBefore).toHaveLength(ARCHIVE_ROWS.length + 1);
		expect(await transactions.countBy({bankAccountId: removedId})).toBe(4);
		const otherOwner = await createOwner();
		const othersImport = await drop(otherOwner.agent, [OTHER_STATEMENT]).expect(201);
		const othersAccountId: string = othersImport.body.accounts[0].id;
		const othersConnection = (await fileConnection(otherOwner.owner))!;
		const othersRows = await transactions.findBy({bankAccountId: othersAccountId});
		const question = (bankAccountId: string, amount: string) =>
			doubtfulRows.create({
				importId: shared.body.id,
				bankAccountId,
				kind: 'doubtful',
				row: {
					bookingDate: '2026-03-07',
					valueDate: '2026-03-07',
					transactionDate: null,
					amount,
					creditDebitIndicator: 'DBIT',
					currency: 'EUR',
					balanceAfter: null,
					bankReference: null,
					counterpartyName: null,
					counterpartyIban: null,
					remittanceInformation: 'Example Shop',
					description: null,
					bankTransactionCode: null,
					bankTransactionSubCode: null,
					referenceNumber: null,
				},
				candidateTransactionIds: [],
			});
		await doubtfulRows.save([question(removedId, '4.00'), question(removedId, '6.00'), question(keptId, '3.00')]);
		await imports.update({id: shared.body.id}, {rowsDoubtful: 3});
		const sharedBefore = await imports.findOneByOrFail({id: shared.body.id});
		expect(sharedBefore.closingBalances.map(({bankAccountId}) => bankAccountId).sort()).toEqual(
			[keptId, removedId].sort(),
		);
		expect(sharedBefore.statementGaps.map(({bankAccountId}) => bankAccountId)).toEqual([removedId]);
		await agent
			.delete(`/bank-connections/${othersConnection.id}/accounts/${othersAccountId}`)
			.send({confirmation: 'DELETE'})
			.expect(404, refusal(404, 'bank_account_not_found'));

		await agent
			.delete(`/bank-connections/${connection.id}/accounts/${removedId}`)
			.send({confirmation: 'DELETE'})
			.expect(204);

		expect(await bankAccounts.findOneBy({id: removedId})).toBeNull();
		expect(await transactions.countBy({bankAccountId: removedId})).toBe(0);
		expect(await imports.findOneBy({id: removedAlone.body.id})).toBeNull();
		expect(await imports.findOneByOrFail({id: shared.body.id})).toMatchObject({
			bankAccountIds: [keptId],
			createdBankAccountIds: [],
			closingBalances: sharedBefore.closingBalances.filter(({bankAccountId}) => bankAccountId === keptId),
			statementGaps: [],
			rowsDoubtful: 1,
		});
		expect((await doubtfulRows.findBy({importId: shared.body.id})).map(({bankAccountId}) => bankAccountId)).toEqual(
			[keptId],
		);
		expect(await imports.findOneByOrFail({id: archive.body.id})).toMatchObject({bankAccountIds: [keptId]});
		const listing = (await agent.get('/bank-imports').expect(200)).body as BankImportList;
		expect(listing.imports.map(({id}) => id).sort()).toEqual([archive.body.id, shared.body.id].sort());
		expect(await keptRows()).toEqual(keptBefore);
		expect(await bankAccounts.findOneBy({id: keptId})).not.toBeNull();
		expect(await transactions.findBy({bankAccountId: othersAccountId})).toEqual(othersRows);
		expect(await imports.findOneBy({id: othersImport.body.id})).not.toBeNull();

		await agent
			.delete(`/bank-connections/${connection.id}/accounts/${removedId}`)
			.send({confirmation: 'DELETE'})
			.expect(404);
	});

	it.each([
		{name: 'its IBAN', values: {iban: EXAMPLE_IBAN}},
		{name: 'its identification hash', values: {identificationHash: EXAMPLE_IBAN_HASH}},
	])('imports into the account bank sync holds, recognized by $name', async ({values}) => {
		const {owner, agent} = await createOwner();
		await drop(agent, [STATEMENT_FILES[0]]).expect(201);
		const fileAccount = await bankAccounts.findOneByOrFail({
			bankConnection: {accountId: owner.id, provider: 'file'},
		});
		const connection = await fixtures.createConnection(owner);
		const synced = await fixtures.createBankAccount(connection, values);

		const response = await drop(agent, [STATEMENT_FILES[2]]).expect(201);

		expect(response.body).toMatchObject({
			rowsAdded: 4,
			accounts: [{id: synced.id, name: 'Main account', currency: 'EUR', created: false}],
		});
		expect(await imports.findOneByOrFail({id: response.body.id})).toMatchObject({
			bankConnectionId: connection.id,
			bankAccountIds: [synced.id],
		});
		expect(await transactions.countBy({bankAccountId: synced.id, importId: response.body.id})).toBe(4);
		expect(await transactions.countBy({bankAccountId: fileAccount.id})).toBe(3);
	});

	it('imports up to 100 imported accounts, refuses a drop that would make more with nothing written, and takes one again once removing an account makes room', async () => {
		const {owner, agent} = await createOwner();
		const upTo = (count: number) => exampleAccountsStatement(Array.from({length: count}, (_, index) => index + 1));
		await drop(agent, [upTo(99)]).expect(201);
		const connection = (await fileConnection(owner))!;
		const held = () => bankAccounts.countBy({bankConnection: {id: connection.id}});

		expect((await drop(agent, [exampleAccountsStatement([1, 100, 101])]).expect(409)).body).toEqual({
			statusCode: 409,
			code: 'account_limit_reached',
			message:
				"Couldn't add more than 100 imported accounts. That's the most Wisp keeps. Remove accounts you no longer need on Accounts, then import again. Nothing was imported.",
			file: null,
		});
		expect(await held()).toBe(99);
		expect(await imports.countBy({accountId: owner.id})).toBe(1);

		await drop(agent, [upTo(100)]).expect(201);
		expect(await held()).toBe(100);
		const oneMore = exampleAccountsStatement([1, 101]);
		await drop(agent, [oneMore]).expect(409);

		const pastLimit = await fixtures.createBankAccount(connection, {iban: exampleNlIban(102)});
		const again = await drop(agent, [upTo(100)]).expect(201);
		expect(again.body).toMatchObject({rowsAdded: 0, rowsAlreadyPresent: 100});

		const unused = await bankAccounts.findOneByOrFail({
			bankConnection: {id: connection.id},
			iban: exampleNlIban(50),
		});
		for (const removed of [pastLimit, unused])
			await agent
				.delete(`/bank-connections/${connection.id}/accounts/${removed.id}`)
				.set('Origin', ORIGIN)
				.send({confirmation: 'DELETE'})
				.expect(204);
		await drop(agent, [oneMore]).expect(201);
		expect(await held()).toBe(100);
	});

	it('imports a statement named by a bank code and account number into the synced account whose IBAN holds them, once its rows confirm it', async () => {
		const {owner, agent} = await createOwner();
		// IBAN: FR1420041010050500013M02606 is a published example: bank 20041, branch 01005, account 0500013M026, key 06.
		const frConnection = await fixtures.createConnection(owner, {aspspName: 'Example Bank FR'});
		const frAccount = await fixtures.createBankAccount(frConnection, {iban: 'FR1420041010050500013M02606'});
		const deConnection = await fixtures.createConnection(owner, {aspspName: 'Example Bank DE'});
		const deAccount = await fixtures.createBankAccount(deConnection, {
			id: 'a0000000-0000-4000-8000-00000000000a',
			iban: OTHER_EXAMPLE_IBAN,
			name: 'Example DE spending',
		});
		const beAccount = await fixtures.createBankAccount(
			await fixtures.createConnection(owner, {aspspName: 'Example Bank BE'}),
			{id: 'a0000000-0000-4000-8000-00000000000b', name: 'Zulu', alias: 'Example BE bills'},
		);
		const frSavings = await fixtures.createBankAccount(frConnection, {
			id: 'a0000000-0000-4000-8000-00000000000c',
			name: 'Zeta savings',
		});
		const namelessSavings = await fixtures.createBankAccount(deConnection, {
			id: 'a0000000-0000-4000-8000-000000000009',
			name: null,
			cashAccountType: 'SVGS',
		});
		const october = Array.from({length: 25}, (_, day) => ({
			day: `2026-10-${String(day + 1).padStart(2, '0')}`,
			amount: `-${day + 1}.00`,
		}));
		await fixtures.createTransactions(
			frAccount,
			october.map(({day, amount}, index) => ({
				bookingDate: day,
				valueDate: day,
				amount,
				creditDebitIndicator: 'DBIT',
				entryReference: `SYNC-${index}`,
			})),
		);
		await fixtures.createTransactions(deAccount, [
			{bookingDate: '2026-10-05', valueDate: '2026-10-05', amount: '-10.00', creditDebitIndicator: 'DBIT'},
		]);

		const imported = await drop(agent, [BANK_CODE_OFX]).expect(201);

		expect(imported.body).toMatchObject({
			format: 'ofx',
			rowsAdded: 0,
			rowsAlreadyPresent: 25,
			rowsMatchedByDate: 25,
			rowsDoubtful: 0,
			accounts: [
				{id: frAccount.id, name: 'Main account', currency: 'EUR', created: false, removedWithImport: false},
			],
		} satisfies Partial<BankImportSummary>);
		expect(await fileConnection(owner)).toBeNull();

		expect((await drop(agent, [BLZ_MT940]).expect(201)).body).toMatchObject({
			format: 'mt940',
			rowsAdded: 1,
			rowsMatchedByDate: 1,
			accounts: [{id: deAccount.id, created: false}],
		});
		expect(await fileConnection(owner)).toBeNull();
		const unnamed = await drop(agent, [
			localAccountStatement(null, [debit('1.00', '2026-09-01', 'Example Shop')]),
		]).expect(201);
		const [importedFr] = (unnamed.body as BankImportSummary).accounts;
		await agent
			.patch(`/bank-connections/${(await fileConnection(owner))!.id}/accounts/${importedFr.id}`)
			.set('Origin', ORIGIN)
			.send({bankName: 'Example Bank FR'})
			.expect(200);

		const refused = await drop(agent, [BANK_CODE_OTHER_ROWS_OFX]).expect(409);
		expect(refused.body).toMatchObject({
			code: 'target_account_unconfirmed',
			accountQuestions: [
				{
					bank: 'Example Bank FR',
					currency: 'EUR',
					candidates: [frAccount, importedFr, frSavings, beAccount, deAccount, namelessSavings].map(
						({id}) => ({bankAccountId: id}),
					),
					newAccount: true,
				},
			],
		});
		expect(refused.body.accountQuestions[0].candidates[1]).toMatchObject({
			bankName: 'Example Bank FR',
			imported: true,
		});
		const apart = await drop(agent, [BANK_CODE_OTHER_ROWS_OFX])
			.field('accountChoices', JSON.stringify({'Example Bank FR:EUR': 'new'}))
			.expect(201);
		expect(apart.body).toMatchObject({
			rowsAdded: 6,
			accounts: [{name: '20041 01005 0500013M026', currency: 'EUR', created: true}],
		});
		expect((await drop(agent, [BANK_CODE_OTHER_ROWS_OFX]).expect(201)).body).toMatchObject({
			rowsAdded: 0,
			rowsAlreadyPresent: 6,
			accounts: [{id: apart.body.accounts[0].id, created: false}],
		});
		expect(await transactions.countBy({bankAccountId: frAccount.id})).toBe(25);
	});

	it('records an account two statements of a drop are sent to once', async () => {
		const {owner, agent} = await createOwner();
		const connection = await fixtures.createConnection(owner, {aspspName: 'Example Bank FR'});
		const account = await fixtures.createBankAccount(connection, {iban: 'FR1420041010050500013M02606'});

		const together = await drop(agent, [
			BANK_CODE_OTHER_ROWS_OFX,
			revolutStatement([['2026-10-27', '-7.00', 'EUR']]),
		])
			.field('accountChoices', JSON.stringify({'Example Bank FR:EUR': account.id, 'Revolut:EUR': account.id}))
			.expect(201);

		expect(together.body).toMatchObject({rowsAdded: 7, accounts: [{id: account.id, created: false}]});
		expect(together.body.accounts).toHaveLength(1);
		expect((await imports.findOneByOrFail({id: together.body.id})).bankAccountIds).toEqual([account.id]);
	});

	it.each([
		['before', '2026-10-05'],
		['after', '2026-10-27'],
	])(
		'records on an account without a bank the strongest bank of every statement a drop sends to it, with the named one %s the one stating a BIC',
		async (_order, namedDay) => {
			const {agent} = await createOwner();
			const first = await drop(agent, [
				localAccountStatement(null, [debit('1.00', '2026-10-01', 'Example Shop')]),
			]).expect(201);
			const [account] = (first.body as BankImportSummary).accounts;

			const together = await drop(agent, [
				revolutStatement([[namedDay, '-7.00', 'EUR']]),
				localAccountStatement('EXMPDEFF', [debit('2.00', '2026-10-20', 'Example Shop')]),
			])
				.field('accountChoices', JSON.stringify({'Revolut:EUR': account.id}))
				.expect(201);

			expect(together.body).toMatchObject({accounts: [{id: account.id, created: false}]});
			expect(await bankAccounts.findOneByOrFail({id: account.id})).toMatchObject({bankIdentity: 'name:revolut'});
		},
	);

	it("reads each imported account a few times per drop, however many of the owner's accounts its statements reach", async () => {
		const {agent} = await createOwner();
		const count = 24;
		const statement = Buffer.from(
			camt053(
				Array.from({length: count}, (_, index) => ({
					iban: exampleNlIban(index + 1),
					sequence: '1',
					entries: [
						{amount: '1.00', reference: `MANY-${index}`, bookingDate: '2026-03-05', info: 'Example Shop'},
					],
				})),
			),
		);
		const first = await countAccountReads(() => drop(agent, [statement]).expect(201));
		const again = await countAccountReads(() => drop(agent, [statement]).expect(201));

		expect(first.reply.body).toMatchObject({rowsAdded: count});
		expect(again.reply.body).toMatchObject({rowsAdded: 0});
		expect(first.reads).toBeLessThanOrEqual(4 * count);
		expect(again.reads).toBeLessThanOrEqual(4 * count);
	});

	it('lists an import that recorded an account twice with that account once', async () => {
		const {agent} = await createOwner();
		const imported = (await drop(agent, [STATEMENT_FILES[0]]).expect(201)).body as BankImportSummary;
		const [account] = imported.accounts;
		await imports.update(imported.id, {bankAccountIds: [account.id, account.id]});

		const listed = (await agent.get('/bank-imports').expect(200)).body as BankImportList;

		expect(listed.imports.find(({id}) => id === imported.id)?.accounts).toEqual([account]);
	});

	it("imports one account's rows once across CAMT.053, MT940 and TXT, dropped in either order or all at once", async () => {
		const camtFirst = await createOwner();
		expect((await drop(camtFirst.agent, CAMT_FILES).expect(201)).body).toMatchObject({
			format: 'camt053',
			rowsAdded: 8,
		});
		// apps/api/docs/file-import-formats.md, "Statement file formats": an ABN AMRO MT940 entry without an entry date is booked on the statement's date.
		for (const [file, format, dateFrom] of [
			[TXT_FILE, 'abnAmroTxt', '2026-03-01'],
			[MT940_FILE, 'mt940', '2026-03-02'],
		] as const) {
			const again = await drop(camtFirst.agent, [file]).expect(201);
			expect(again.body).toMatchObject({
				format,
				rowsParsed: 8,
				rowsAdded: 0,
				rowsAlreadyPresent: 8,
				rowsMatchedByBalance: 8,
				rowsDoubtful: 0,
				dateFrom,
				dateTo: '2026-03-05',
			});
		}
		const camtRows = await ownerRows(camtFirst.owner);
		expect(camtRows).toHaveLength(8);

		const txtFirst = await createOwner();
		expect((await drop(txtFirst.agent, [TXT_FILE]).expect(201)).body).toMatchObject({rowsAdded: 8});
		const camtAfter = await drop(txtFirst.agent, CAMT_FILES).expect(201);
		expect(camtAfter.body).toMatchObject({rowsAdded: 0, rowsAlreadyPresent: 8, rowsDoubtful: 0});
		expect(await ownerRows(txtFirst.owner)).toHaveLength(8);

		const allAtOnce = await createOwner();
		const mixed = await drop(allAtOnce.agent, [TXT_FILE, MT940_FILE, ...CAMT_FILES]).expect(201);
		expect(mixed.body).toMatchObject({
			format: 'mixed',
			filesCount: 6,
			rowsParsed: 24,
			rowsAdded: 8,
			rowsAlreadyPresent: 16,
			rowsDoubtful: 0,
		});
		expect((await ownerRows(allAtOnce.owner)).map(rowContent)).toEqual(camtRows.map(rowContent));
		const recordedBank = async (summary: {accounts: Array<{id: string}>}) =>
			(await bankAccounts.findOneByOrFail({id: summary.accounts[0].id})).bankIdentity;
		expect(await recordedBank(mixed.body as BankImportSummary)).toBe('name:abn amro');
		expect(await recordedBank(camtAfter.body as BankImportSummary)).toBe('name:abn amro');

		const otherNumbering = await createOwner();
		const camtImport = await drop(otherNumbering.agent, [CROSS_NUMBERING_CAMT]).expect(201);
		expect(camtImport.body).toMatchObject({rowsAdded: 10});
		const mt940Import = await drop(otherNumbering.agent, [CROSS_NUMBERING_MT940]).expect(201);
		expect(mt940Import.body).toMatchObject({
			rowsParsed: 10,
			rowsAdded: 0,
			rowsAlreadyPresent: 10,
			rowsDoubtful: 0,
			accounts: [{id: camtImport.body.accounts[0].id, created: false}],
		});
		const fileAccountId = camtImport.body.accounts[0].id as string;
		expect(
			await transactions.find({where: {bankAccountId: fileAccountId}, select: {statementNumbering: true}}),
		).toEqual(Array.from({length: 10}, () => ({statementNumbering: 'camt053'})));
		await otherNumbering.agent.delete(`/bank-imports/${mt940Import.body.id}`).set('Origin', ORIGIN).expect(204);
		expect(await transactions.countBy({bankAccountId: fileAccountId})).toBe(10);

		const changed = Buffer.from(
			CROSS_NUMBERING_CAMT.toString('utf8').replace('ING202610050002', 'ING202610059999'),
		);
		expect((await drop(otherNumbering.agent, [changed]).expect(201)).body).toMatchObject({
			rowsAdded: 0,
			rowsDoubtful: 1,
		});

		const unknownNumbering = await createOwner();
		const unknown = await drop(unknownNumbering.agent, [CROSS_NUMBERING_CAMT]).expect(201);
		await transactions.update({importId: unknown.body.id}, {statementNumbering: null});
		expect((await drop(unknownNumbering.agent, [CROSS_NUMBERING_MT940]).expect(201)).body).toMatchObject({
			rowsAdded: 0,
			rowsDoubtful: 10,
		});

		const sameReferences = await createOwner();
		await drop(sameReferences.agent, [
			Buffer.from(
				camt053([
					{
						iban: OTHER_EXAMPLE_IBAN,
						entries: [
							{amount: '10.00', bookingDate: '2026-06-01', reference: 'DE-REF-1', info: 'Example Shop'},
							{amount: '20.00', bookingDate: '2026-06-02', reference: 'DE-REF-2', info: 'Example Shop'},
						],
					},
				]),
			),
		]).expect(201);
		const sameReferencesMt940 = [
			':20:EXAMPLE-1',
			`:25:${OTHER_EXAMPLE_IBAN}`,
			':28C:1/1',
			':60F:C260601EUR100,00',
			':61:2606010601D10,00NTRFNONREF//DE-REF-1',
			':86:Example Shop',
			':61:2606020602D20,00NTRFNONREF//DE-REF-2',
			':86:Example Shop',
			':62F:C260602EUR70,00',
			'-',
			'',
		].join('\r\n');
		expect((await drop(sameReferences.agent, [Buffer.from(sameReferencesMt940)]).expect(201)).body).toMatchObject({
			rowsAdded: 0,
			rowsMatchedByReference: 2,
			rowsDoubtful: 0,
		});

		const byOtherId = await createOwner();
		const otherId = (file: Buffer) =>
			Buffer.from(
				file
					.toString('utf8')
					.replaceAll('<Id><IBAN>NL69INGB0123456789</IBAN></Id>', '<Id><Othr><Id>0123456789</Id></Othr></Id>')
					.replaceAll(':25:NL69INGB0123456789EUR', ':25:0123456789'),
			);
		expect((await drop(byOtherId.agent, [otherId(CROSS_NUMBERING_CAMT)]).expect(201)).body).toMatchObject({
			rowsAdded: 10,
			accounts: [{name: '0123456789'}],
		});
		expect((await drop(byOtherId.agent, [otherId(CROSS_NUMBERING_MT940)]).expect(201)).body).toMatchObject({
			rowsAdded: 0,
			rowsDoubtful: 10,
			accounts: [{created: false}],
		});
	});

	it('adds nothing from the MT940 or TXT export of a synced account that holds its rows as bank sync stores them', async () => {
		const {owner, agent} = await createOwner();
		const connection = await fixtures.createConnection(owner);
		const account = await fixtures.createBankAccount(connection, {iban: EXAMPLE_IBAN});
		await fixtures.createTransactions(
			account,
			MARCH_ROWS.map(({bookingDate, valueDate, amount, entryReference, balanceAfterAmount}) => ({
				bookingDate,
				valueDate,
				amount,
				creditDebitIndicator: amount.startsWith('-') ? 'DBIT' : 'CRDT',
				entryReference,
				balanceAfterAmount,
				balanceAfterCurrency: 'EUR',
			})),
		);

		for (const file of [MT940_FILE, TXT_FILE]) {
			const response = await drop(agent, [file]).expect(201);

			expect(response.body).toMatchObject({
				rowsAdded: 0,
				rowsMatchedByBalance: 8,
				rowsDoubtful: 0,
				accounts: [{id: account.id, created: false}],
			});
		}
		expect(await transactions.countBy({bankAccountId: account.id})).toBe(8);
	});

	it('imports a Revolut statement into the synced Revolut account of its currency, and into Revolut accounts of their own otherwise', async () => {
		const {owner, agent} = await createOwner();
		const connection = await fixtures.createConnection(owner, {aspspName: ' revolut '});
		const synced = await fixtures.createBankAccount(connection, {currency: 'EUR'});
		await fixtures.createTransactions(
			synced,
			[
				['2026-03-01', '200.00'],
				['2026-03-01', '-4.50'],
				['2026-03-01', '-4.50'],
				['2026-03-02', '-50.00'],
			].map(([bookingDate, amount]) => ({
				bookingDate,
				amount,
				creditDebitIndicator: amount.startsWith('-') ? 'DBIT' : 'CRDT',
			})),
		);

		const response = await drop(agent, [REVOLUT_CSV]).expect(201);

		expect(response.body).toMatchObject({
			format: 'revolutCsv',
			rowsParsed: 9,
			rowsAdded: 5,
			rowsAlreadyPresent: 4,
			rowsMatchedByDate: 4,
			rowsDoubtful: 0,
			accounts: [
				{id: synced.id, name: 'Main account', currency: 'EUR', created: false},
				{id: expect.any(String), name: 'Revolut RON', currency: 'RON', created: true},
			],
		});
		expect(await imports.findOneByOrFail({id: response.body.id})).toMatchObject({bankConnectionId: connection.id});
		const added = await transactions.find({where: {bankAccountId: synced.id, importId: response.body.id}});
		expect(added.map(({amount}) => amount).sort()).toEqual(['-20.00000000', '-7.99000000', '25.00000000']);
		const ron = await bankAccounts.findOneOrFail({
			where: {id: response.body.accounts[1].id},
			relations: {bankConnection: true},
		});
		expect(ron).toMatchObject({providerAccountId: 'file-bank:Revolut:RON', iban: null});
		expect(ron.bankConnection.provider).toBe('file');
		expect(await transactions.countBy({bankAccountId: ron.id})).toBe(2);

		const other = await createOwner();
		const csv = await drop(other.agent, [REVOLUT_CSV]).expect(201);
		expect(csv.body).toMatchObject({
			rowsAdded: 9,
			accounts: [
				{name: 'Revolut EUR', currency: 'EUR', created: true},
				{name: 'Revolut RON', currency: 'RON', created: true},
			],
		});
		const accountIds = (csv.body as BankImportSummary).accounts.map(({id}) => id);
		expect((await bankAccounts.findBy({id: In(accountIds)})).map(({bankIdentity}) => bankIdentity)).toEqual([
			'name:revolut',
			'name:revolut',
		]);
		const exchange = await transactions.find({
			where: {bankAccountId: In(accountIds), description: 'Exchanged to RON'},
			order: {currency: 'ASC'},
		});
		expect(exchange.map(({currency, financialEventType}) => [currency, financialEventType])).toEqual([
			['EUR', BANK_TRANSACTION_FINANCIAL_EVENT_TYPES.CURRENCY_EXCHANGE],
			['RON', BANK_TRANSACTION_FINANCIAL_EVENT_TYPES.CURRENCY_EXCHANGE],
		]);
		expect(exchange[0].currencyExchangeCounterpartId).toBe(exchange[1].id);
		const xlsx = await drop(other.agent, [REVOLUT_XLSX]).expect(201);
		expect(xlsx.body).toMatchObject({
			format: 'revolutXlsx',
			rowsParsed: 9,
			rowsAdded: 0,
			rowsAlreadyPresent: 9,
			rowsDoubtful: 0,
			accounts: csv.body.accounts.map(({id}: BankImportSummary['accounts'][number]) => ({id, created: false})),
		});
	});

	it("refuses a statement whose BIC is another bank's than its local account number's account records, and imports one stating no BIC there", async () => {
		const {owner, agent} = await createOwner();
		const first = await drop(agent, [
			localAccountStatement('EXMPDEFF', [debit('5.00', '2026-10-20', 'Example Shop')]),
		]).expect(201);
		const [account] = (first.body as BankImportSummary).accounts;

		const refused = await drop(agent, [
			localAccountStatement(null, [debit('5.00', '2026-10-22', 'Example Shop')]),
			localAccountStatement('EXMPNL2A', [debit('5.00', '2026-10-22', 'Example Shop')]),
		]).expect(422);

		expect(refused.body).toMatchObject({code: 'account_bank_conflict', file: 2});
		expect(await bankAccounts.findOneByOrFail({id: account.id})).toMatchObject({bankIdentity: 'bic:EXMPDEFF'});
		expect(await transactions.countBy({bankAccountId: account.id})).toBe(1);
		expect(await imports.countBy({accountId: owner.id})).toBe(1);

		const older = await drop(agent, [
			localAccountStatement('EXMPNL2A', [debit('3.00', '2026-10-01', 'Example Shop')]),
			localAccountStatement('EXMPDEFF', [debit('4.00', '2026-10-25', 'Example Shop')]),
		]).expect(422);
		expect(older.body).toMatchObject({code: 'account_bank_conflict', file: 1});

		const unnamed = await drop(agent, [
			localAccountStatement(null, [debit('7.00', '2026-11-20', 'Example Shop')]),
		]).expect(201);
		expect(unnamed.body).toMatchObject({rowsAdded: 1, accounts: [{id: account.id, created: false}]});
		expect(await bankAccounts.findOneByOrFail({id: account.id})).toMatchObject({bankIdentity: 'bic:EXMPDEFF'});
	});

	it('keeps the bank an account made from files first takes while it has rows, whatever later imports give or remove', async () => {
		const {agent} = await createOwner();
		const first = await drop(agent, [
			localAccountStatement(null, [debit('1.00', '2026-09-01', 'Example Shop')]),
		]).expect(201);
		const [account] = (first.body as BankImportSummary).accounts;
		const mistaken = await drop(agent, [
			localAccountStatement('EXMPNL2A', [debit('2.00', '2026-09-10', 'Example Shop')]),
		]).expect(201);
		expect(await bankAccounts.findOneByOrFail({id: account.id})).toMatchObject({bankIdentity: 'bic:EXMPNL2A'});

		await removeImport(agent, mistaken.body.id);

		expect(await bankAccounts.findOneByOrFail({id: account.id})).toMatchObject({bankIdentity: 'bic:EXMPNL2A'});
		const other = await drop(agent, [
			localAccountStatement('EXMPDEFF', [debit('3.00', '2026-09-20', 'Example Shop')]),
		]).expect(422);
		expect(other.body).toMatchObject({code: 'account_bank_conflict', file: 1});

		await drop(agent, [revolutStatement([['2026-10-27', '-7.00', 'EUR']])])
			.field('accountChoices', JSON.stringify({'Revolut:EUR': account.id}))
			.expect(201);
		expect(await bankAccounts.findOneByOrFail({id: account.id})).toMatchObject({bankIdentity: 'bic:EXMPNL2A'});
		const hidden = await drop(agent, [
			localAccountStatement('EXMPBEBB', [debit('8.00', '2026-10-28', 'Example Shop')]),
		]).expect(422);
		expect(hidden.body).toMatchObject({code: 'account_bank_conflict', file: 1});
		expect(await transactions.countBy({bankAccountId: account.id})).toBe(2);
	});

	it('forgets the bank of an account made from files with its account when removing an import leaves it no rows', async () => {
		const {owner, agent} = await createOwner();
		const mistaken = await drop(agent, [
			localAccountStatement('EXMPNL2A', [debit('2.00', '2026-09-10', 'Example Shop')]),
		]).expect(201);

		await removeImport(agent, mistaken.body.id);

		expect(await bankAccounts.countBy({bankConnection: {accountId: owner.id}})).toBe(0);
		const next = await drop(agent, [
			localAccountStatement('EXMPDEFF', [debit('3.00', '2026-09-20', 'Example Shop')]),
		]).expect(201);
		const [account] = (next.body as BankImportSummary).accounts;
		expect(await bankAccounts.findOneByOrFail({id: account.id})).toMatchObject({bankIdentity: 'bic:EXMPDEFF'});
	});

	it('keeps the bank of an account made from files when the import that gave it goes with a removed bank connection', async () => {
		const {owner, agent} = await createOwner();
		const synced = await fixtures.createConnection(owner, {nextSyncAt: new Date('2030-01-01T00:00:00.000Z')});
		const syncedAccount = await fixtures.createBankAccount(synced, {iban: EXAMPLE_IBAN});
		const mixed = await drop(agent, [
			Buffer.from(camt053([{entries: [{amount: '4.00', reference: 'SYNCED-1', bookingDate: '2026-10-15'}]}])),
			localAccountStatement('EXMPDEFF', [debit('2.00', '2026-10-15', 'Example Shop')]),
		]).expect(201);
		const local = (mixed.body as BankImportSummary).accounts.find(({id}) => id !== syncedAccount.id)!;
		expect(await bankAccounts.findOneByOrFail({id: local.id})).toMatchObject({bankIdentity: 'bic:EXMPDEFF'});

		await agent.delete(`/bank-connections/${synced.id}`).send({confirmation: 'DELETE'}).expect(204);

		expect(await imports.countBy({id: mixed.body.id})).toBe(0);
		expect(await transactions.countBy({bankAccountId: local.id})).toBe(1);
		const unnamed = await drop(agent, [
			localAccountStatement(null, [debit('3.00', '2026-10-20', 'Example Shop')]),
		]).expect(201);
		expect(await bankAccounts.findOneByOrFail({id: local.id})).toMatchObject({bankIdentity: 'bic:EXMPDEFF'});
		await removeImport(agent, unnamed.body.id);

		expect(await bankAccounts.findOneByOrFail({id: local.id})).toMatchObject({bankIdentity: 'bic:EXMPDEFF'});
		const other = await drop(agent, [
			localAccountStatement('EXMPBEBB', [debit('4.00', '2026-10-25', 'Example Shop')]),
		]).expect(422);
		expect(other.body).toMatchObject({code: 'account_bank_conflict', file: 1});
	});

	it('refuses a drop whose statements give one local account number two banks, even as copies of one statement', async () => {
		const {owner, agent} = await createOwner();
		const fee = () => [debit('5.00', '2026-10-20', 'Monthly fee')];

		const fresh = await drop(agent, [
			localAccountStatement('EXMPDEFF', fee()),
			localAccountStatement('EXMPNL2A', fee()),
		]).expect(422);
		expect(fresh.body).toMatchObject({code: 'account_bank_conflict', file: 2});
		expect(await bankAccounts.countBy({bankConnection: {accountId: owner.id}})).toBe(0);

		const first = await drop(agent, [
			localAccountStatement(null, [debit('9.00', '2026-09-20', 'Monthly fee')]),
		]).expect(201);
		const [account] = (first.body as BankImportSummary).accounts;
		const refused = await drop(agent, [
			localAccountStatement('EXMPDEFF', fee()),
			localAccountStatement('EXMPNL2A', fee()),
		]).expect(422);

		expect(refused.body).toMatchObject({code: 'account_bank_conflict', file: 2});
		expect(await bankAccounts.findOneByOrFail({id: account.id})).toMatchObject({bankIdentity: null});
		expect(await transactions.countBy({bankAccountId: account.id})).toBe(1);
	});

	it('refuses a drop whose statements for different account numbers give the account chosen for them two banks', async () => {
		const {owner, agent} = await createOwner();
		const connection = await fixtures.createConnection(owner, {aspspName: 'Example Bank DE'});
		await fixtures.createBankAccount(connection, {iban: 'DE89370400440532013000'});
		const first = await drop(agent, [
			localAccountStatement(null, [debit('9.00', '2026-09-20', 'Example Shop')]),
		]).expect(201);
		const [account] = (first.body as BankImportSummary).accounts;
		const bankCodeStatement = Buffer.from(
			camt053([
				{
					otherId: '37040044/0532013000',
					servicerBic: 'EXMPNL2A',
					entries: [debit('6.00', '2026-10-21', 'Example Shop')],
				},
			]),
		);
		const files = [
			localAccountStatement('EXMPDEFF', [debit('5.00', '2026-10-20', 'Example Shop')]),
			bankCodeStatement,
		];
		const choices = JSON.stringify({'Example Bank DE:EUR': account.id});

		const preview = agent.post('/bank-imports/preview').set('Origin', ORIGIN).field('accountChoices', choices);
		for (const [index, file] of files.entries()) preview.attach('files', file, `upload-${index}.bin`);
		expect((await preview.expect(422)).body).toMatchObject({code: 'account_bank_conflict', file: 2});
		const refused = await drop(agent, files).field('accountChoices', choices).expect(422);

		expect(refused.body).toMatchObject({code: 'account_bank_conflict', file: 2});
		expect(await bankAccounts.findOneByOrFail({id: account.id})).toMatchObject({bankIdentity: null});
		expect(await transactions.countBy({bankAccountId: account.id})).toBe(1);
		expect(await imports.countBy({accountId: owner.id})).toBe(1);
	});

	it("imports a statement once, into one account, whether or not each copy states its bank's BIC or its branch", async () => {
		const {agent} = await createOwner();
		const copy = (servicerBic: string | null) =>
			localAccountStatement(
				servicerBic,
				[
					debit('10.00', '2026-10-20', 'Example Shop'),
					{amount: '10.00', indicator: 'CRDT', bookingDate: '2026-10-20', info: 'Example Refund'},
				],
				{opening: '100.00', closing: '100.00'},
			);
		const first = await drop(agent, [copy(null)]).expect(201);
		const [account] = (first.body as BankImportSummary).accounts;
		expect(first.body).toMatchObject({rowsAdded: 2});
		expect(await bankAccounts.findOneByOrFail({id: account.id})).toMatchObject({bankIdentity: null});

		const again = await drop(agent, [copy('EXMPDEFF'), copy('EXMPDEFFXXX'), copy(null)]).expect(201);

		expect(again.body).toMatchObject({rowsAdded: 0, accounts: [{id: account.id, created: false}]});
		expect(await bankAccounts.findOneByOrFail({id: account.id})).toMatchObject({bankIdentity: 'bic:EXMPDEFF'});
		expect(await transactions.countBy({bankAccountId: account.id})).toBe(2);
	});

	it("pairs an exchange between an account kept from a removed Revolut connection and a Revolut statement's account", async () => {
		const {owner, agent} = await createOwner();
		const connection = await fixtures.createConnection(owner, {aspspName: 'Revolut', aspspCountry: 'LT'});
		const usd = await fixtures.createBankAccount(connection, {currency: 'USD'});
		const credit = await fixtures.createTransaction(usd, {
			amount: '8.00',
			currency: 'USD',
			creditDebitIndicator: 'CRDT',
			bookingDate: '2026-10-27',
			description: 'Exchanged to USD',
		});
		await agent.delete(`/bank-connections/${connection.id}`).send({keepAccounts: true}).expect(204);
		expect(await bankAccounts.findOneByOrFail({id: usd.id})).toMatchObject({bankIdentity: 'name:revolut'});

		const statement = Buffer.from(
			[
				REVOLUT_HEADER,
				'Exchange,Current,2026-10-27 10:00:00,2026-10-27 10:00:00,Exchanged to USD,-7.00,0,EUR,COMPLETED,993.00',
				'',
			].join('\r\n'),
		);
		const response = await drop(agent, [statement]).expect(201);

		const [eur] = (response.body as BankImportSummary).accounts;
		expect(await bankAccounts.findOneByOrFail({id: eur.id})).toMatchObject({bankIdentity: 'name:revolut'});
		const debit = await transactions.findOneByOrFail({bankAccountId: eur.id});
		expect(await transactions.findOneByOrFail({id: debit.id})).toMatchObject({
			financialEventType: BANK_TRANSACTION_FINANCIAL_EVENT_TYPES.CURRENCY_EXCHANGE,
			currencyExchangeCounterpartId: credit.id,
		});
		expect(await transactions.findOneByOrFail({id: credit.id})).toMatchObject({
			financialEventType: BANK_TRANSACTION_FINANCIAL_EVENT_TYPES.CURRENCY_EXCHANGE,
			currencyExchangeCounterpartId: debit.id,
		});
	});

	it("names each account's bank, takes the bank an owner sets for an imported account wherever its bank counts, and refuses one for a synced account", async () => {
		const {owner, agent} = await createOwner();
		const connection = await fixtures.createConnection(owner, {aspspName: ' Example  Bank ', aspspCountry: 'NL'});
		const syncedAccount = await fixtures.createBankAccount(connection, {iban: OTHER_EXAMPLE_IBAN});
		const revolut = await fixtures.createConnection(owner, {aspspName: 'Revolut', aspspCountry: 'LT'});
		const usd = await fixtures.createBankAccount(revolut, {currency: 'USD'});
		const credit = await fixtures.createTransaction(usd, {
			amount: '8.00',
			currency: 'USD',
			creditDebitIndicator: 'CRDT',
			bookingDate: '2026-10-27',
			description: 'Exchanged to USD',
		});
		await agent.delete(`/bank-connections/${revolut.id}`).send({keepAccounts: true}).expect(204);
		const unnamed = await drop(agent, [
			localAccountStatement(null, [debit('7.00', '2026-10-27', 'Exchanged to USD')]),
		]).expect(201);
		const [eur] = (unnamed.body as BankImportSummary).accounts;
		const named = await drop(agent, [revolutStatement([['2026-10-20', '-3.00', 'GBP']])]).expect(201);
		const [gbp] = (named.body as BankImportSummary).accounts;

		expect(await accountReply(agent, syncedAccount.id)).toMatchObject({bankName: 'Example Bank'});
		expect(await accountReply(agent, usd.id)).toMatchObject({bankName: 'Revolut'});
		expect(await accountReply(agent, gbp.id)).toMatchObject({bankName: 'Revolut'});
		expect(await accountReply(agent, eur.id)).toMatchObject({bankName: null});
		const leg = await transactions.findOneByOrFail({bankAccountId: eur.id});
		expect(leg).toMatchObject({financialEventType: null});
		const listedBanks = async () => {
			const page = (await agent.get('/bank-transactions').expect(200)).body as BankTransactionsResponse;
			return page.transactions.map(({bankAccountId, bankName, currencyExchangeCounterpart}) => ({
				bankAccountId,
				bankName,
				counterpartBank: currencyExchangeCounterpart?.bankName ?? null,
			}));
		};
		expect(await listedBanks()).toEqual(
			expect.arrayContaining([
				{bankAccountId: eur.id, bankName: 'Unknown bank', counterpartBank: null},
				{bankAccountId: gbp.id, bankName: 'Revolut', counterpartBank: null},
			]),
		);

		const files = (await fileConnection(owner))!;
		const setBank = (bankAccountId: string, bankName: unknown, connectionId = files.id) =>
			agent
				.patch(`/bank-connections/${connectionId}/accounts/${bankAccountId}`)
				.set('Origin', ORIGIN)
				.send({bankName});
		const reply = await setBank(eur.id, '  revolut ').expect(200);

		expect(reply.body).toMatchObject({id: eur.id, bankName: 'revolut'});
		expect(await bankAccounts.findOneByOrFail({id: eur.id})).toMatchObject({bankIdentity: 'name:revolut'});
		expect(await transactions.findOneByOrFail({id: leg.id})).toMatchObject({
			financialEventType: BANK_TRANSACTION_FINANCIAL_EVENT_TYPES.CURRENCY_EXCHANGE,
			currencyExchangeCounterpartId: credit.id,
		});
		const later = await drop(agent, [revolutStatement([['2026-10-29', '-2.00', 'EUR']])]).expect(201);
		expect(later.body).toMatchObject({rowsAdded: 1, accounts: [{id: eur.id, created: false}]});
		expect(await listedBanks()).toEqual(
			expect.arrayContaining([
				{bankAccountId: eur.id, bankName: 'revolut', counterpartBank: 'Revolut'},
				{bankAccountId: usd.id, bankName: 'Revolut', counterpartBank: 'revolut'},
			]),
		);

		await setBank(gbp.id, 'Revolut Business').expect(200);
		const afterRename = await drop(agent, [revolutStatement([['2026-10-30', '-4.00', 'GBP']])]).expect(201);
		const [renamedAway] = (afterRename.body as BankImportSummary).accounts;
		expect(renamedAway).toMatchObject({created: true});
		expect(renamedAway.id).not.toBe(gbp.id);
		expect(await listedBanks()).toEqual(
			expect.arrayContaining([
				{bankAccountId: gbp.id, bankName: 'Revolut Business', counterpartBank: null},
				{bankAccountId: renamedAway.id, bankName: 'Revolut', counterpartBank: null},
			]),
		);

		const [unrecorded, bicOnly] = await fixtures.createBankAccounts(files, [
			{providerAccountId: 'file-bank:Revolut:SEK', identificationHash: 'file:unrecorded', currency: 'SEK'},
			{
				providerAccountId: 'file-bank:Revolut:CHF',
				identificationHash: 'file:bic-only',
				currency: 'CHF',
				bankIdentity: bicBankIdentity('EXMPDEFF'),
			},
		]);
		const intoUnrecorded = await drop(agent, [revolutStatement([['2026-10-20', '-5.00', 'SEK']])]).expect(201);
		expect(intoUnrecorded.body).toMatchObject({rowsAdded: 1, accounts: [{id: unrecorded.id, created: false}]});
		const chfStatement = revolutStatement([['2026-10-22', '-7.00', 'CHF']]);
		const intoBicOnly = await drop(agent, [chfStatement]).expect(201);
		expect(intoBicOnly.body).toMatchObject({rowsAdded: 1, accounts: [{id: bicOnly.id, created: false}]});
		expect((await drop(agent, [chfStatement]).expect(201)).body).toMatchObject({
			rowsAdded: 0,
			rowsAlreadyPresent: 1,
			accounts: [{id: bicOnly.id, created: false}],
		});
		expect(await accountReply(agent, bicOnly.id)).toMatchObject({bankName: 'Revolut'});
		expect(await listedBanks()).toEqual(
			expect.arrayContaining([
				{bankAccountId: unrecorded.id, bankName: 'Revolut', counterpartBank: null},
				{bankAccountId: bicOnly.id, bankName: 'Revolut', counterpartBank: null},
			]),
		);

		await setBank(eur.id, '   ').expect(400);
		await setBank(eur.id, 'x'.repeat(101)).expect(400);
		await setBank(syncedAccount.id, 'Revolut', connection.id).expect(409, refusal(409, 'bank_from_connection'));
		expect(await accountReply(agent, eur.id)).toMatchObject({bankName: 'revolut'});
		expect(await accountReply(agent, syncedAccount.id)).toMatchObject({bankName: 'Example Bank'});
	});

	it('lists a Revolut day whose two rows cancel out newest first, as Revolut lists its rows oldest first', async () => {
		const {agent} = await createOwner();
		const file = readFileSync(join(FIXTURES, 'revolut-one-day-cancelling-synthetic.csv'));

		const response = await drop(agent, [file]).expect(201);

		expect(response.body).toMatchObject({format: 'revolutCsv', rowsAdded: 2});
		expect(await listed(agent, 'amount')).toEqual(['-10.00000000', '10.00000000']);
	});

	it("imports a bank CSV export and an OFX statement, recording the format, the layout and the picked bank of each, and a miss for a verified bank's file another reader read", async () => {
		const {owner, agent} = await createOwner();

		const csv = await drop(agent, [RABOBANK_CSV], {bankId: 'rabobank'}).expect(201);

		expect(csv.body).toMatchObject({
			bankId: 'rabobank',
			format: 'csv',
			layout: 'rabobank-nl',
			rowsParsed: 5,
			rowsAdded: 5,
			dateFrom: '2026-03-02',
			dateTo: '2026-03-05',
			accounts: [
				{name: 'NL38 RABO 0300 0000 01', currency: 'EUR', created: true},
				{name: 'NL11 RABO 0300 0000 02', currency: 'EUR', created: true},
			],
			accountsWithoutBalance: [],
		});
		expect(await imports.findOneByOrFail({id: csv.body.id})).toMatchObject({
			bankId: 'rabobank',
			format: 'csv',
			layout: 'rabobank-nl',
		});
		const [current, savings] = await bankAccounts.find({
			where: {id: In(csv.body.accounts.map(({id}: {id: string}) => id))},
			order: {iban: 'DESC'},
		});
		expect([current.iban, current.currentBalanceAmount]).toEqual(['NL38RABO0300000001', '3197.51000000']);
		expect([savings.iban, savings.currentBalanceAmount]).toEqual(['NL11RABO0300000002', '5250.00000000']);
		expect(
			(await transactions.find({where: {bankAccountId: current.id}, order: {bookingDate: 'ASC'}})).map(
				({amount, balanceAfterAmount, entryReference, counterpartyName}) => [
					amount,
					balanceAfterAmount,
					entryReference,
					counterpartyName,
				],
			),
		).toEqual([
			['-12.50000000', '987.50000000', null, 'Example Cafe'],
			['-250.00000000', '737.50000000', null, 'Test Persoon'],
			['2500.00000000', '3237.50000000', null, 'Example Employer BV'],
			['-39.99000000', '3197.51000000', null, 'Voorbeeld Café'],
		]);
		const again = await drop(agent, [RABOBANK_CSV], {bankId: 'boursobank'}).expect(201);
		expect(again.body).toMatchObject({
			bankId: 'boursobank',
			format: 'csv',
			layout: 'rabobank-nl',
			rowsAdded: 0,
			rowsAlreadyPresent: 5,
		});
		const currentRows = await transactions.countBy({bankAccountId: current.id});
		const card = await drop(agent, [readFileSync(join(FIXTURES, 'rabobank-creditcard-synthetic.csv'))], {
			bankId: 'rabobank',
		}).expect(201);
		expect(card.body).toMatchObject({
			layout: 'rabobank-creditcard',
			rowsAdded: 7,
			accounts: [{name: 'Rabobank EUR', currency: 'EUR', created: true}],
		});
		expect(await bankAccounts.findOneByOrFail({id: card.body.accounts[0].id})).toMatchObject({
			providerAccountId: 'file-bank:Rabobank:EUR',
			iban: null,
		});
		expect(await transactions.countBy({bankAccountId: current.id})).toBe(currentRows);

		const bunqDutch = readFileSync(join(FIXTURES, 'bunq-nl-synthetic.csv'));
		const bunqEnglish = Buffer.from(
			bunqDutch
				.toString('utf8')
				.replace(
					'"Datum","Bedrag","Rekening","Tegenrekening","Naam","Omschrijving"',
					'"Date","Amount","Account","Counterparty","Name","Description"',
				),
		);
		const bunq = await drop(agent, [bunqDutch, bunqEnglish], {bankId: OTHER_BANK_ID}).expect(201);
		expect(bunq.body).toMatchObject({
			bankId: OTHER_BANK_ID,
			format: 'mixed',
			layout: null,
			rowsParsed: 6,
			rowsAdded: 3,
			rowsAlreadyPresent: 3,
		});

		const ofx = await drop(agent, [OFX_FILE], {bankId: 'ing-nl'}).expect(201);

		expect(ofx.body).toMatchObject({
			bankId: 'ing-nl',
			format: 'ofx',
			layout: null,
			rowsParsed: 3,
			rowsAdded: 3,
			accounts: [{name: 'NL91 ABNA 0417 1643 00', currency: 'EUR', created: true}],
			accountsWithoutBalance: [],
		});
		expect(await imports.findOneByOrFail({id: ofx.body.id})).toMatchObject({format: 'ofx', layout: null});
		expect(await balanceFields(ofx.body.accounts[0].id)).toEqual({
			currentBalanceAmount: '1234.56000000',
			currentBalanceType: 'CLBD',
			balanceUpdatedAt: new Date('2026-03-05T00:00:00.000Z'),
		});
		expect(
			(
				await transactions.find({where: {bankAccountId: ofx.body.accounts[0].id}, order: {bookingDate: 'ASC'}})
			).map(({amount, entryReference, counterpartyName}) => [amount, entryReference, counterpartyName]),
		).toEqual([
			['-12.50000000', 'EX-OFX-0001', 'Café Voorbeeld'],
			['150.00000000', 'EX-OFX-0002', 'Test Persoon'],
			['-3.77000000', 'EX-OFX-0003', null],
		]);
		expect(await imports.countBy({accountId: owner.id})).toBe(5);
		expect(await missesOf(owner)).toEqual([{bankId: 'ing-nl', outcome: 'other_reader', refusalCode: null}]);
		const miss = await misses.findOneByOrFail({accountId: owner.id});
		expect(miss.createdAt.getTime()).toBeGreaterThan(Date.now() - 60_000);
	});

	async function createSyncedRevolutAccount(owner: Account, currency = 'EUR') {
		const connection = await fixtures.createConnection(owner, {aspspName: 'Revolut'});
		const account = await fixtures.createBankAccount(connection, {currency});
		await fixtures.createTransactions(
			account,
			SYNCED_REVOLUT_ROWS.map(([bookingDate, amount]) => ({
				bookingDate,
				valueDate: bookingDate,
				amount,
				currency,
			})),
		);
		return {connection, account};
	}

	it('refuses a statement that names no account when it overlaps the synced account of its bank without one stored row, and imports it where the owner chooses', async () => {
		const {owner, agent} = await createOwner();
		const other = await createOwner();
		await drop(agent, [STATEMENT_FILES[0]]).expect(201);
		const fileAccount = await bankAccounts.findOneByOrFail({
			bankConnection: {accountId: owner.id, provider: 'file'},
		});
		const {connection, account: synced} = await createSyncedRevolutAccount(owner);
		await bankAccounts.update(
			{id: synced.id},
			{details: 'Example details', alias: 'Example spending', cashAccountType: 'CACC', maskedIdentifier: '*4300'},
		);
		await fixtures.createBankAccount(connection, {name: 'Example closed EUR', currency: 'EUR', isActive: false});
		const dollarAccount = await fixtures.createBankAccount(await fixtures.createConnection(owner), {
			currency: 'USD',
		});
		const othersAccount = await fixtures.createBankAccount(await fixtures.createConnection(other.owner));
		const statement = revolutStatement([
			...UNSTORED_EUR_ROWS,
			['2026-03-20', '-3.60', 'EUR'],
			['2026-03-02', '-9.00', 'GBP'],
		]);
		const storedBefore = await ownerRows(owner);
		const accountsBefore = await bankAccounts.countBy({bankConnection: {accountId: owner.id}});

		const refused = await drop(agent, [statement]).expect(409);

		expect(refused.body).toEqual({
			statusCode: 409,
			message: expect.any(String),
			code: 'target_account_unconfirmed',
			file: null,
			accountQuestions: [
				{
					bank: 'Revolut',
					currency: 'EUR',
					candidates: [
						{
							bankAccountId: synced.id,
							name: 'Main account',
							details: 'Example details',
							alias: 'Example spending',
							cashAccountType: 'CACC',
							maskedIdentifier: '*4300',
							currency: 'EUR',
							bankName: 'Revolut',
							imported: false,
						},
						{
							bankAccountId: fileAccount.id,
							name: 'NL91 ABNA 0417 1643 00',
							details: null,
							alias: null,
							cashAccountType: null,
							maskedIdentifier: null,
							currency: 'EUR',
							bankName: 'Unknown bank',
							imported: true,
						},
					],
					newAccount: true,
					layoutPreview: null,
				},
			],
		});
		const expectNothingWritten = async () => {
			expect(await imports.countBy({accountId: owner.id})).toBe(1);
			expect(await ownerRows(owner)).toEqual(storedBefore);
			expect(await bankAccounts.countBy({bankConnection: {accountId: owner.id}})).toBe(accountsBefore);
		};
		await expectNothingWritten();

		for (const [files, choices] of [
			[[statement], 'Revolut:EUR'],
			[[statement], '["Revolut:EUR"]'],
			[[statement], '{"Revolut:USD": "new"}'],
			[[statement], JSON.stringify({'Revolut:EUR': 'other'})],
			[[statement], JSON.stringify({'Revolut:EUR': othersAccount.id})],
			[[statement], JSON.stringify({'Revolut:EUR': dollarAccount.id})],
			[[STATEMENT_FILES[2]], JSON.stringify({'Revolut:EUR': 'new'})],
		] as const) {
			const mismatch = await drop(agent, [...files])
				.field('accountChoices', choices)
				.expect(422);
			expect(mismatch.body).toMatchObject({code: 'target_account_mismatch', file: null});
		}
		const combined = await drop(agent, [statement])
			.field('bankAccountId', synced.id)
			.field('accountChoices', JSON.stringify({'Revolut:EUR': synced.id}))
			.expect(400);
		expect(combined.body).toEqual(
			invalidRequest('accountChoices', 'Send bankAccountId or accountChoices, not both.'),
		);
		const corrected = await drop(agent, [statement]).field('mapping', '{}').expect(400);
		expect(corrected.body).toEqual(invalidRequest('mapping', 'Unexpected field.'));
		await expectNothingWritten();

		const syncedRowsBefore = await transactions.find({where: {bankAccountId: synced.id}, order: {id: 'ASC'}});

		const chosen = await drop(agent, [statement])
			.field('accountChoices', JSON.stringify({'Revolut:EUR': fileAccount.id}))
			.expect(201);

		expect(chosen.body).toMatchObject({
			rowsParsed: 7,
			rowsAdded: 7,
			accounts: [
				{id: fileAccount.id, name: 'NL91 ABNA 0417 1643 00', currency: 'EUR', created: false},
				{name: 'Revolut GBP', currency: 'GBP', created: true},
			],
		});
		expect(await transactions.countBy({bankAccountId: fileAccount.id, importId: chosen.body.id})).toBe(6);
		expect(await transactions.find({where: {bankAccountId: synced.id}, order: {id: 'ASC'}})).toEqual(
			syncedRowsBefore,
		);
		expect(await transactions.countBy({bankAccountId: othersAccount.id})).toBe(0);
	});

	it('refuses a statement that names no account when only a coincidental few of its rows within the dates the synced account holds are stored there, also when bank sync has stopped reporting that account', async () => {
		const {owner, agent} = await createOwner();
		const {account: synced} = await createSyncedRevolutAccount(owner);
		await bankAccounts.update({id: synced.id}, {isActive: false});
		const storedBefore = await ownerRows(owner);

		const refused = await drop(agent, [
			revolutStatement([...UNSTORED_EUR_ROWS, ['2026-03-04', '-41.00', 'EUR']]),
		]).expect(409);

		expect(refused.body).toMatchObject({
			code: 'target_account_unconfirmed',
			accountQuestions: [{bank: 'Revolut', currency: 'EUR', candidates: [{bankAccountId: synced.id}]}],
		});
		expect(await imports.countBy({accountId: owner.id})).toBe(0);
		expect(await ownerRows(owner)).toEqual(storedBefore);
		expect(await fileConnection(owner)).toBeNull();
	});

	it.each<{name: string; rows: readonly RevolutRow[]; added: number}>([
		{
			name: 'at least half of its rows within the dates the account holds are stored there',
			rows: [
				...SYNCED_REVOLUT_ROWS.slice(0, 3).map(([day, amount]) => [day, amount, 'EUR'] as const),
				...UNSTORED_EUR_ROWS.slice(0, 3),
			],
			added: 3,
		},
		{
			name: 'it lies entirely after the dates the account holds',
			rows: UNSTORED_EUR_ROWS.map(([day, amount, currency]) => [day.replace('-03-0', '-03-2'), amount, currency]),
			added: 5,
		},
		{
			name: 'fewer than 5 of its rows fall within the dates the account holds',
			rows: [...UNSTORED_EUR_ROWS.slice(0, 4), ['2026-03-11', '-3.50', 'EUR']],
			added: 5,
		},
	])(
		'imports a statement that names no account into the synced account of its bank when $name',
		async ({rows, added}) => {
			const {owner, agent} = await createOwner();
			const {account: synced} = await createSyncedRevolutAccount(owner);

			const response = await drop(agent, [revolutStatement(rows)]).expect(201);

			expect(response.body).toMatchObject({rowsAdded: added, accounts: [{id: synced.id, created: false}]});
			expect(await transactions.countBy({bankAccountId: synced.id, importId: response.body.id})).toBe(added);
		},
	);

	it('asks once for every statement whose account needs a choice, and imports each as answered', async () => {
		const {owner, agent} = await createOwner();
		const connection = await fixtures.createConnection(owner, {aspspName: 'Revolut'});
		const [two, one] = await fixtures.createBankAccounts(connection, [
			{id: 'a0000000-0000-4000-8000-00000000000d', name: 'Example EUR two', currency: 'EUR'},
			{id: 'a0000000-0000-4000-8000-00000000000e', name: 'Example EUR one', currency: 'EUR'},
		]);
		const euroAccounts = [one, two];
		const pound = await fixtures.createBankAccount(connection, {name: 'Example GBP', currency: 'GBP'});
		await fixtures.createTransactions(
			pound,
			SYNCED_REVOLUT_ROWS.map(([bookingDate, amount]) => ({
				bookingDate,
				valueDate: bookingDate,
				amount,
				currency: 'GBP',
			})),
		);
		const statement = revolutStatement([
			['2026-03-02', '-5.00', 'EUR'],
			['2026-03-03', '-6.00', 'EUR'],
			...UNSTORED_EUR_ROWS.map(([day, amount]) => [day, amount, 'GBP'] as const),
		]);
		const candidate = (account: BankAccount) => ({
			bankAccountId: account.id,
			name: account.name,
			currency: account.currency,
			bankName: 'Revolut',
			imported: false,
		});

		const refused = await drop(agent, [statement]).expect(409);

		expect(refused.body).toMatchObject({
			code: 'ambiguous_target_account',
			file: null,
			accountQuestions: [
				{bank: 'Revolut', currency: 'EUR', candidates: euroAccounts.map(candidate), newAccount: true},
				{bank: 'Revolut', currency: 'GBP', candidates: [candidate(pound)], newAccount: true},
			],
		});
		expect(await imports.countBy({accountId: owner.id})).toBe(0);
		expect(await fileConnection(owner)).toBeNull();
		const poundRows = () => transactions.find({where: {bankAccountId: pound.id}, order: {id: 'ASC'}});
		const poundRowsBefore = await poundRows();

		const answered = await drop(agent, [statement])
			.field('accountChoices', JSON.stringify({'Revolut:EUR': euroAccounts[1].id, 'Revolut:GBP': 'new'}))
			.expect(201);

		expect(answered.body).toMatchObject({
			rowsAdded: 7,
			accounts: [
				{id: euroAccounts[1].id, created: false},
				{name: 'Revolut GBP', currency: 'GBP', created: true},
			],
		});
		const poundFileAccount = await bankAccounts.findOneByOrFail({id: answered.body.accounts[1].id});
		expect(poundFileAccount.providerAccountId).toBe('file-bank:Revolut:GBP');
		expect(await transactions.countBy({bankAccountId: poundFileAccount.id})).toBe(5);
		expect(await transactions.countBy({bankAccountId: euroAccounts[1].id})).toBe(2);
		expect(await transactions.countBy({bankAccountId: euroAccounts[0].id})).toBe(0);
		expect(await poundRows()).toEqual(poundRowsBefore);

		const again = await drop(agent, [statement])
			.field('accountChoices', JSON.stringify({'Revolut:EUR': euroAccounts[1].id, 'Revolut:GBP': 'new'}))
			.expect(201);
		expect(again.body).toMatchObject({
			rowsAdded: 0,
			rowsAlreadyPresent: 7,
			accounts: [
				{id: euroAccounts[1].id, created: false},
				{id: poundFileAccount.id, created: false},
			],
		});

		const fileCandidate = (account: BankAccount) => ({
			bankAccountId: account.id,
			name: account.name,
			bankName: 'Revolut',
			imported: true,
		});
		const euroStatement = revolutStatement([['2026-03-02', '-5.00', 'EUR']]);
		const euroNew = await drop(agent, [euroStatement])
			.field('accountChoices', JSON.stringify({'Revolut:EUR': 'new'}))
			.expect(201);
		const euroFileAccount = await bankAccounts.findOneByOrFail({id: euroNew.body.accounts[0].id});
		expect(euroFileAccount.providerAccountId).toBe('file-bank:Revolut:EUR');
		const askedAgain = await drop(agent, [statement]).expect(409);
		expect(askedAgain.body).toMatchObject({
			code: 'ambiguous_target_account',
			accountQuestions: [
				{
					bank: 'Revolut',
					currency: 'EUR',
					candidates: [...euroAccounts.map(candidate), fileCandidate(euroFileAccount)],
					newAccount: false,
				},
				{
					bank: 'Revolut',
					currency: 'GBP',
					candidates: [candidate(pound), fileCandidate(poundFileAccount)],
					newAccount: false,
				},
			],
		});
	});

	it('records a drop into a synced and an imported-files account under the synced connection, and refuses a drop reaching two synced connections', async () => {
		const {owner, agent} = await createOwner();
		const connection = await fixtures.createConnection(owner);
		const synced = await fixtures.createBankAccount(connection, {iban: EXAMPLE_IBAN});

		const mixed = await drop(agent, [STATEMENT_FILES[0], OTHER_STATEMENT]).expect(201);

		expect(mixed.body).toMatchObject({rowsAdded: 5});
		expect(await imports.findOneByOrFail({id: mixed.body.id})).toMatchObject({bankConnectionId: connection.id});
		const files = (await fileConnection(owner))!;
		await agent.delete(`/bank-connections/${files.id}`).send({confirmation: 'DELETE'}).expect(204);
		expect(await transactions.countBy({bankAccountId: synced.id, importId: mixed.body.id})).toBe(3);
		await agent.delete(`/bank-imports/${mixed.body.id}`).set('Origin', ORIGIN).expect(204);
		expect(await transactions.countBy({bankAccountId: synced.id})).toBe(0);

		await fixtures.createBankAccount(await fixtures.createConnection(owner), {iban: OTHER_EXAMPLE_IBAN});
		const refused = await drop(agent, [STATEMENT_FILES[0], OTHER_STATEMENT]).expect(422);
		expect(refused.body).toMatchObject({code: 'multiple_bank_connections', file: null});
		expect(await imports.countBy({accountId: owner.id})).toBe(0);
		expect(await transactions.countBy({bankAccountId: synced.id})).toBe(0);

		const other = await createOwner();
		const otherConnection = await fixtures.createConnection(other.owner);
		await fixtures.createBankAccount(otherConnection, {iban: EXAMPLE_IBAN});
		const stated = Buffer.from(
			camt053([
				{
					iban: OTHER_EXAMPLE_IBAN,
					servicerBic: 'EXAMPLEXX',
					opening: '100.00',
					closing: '70.00',
					entries: [
						{amount: '10.00', reference: 'OTHER-1', bookingDate: '2026-03-05'},
						{amount: '20.00', reference: 'OTHER-2', bookingDate: '2026-03-06'},
					],
				},
			]),
		);
		const recorded = await drop(other.agent, [STATEMENT_FILES[0], stated]).expect(201);
		const fileAccountId = (recorded.body as BankImportSummary).accounts.find(({created}) => created)!.id;
		expect(await balanceFields(fileAccountId)).toMatchObject({currentBalanceAmount: '70.00000000'});

		await other.agent.delete(`/bank-connections/${otherConnection.id}`).send({confirmation: 'DELETE'}).expect(204);

		expect(await transactions.countBy({bankAccountId: fileAccountId})).toBe(2);
		expect(await balanceFields(fileAccountId)).toEqual({
			currentBalanceAmount: null,
			currentBalanceType: null,
			balanceUpdatedAt: null,
		});
	});

	it('runs the duplicate ladder against a synced account, holds doubtful rows, adds rows the bank never sent in the current reporting currency and to the balance of an account kept from its removed bank, and removing it deletes only what it added', async () => {
		const {owner, agent} = await createOwner();
		const connection = await fixtures.createConnection(owner, {nextSyncAt: new Date('2030-01-01T00:00:00.000Z')});
		const account = await fixtures.createBankAccount(connection, {
			iban: EXAMPLE_IBAN,
			currentBalanceAmount: '470.00',
		});
		const synced = (values: Parameters<typeof fixtures.createTransaction>[1]) =>
			fixtures.createTransaction(account, {
				transactionDate: null,
				valueDate: (values?.bookingDate as string) ?? null,
				amountInBaseCurrency: values?.amount as string,
				baseAmountMethod: 'SAME',
				...values,
			});
		const byReference = await synced({
			amount: '-20.00',
			bookingDate: '2026-03-11',
			transactionDate: '2026-03-10',
			entryReference: 'BANK-REF-1',
		});
		const byBalance = await synced({
			amount: '-30.00',
			bookingDate: '2026-03-12',
			valueDate: '2026-03-09',
			balanceAfterAmount: '470.00',
			balanceAfterCurrency: 'EUR',
		});
		const sameDay = await synced({amount: '-5.00', bookingDate: '2026-03-10'});
		await transactions.update(
			{id: sameDay.id},
			{
				stableIdentityGroupKey: createBankTransactionStableIdentityGroupKey(sameDay),
				stableIdentityKey: createBankTransactionStableIdentityKey(sameDay, 1),
			},
		);
		const nearby = await synced({amount: '-7.00', bookingDate: '2026-03-13'});
		const doubtfulCandidates = [
			await synced({amount: '-11.00', bookingDate: '2026-03-08'}),
			await synced({amount: '-11.00', bookingDate: '2026-03-12'}),
			await synced({amount: '-13.00', bookingDate: '2026-03-09'}),
			await synced({amount: '-13.00', bookingDate: '2026-03-11'}),
		];
		const otherReference = await synced({
			amount: '-17.00',
			bookingDate: '2026-03-12',
			entryReference: 'BANK-REF-8',
		});
		const storedIds = [byReference, byBalance, sameDay, nearby, ...doubtfulCandidates, otherReference].map(
			({id}) => id,
		);
		const stored = () => transactions.find({where: {id: In(storedIds)}, order: {id: 'ASC'}});
		const storedBefore = await stored();
		const storedById = new Map(storedBefore.map((row) => [row.id, row]));
		const connectionBefore = await connections.findOneByOrFail({id: connection.id});
		const accountBefore = await bankAccounts.findOneByOrFail({id: account.id});
		const entry = (amount: string, bookingDate: string, reference: string) => ({
			amount,
			bookingDate,
			reference,
			info: `Example Shop ${reference}`,
		});
		const statement = Buffer.from(
			camt053([
				{
					sequence: '1',
					entries: [
						entry('20.00', '2026-03-10', 'BANK-REF-1'),
						entry('5.00', '2026-03-10', 'FILE-REF-3'),
						entry('5.00', '2026-03-10', 'FILE-REF-3B'),
						entry('7.00', '2026-03-11', 'FILE-REF-4'),
						entry('9.00', '2026-03-10', 'FILE-REF-5'),
						entry('11.00', '2026-03-10', 'FILE-REF-6'),
						entry('13.00', '2026-03-10', 'FILE-REF-7'),
						entry('17.00', '2026-03-10', 'FILE-REF-8'),
					],
				},
				{
					sequence: '2',
					opening: '500.00',
					closing: '470.00',
					entries: [entry('30.00', '2026-03-09', 'FILE-REF-2')],
				},
			]),
		);

		const imported = await drop(agent, [statement]).expect(201);

		expect(imported.body).toMatchObject({
			rowsParsed: 9,
			rowsAdded: 2,
			rowsAlreadyPresent: 4,
			rowsMatchedByReference: 1,
			rowsMatchedByBalance: 1,
			rowsMatchedByDate: 2,
			rowsDoubtful: 3,
			accounts: [
				{id: account.id, name: 'Main account', currency: 'EUR', created: false, removedWithImport: false},
			],
			accountsWithoutBalance: [],
		} satisfies Partial<BankImportSummary>);
		const added = await transactions.find({where: {importId: imported.body.id}, order: {entryReference: 'ASC'}});
		expect(added.map(({entryReference, amount}) => [entryReference, amount])).toEqual([
			['FILE-REF-3B', '-5.00000000'],
			['FILE-REF-5', '-9.00000000'],
		]);
		expect(added[0]).toMatchObject({stableIdentityGroupKey: storedById.get(sameDay.id)!.stableIdentityGroupKey});
		expect(added[0].stableIdentityKey).not.toBe(storedById.get(sameDay.id)!.stableIdentityKey);
		expect(await stored()).toEqual(storedBefore);
		expect(await connections.findOneByOrFail({id: connection.id})).toEqual(connectionBefore);
		expect(await bankAccounts.findOneByOrFail({id: account.id})).toEqual(accountBefore);
		expect(await fixtures.balances.countBy({bankAccountId: account.id})).toBe(0);
		expect(await fileConnection(owner)).toBeNull();
		const refusedBalance = await agent
			.put(`/bank-connections/${connection.id}/accounts/${account.id}/balance`)
			.set('Origin', ORIGIN)
			.send({amount: '1.00'})
			.expect(409);
		expect(refusedBalance.body).toMatchObject({code: 'balance_from_bank'});
		expect(await bankAccounts.findOneByOrFail({id: account.id})).toEqual(accountBefore);

		const again = await drop(agent, [statement]).expect(201);
		expect(again.body).toMatchObject({
			rowsAdded: 0,
			rowsAlreadyPresent: 6,
			rowsMatchedByReference: 3,
			rowsMatchedByBalance: 1,
			rowsMatchedByDate: 2,
			rowsDoubtful: 3,
		});

		const listed = await agent.get(`/bank-imports/${imported.body.id}/doubtful-rows`).expect(200);
		const candidate = ({id}: BankTransaction) => {
			const row = storedById.get(id)!;
			return {
				id,
				transactionDate: null,
				bookingDate: row.bookingDate,
				valueDate: row.valueDate,
				amount: row.amount,
				currency: 'EUR',
				displayDescription: row.displayDescription,
				counterpartyName: null,
			};
		};
		const listedRows = [...(listed.body as Array<{id: string; row: {bankReference: string}}>)].sort((left, right) =>
			left.row.bankReference.localeCompare(right.row.bankReference),
		);
		expect(listedRows).toEqual([
			{
				id: expect.any(String),
				bankAccountId: account.id,
				importedTransactionId: null,
				row: expect.objectContaining({
					amount: '-11.00',
					bookingDate: '2026-03-10',
					bankReference: 'FILE-REF-6',
				}),
				candidates: doubtfulCandidates.slice(0, 2).map(candidate),
			},
			{
				id: expect.any(String),
				bankAccountId: account.id,
				importedTransactionId: null,
				row: expect.objectContaining({
					amount: '-13.00',
					bookingDate: '2026-03-10',
					bankReference: 'FILE-REF-7',
				}),
				candidates: doubtfulCandidates.slice(2).map(candidate),
			},
			{
				id: expect.any(String),
				bankAccountId: account.id,
				importedTransactionId: null,
				row: expect.objectContaining({
					amount: '-17.00',
					bookingDate: '2026-03-10',
					bankReference: 'FILE-REF-8',
				}),
				candidates: [candidate(otherReference)],
			},
		]);
		const [asNew, asDuplicate, asNewDespiteNearby] = listedRows;
		const resolve = (rowId: string, body: object) =>
			agent
				.post(`/bank-imports/${imported.body.id}/doubtful-rows/${rowId}/resolve`)
				.set('Origin', ORIGIN)
				.send(body);

		const notACandidate = await resolve(asDuplicate.id, {
			decision: 'duplicate',
			transactionId: doubtfulCandidates[0].id,
		}).expect(400);
		expect(notACandidate.body).toEqual({
			statusCode: 400,
			code: 'not_a_candidate',
			message: BANK_IMPORT_REQUEST_ERROR_MESSAGES.not_a_candidate,
		});
		expectInvalidField(await resolve(asDuplicate.id, {decision: 'duplicate'}).expect(400), 'transactionId');
		expectInvalidField(await resolve(asDuplicate.id, {decision: 'later'}).expect(400), 'decision');
		const afterNew = await resolve(asNew.id, {decision: 'new'}).expect(200);
		expect(afterNew.body).toMatchObject({rowsAdded: 3, rowsAlreadyPresent: 4, rowsDoubtful: 2});
		const [addedAsNew] = await transactions.findBy({importId: imported.body.id, entryReference: 'FILE-REF-6'});
		const againListed = (await agent.get(`/bank-imports/${again.body.id}/doubtful-rows`).expect(200))
			.body as Array<{
			id: string;
			row: {bankReference: string};
			candidates: Array<{id: string}>;
		}>;
		const againAsNew = againListed.find(({row}) => row.bankReference === 'FILE-REF-6')!;
		expect(againAsNew.candidates.map(({id}) => id)).toEqual([
			...doubtfulCandidates.slice(0, 2).map(({id}) => id),
			addedAsNew.id,
		]);
		expect(
			againListed
				.filter(({row}) => row.bankReference !== 'FILE-REF-6')
				.map(({candidates}) => candidates.length)
				.sort(),
		).toEqual([1, 2]);
		const rowsBeforeAnswer = await transactions.countBy({bankAccountId: account.id});
		const againAnswered = await agent
			.post(`/bank-imports/${again.body.id}/doubtful-rows/${againAsNew.id}/resolve`)
			.set('Origin', ORIGIN)
			.send({decision: 'duplicate', transactionId: addedAsNew.id})
			.expect(200);
		expect(againAnswered.body).toMatchObject({rowsAdded: 0, rowsAlreadyPresent: 7, rowsDoubtful: 2});
		expect(await transactions.countBy({bankAccountId: account.id})).toBe(rowsBeforeAnswer);
		await agent.delete(`/bank-imports/${again.body.id}`).set('Origin', ORIGIN).expect(204);
		expect(await doubtfulRows.countBy({importId: again.body.id, resolution: IsNull()})).toBe(0);
		const afterDuplicate = await resolve(asDuplicate.id, {
			decision: 'duplicate',
			transactionId: doubtfulCandidates[3].id,
		}).expect(200);
		expect(afterDuplicate.body).toMatchObject({rowsAdded: 3, rowsAlreadyPresent: 5, rowsDoubtful: 1});
		const setCoverage = (from: string | null, through: string | null) =>
			bankAccounts.query(
				`UPDATE "bank_accounts" SET "syncCoveredFrom" = $2, "syncCoveredThrough" = $3 WHERE "id" = $1`,
				[account.id, from, through],
			);
		await setCoverage('2026-03-01', '2026-03-31');
		const afterNewDespiteNearby = await resolve(asNewDespiteNearby.id, {decision: 'new'}).expect(200);
		await setCoverage(accountBefore.syncCoveredFrom, accountBefore.syncCoveredThrough);
		expect(afterNewDespiteNearby.body).toMatchObject({rowsAdded: 4, rowsAlreadyPresent: 5, rowsDoubtful: 0});
		expect((await resolve(asNew.id, {decision: 'new'}).expect(409)).body).toEqual({
			statusCode: 409,
			code: 'row_answered',
			message: BANK_IMPORT_REQUEST_ERROR_MESSAGES.row_answered,
		});
		await agent.get(`/bank-imports/${imported.body.id}/doubtful-rows`).expect(200, []);
		const addedBy = (reference: string) =>
			transactions.findOneByOrFail({importId: imported.body.id, entryReference: reference});
		const shown = (transaction: BankTransaction) => ({
			id: transaction.id,
			transactionDate: transaction.transactionDate,
			bookingDate: transaction.bookingDate,
			valueDate: transaction.valueDate,
			amount: transaction.amount,
			currency: transaction.currency,
			displayDescription: transaction.displayDescription,
			counterpartyName: transaction.counterpartyName,
		});
		const decided = (await agent.get(`/bank-imports/${imported.body.id}/decided-rows`).expect(200))
			.body as BankImportDecidedRow[];
		expect(
			[...decided].sort((left, right) =>
				(left.row.bankReference ?? '').localeCompare(right.row.bankReference ?? ''),
			),
		).toEqual([
			{
				id: asNew.id,
				bankAccountId: account.id,
				row: expect.objectContaining({amount: '-11.00', bankReference: 'FILE-REF-6'}),
				decision: 'new',
				transaction: shown(await addedBy('FILE-REF-6')),
			},
			{
				id: asDuplicate.id,
				bankAccountId: account.id,
				row: expect.objectContaining({amount: '-13.00', bankReference: 'FILE-REF-7'}),
				decision: 'duplicate',
				transaction: candidate(doubtfulCandidates[3]),
			},
			{
				id: asNewDespiteNearby.id,
				bankAccountId: account.id,
				row: expect.objectContaining({amount: '-17.00', bankReference: 'FILE-REF-8'}),
				decision: 'new',
				transaction: shown(await addedBy('FILE-REF-8')),
			},
		] satisfies BankImportDecidedRow[]);
		expect(
			(await transactions.find({where: {importId: imported.body.id}}))
				.map(({entryReference}) => entryReference)
				.sort(),
		).toEqual(['FILE-REF-3B', 'FILE-REF-5', 'FILE-REF-6', 'FILE-REF-8']);
		expect(await stored()).toEqual(storedBefore);

		await agent.delete(`/bank-imports/${imported.body.id}`).set('Origin', ORIGIN).expect(204);

		expect(await transactions.find({where: {bankAccountId: account.id}, order: {id: 'ASC'}})).toEqual(storedBefore);
		expect(await bankAccounts.findOneByOrFail({id: account.id})).toEqual(accountBefore);

		await synced({amount: '-1200.00', bookingDate: '2026-03-26', entryReference: '6091 BGINB'});
		const untrusted = await drop(agent, [NONREF_CAMT, TYPE_CODE_MT940]).expect(201);
		expect(untrusted.body).toMatchObject({
			rowsAdded: 1,
			rowsAlreadyPresent: 3,
			rowsMatchedByReference: 0,
			rowsMatchedByDate: 3,
			rowsDoubtful: 0,
		} satisfies Partial<BankImportSummary>);
		expect(
			(await transactions.find({where: {importId: untrusted.body.id}})).map(({bookingDate, amount}) => [
				bookingDate,
				amount,
			]),
		).toEqual([['2026-04-27', '-1200.00000000']]);
		await agent.delete(`/bank-imports/${untrusted.body.id}`).set('Origin', ORIGIN).expect(204);

		const april = Array.from({length: 21}, (_, day) => ({
			amount: `-${101 + day}.00`,
			bookingDate: `2026-04-${String(day + 1).padStart(2, '0')}`,
		}));
		const coffee = {amount: '-2.50', bookingDate: '2026-04-27'};
		for (const [day, row] of april.entries()) await synced({...row, entryReference: `SYNC-${day}`});
		await synced({...coffee, entryReference: 'SYNC-C1'});
		await synced({...coffee, entryReference: 'SYNC-C2'});
		const storedWithApril = await transactions.find({where: {bankAccountId: account.id}, order: {id: 'ASC'}});
		const earlier = await drop(agent, [
			Buffer.from(camt053([{entries: [entry('99.00', '2026-04-09', 'FILE-OLD')]}])),
		]).expect(201);
		const [earlierRow] = await transactions.find({where: {importId: earlier.body.id}});
		const aprilStatement = (reference: (day: number) => string, statementAccount: {otherId?: string} = {}) =>
			Buffer.from(
				camt053([
					{
						...statementAccount,
						entries: [
							...april.map(({amount, bookingDate}, day) =>
								entry(amount.slice(1), bookingDate, reference(day)),
							),
							entry('2.50', coffee.bookingDate, 'FILE-C1'),
							entry('2.50', coffee.bookingDate, 'FILE-C2'),
							entry('55.00', '2026-04-15', 'FILE-NEW'),
							entry('99.00', '2026-04-10', 'FILE-NEXT'),
						],
					},
				]),
			);

		const sharingOne = await drop(agent, [aprilStatement((day) => (day === 0 ? 'SYNC-0' : `FILE-${day}`))]).expect(
			201,
		);
		expect(sharingOne.body).toMatchObject({
			rowsAdded: 1,
			rowsMatchedByReference: 1,
			rowsMatchedByDate: 0,
			rowsDoubtful: 23,
		} satisfies Partial<BankImportSummary>);
		await agent.delete(`/bank-imports/${sharingOne.body.id}`).set('Origin', ORIGIN).expect(204);

		const unrelated = await drop(agent, [aprilStatement((day) => `FILE-${day}`)]).expect(201);

		const fallback = {
			rowsAdded: 1,
			rowsAlreadyPresent: 23,
			rowsMatchedByReference: 0,
			rowsMatchedByDate: 23,
			rowsDoubtful: 1,
		} satisfies Partial<BankImportSummary>;
		expect(unrelated.body).toMatchObject(fallback);
		const heldReferences = async (importId: string) =>
			(
				(await agent.get(`/bank-imports/${importId}/doubtful-rows`).expect(200)).body as Array<{
					row: {bankReference: string};
					candidates: Array<{id: string}>;
				}>
			)
				.map(({row, candidates}) => [row.bankReference, candidates.map(({id}) => id).sort()])
				.sort();
		expect(await heldReferences(unrelated.body.id)).toEqual([['FILE-NEXT', [earlierRow.id]]]);
		expect(
			(await transactions.find({where: {importId: unrelated.body.id}})).map(({entryReference}) => entryReference),
		).toEqual(['FILE-NEW']);
		expect(
			await transactions.find({where: {bankAccountId: account.id, importId: IsNull()}, order: {id: 'ASC'}}),
		).toEqual(storedWithApril);
		await agent.delete(`/bank-imports/${unrelated.body.id}`).set('Origin', ORIGIN).expect(204);

		const named = await drop(agent, [aprilStatement((day) => `FILE-${day}`)])
			.field('bankAccountId', account.id)
			.expect(201);
		expect(named.body).toMatchObject(fallback);
		await agent.delete(`/bank-imports/${named.body.id}`).set('Origin', ORIGIN).expect(204);

		const chosen = await drop(agent, [aprilStatement((day) => `FILE-${day}`, {otherId: 'EXAMPLE-ACCOUNT-7'})])
			.field('bankAccountId', account.id)
			.expect(201);
		expect(chosen.body).toMatchObject(fallback);
		expect(await heldReferences(chosen.body.id)).toEqual([['FILE-NEXT', [earlierRow.id]]]);
		await agent.delete(`/bank-imports/${chosen.body.id}`).set('Origin', ORIGIN).expect(204);

		const fewProbed = await drop(agent, [
			Buffer.from(
				camt053([
					{
						otherId: 'EXAMPLE-ACCOUNT-7',
						entries: april
							.slice(0, 19)
							.map(({amount, bookingDate}, day) => entry(amount.slice(1), bookingDate, `FILE-${day}`)),
					},
				]),
			),
		])
			.field('bankAccountId', account.id)
			.expect(201);
		expect(fewProbed.body).toMatchObject({
			rowsAdded: 0,
			rowsAlreadyPresent: 0,
			rowsDoubtful: 19,
		} satisfies Partial<BankImportSummary>);
		await agent.delete(`/bank-imports/${fewProbed.body.id}`).set('Origin', ORIGIN).expect(204);

		await bankAccounts.update(account.id, {iban: null, identificationHash: EXAMPLE_IBAN_HASH});
		const byHash = await drop(agent, [aprilStatement((day) => `FILE-${day}`)])
			.field('bankAccountId', account.id)
			.expect(201);
		expect(byHash.body).toMatchObject(fallback);
		await agent.delete(`/bank-imports/${byHash.body.id}`).set('Origin', ORIGIN).expect(204);

		await bankAccounts.update(account.id, {syncCoveredFrom: '2026-03-20', syncCoveredThrough: '2026-05-31'});
		const final = await drop(agent, [aprilStatement((day) => `FILE-${day}`)]).expect(201);
		expect(final.body).toMatchObject({
			rowsAdded: 0,
			rowsAlreadyPresent: 23,
			rowsMatchedByDate: 23,
			rowsDoubtful: 0,
			rowsNotInBank: 2,
		} satisfies Partial<BankImportSummary>);
		expect(await transactions.countBy({importId: final.body.id})).toBe(0);
		await agent.get(`/bank-imports/${final.body.id}/doubtful-rows`).expect(200, []);
		const neverSent = (await agent.get(`/bank-imports/${final.body.id}/never-sent-rows`).expect(200))
			.body as BankImportNeverSentRow[];
		expect(neverSent).toEqual([
			{
				id: expect.any(String),
				kind: 'not_in_bank',
				bankAccountId: account.id,
				row: expect.objectContaining({amount: '-99.00', bookingDate: '2026-04-10', bankReference: 'FILE-NEXT'}),
			},
			{
				id: expect.any(String),
				kind: 'not_in_bank',
				bankAccountId: account.id,
				row: expect.objectContaining({amount: '-55.00', bookingDate: '2026-04-15', bankReference: 'FILE-NEW'}),
			},
		]);
		const [notSentNext, notSentNew] = neverSent;
		const add = (importId: string, rowIds: unknown) =>
			agent.post(`/bank-imports/${importId}/never-sent-rows/add`).set('Origin', ORIGIN).send({rowIds});
		expectInvalidField(await add(final.body.id, []).expect(400), 'rowIds');
		expectInvalidField(await add(final.body.id, ['not-a-uuid']).expect(400), 'rowIds.0');
		await agent
			.post(`/bank-imports/${final.body.id}/doubtful-rows/${notSentNew.id}/resolve`)
			.set('Origin', ORIGIN)
			.send({decision: 'new'})
			.expect(404, refusal(404, 'row_not_found'));
		const addedOne = await add(final.body.id, [notSentNext.id]).expect(200);
		expect(addedOne.body).toMatchObject({rowsAdded: 1, rowsAlreadyPresent: 23, rowsDoubtful: 0, rowsNotInBank: 1});
		const addedNext = await transactions.findOneByOrFail({importId: final.body.id, entryReference: 'FILE-NEXT'});
		expect(await doubtfulRows.findOneByOrFail({id: notSentNext.id})).toMatchObject({
			resolution: 'new',
			resolvedTransactionId: addedNext.id,
		});
		expect(await doubtfulRows.findOneByOrFail({id: notSentNew.id})).toMatchObject({
			resolution: null,
			resolvedTransactionId: null,
		});
		expect((await add(final.body.id, [notSentNew.id, notSentNext.id]).expect(409)).body).toEqual({
			statusCode: 409,
			code: 'row_added',
			message: BANK_IMPORT_REQUEST_ERROR_MESSAGES.row_added,
		});
		let commitChange!: () => void;
		const changeHolds = new Promise<void>((resolve) => (commitChange = resolve));
		let changeStarted!: () => void;
		const changeLocked = new Promise<void>((resolve) => (changeStarted = resolve));
		const change = app.get(DataSource).transaction(async (manager) => {
			await lockReportingCurrencyForChange(manager, owner.id);
			await manager
				.getRepository(Account)
				.update({id: owner.id}, {baseCurrency: 'GBP', baseCurrencyState: 'CONFIRMED'});
			changeStarted();
			await changeHolds;
		});
		await changeLocked;
		await listen();
		const addingNew = add(final.body.id, [notSentNew.id]).then((reply) => reply);
		try {
			await waitFor(
				() => lockWaits(dataSource),
				(waiting) => waiting === 1,
			);
		} finally {
			commitChange();
		}
		const [, addedNew] = await Promise.all([change, addingNew]);
		expect(addedNew.status).toBe(200);
		expect(addedNew.body).toMatchObject({rowsAdded: 2, rowsNotInBank: 0});
		expect(await transactions.findOneByOrFail({importId: final.body.id, entryReference: 'FILE-NEW'})).toMatchObject(
			{amountInBaseCurrency: null, baseAmountMethod: null},
		);
		await accounts.update(
			{id: owner.id},
			{baseCurrency: owner.baseCurrency, baseCurrencyState: owner.baseCurrencyState},
		);
		await agent.get(`/bank-imports/${final.body.id}/never-sent-rows`).expect(200, []);
		expect(
			(await transactions.find({where: {importId: final.body.id}}))
				.map(({entryReference}) => entryReference)
				.sort(),
		).toEqual(['FILE-NEW', 'FILE-NEXT']);
		await agent.delete(`/bank-imports/${final.body.id}`).set('Origin', ORIGIN).expect(204);
		expect(await transactions.countBy({importId: final.body.id})).toBe(0);

		await synced({amount: '-3.00', bookingDate: '2026-04-12', transactionStatus: 'PDNG'});
		const pending = await drop(agent, [aprilStatement((day) => `FILE-${day}`)]).expect(201);
		expect(pending.body).toMatchObject({
			rowsAdded: 1,
			rowsAlreadyPresent: 23,
			rowsDoubtful: 0,
			rowsNotInBank: 1,
		} satisfies Partial<BankImportSummary>);
		expect(
			(await transactions.find({where: {importId: pending.body.id}})).map(({entryReference}) => entryReference),
		).toEqual(['FILE-NEW']);
		await agent.delete(`/bank-imports/${pending.body.id}`).set('Origin', ORIGIN).expect(204);
		expect(await doubtfulRows.countBy({importId: pending.body.id})).toBe(0);

		await transactions.delete({bankAccountId: account.id, transactionStatus: 'PDNG'});
		const withBalance = await drop(agent, [
			Buffer.from(
				camt053([
					{
						opening: '1000.00',
						openingDate: '2026-04-15',
						closing: '945.00',
						closingDate: '2026-04-15',
						entries: [entry('55.00', '2026-04-15', 'FILE-NEW')],
					},
				]),
			),
		]).expect(201);
		expect(withBalance.body).toMatchObject({rowsAdded: 0, rowsNotInBank: 1});
		const bookedAfter = async (day: string) => {
			const [{sum}]: Array<{sum: string}> = await transactions.query(
				`SELECT COALESCE(SUM("amount"), 0)::text AS "sum" FROM "bank_transactions"
				WHERE "bankAccountId" = $1 AND "bookingDate" > $2`,
				[account.id, day],
			);
			return Number(sum);
		};
		const balance = async () => Number((await balanceFields(account.id)).currentBalanceAmount);
		await agent.delete(`/bank-connections/${connection.id}`).send({keepAccounts: true}).expect(204);
		expect(await balance()).toBe(470 + (await bookedAfter('2026-03-12')));
		const [withBalanceRow] = (await agent.get(`/bank-imports/${withBalance.body.id}/never-sent-rows`).expect(200))
			.body as BankImportNeverSentRow[];
		await add(withBalance.body.id, [withBalanceRow.id]).expect(200);
		expect(await balance()).toBe(945 + (await bookedAfter('2026-04-15')));
	});

	it('keeps doubtful and never-sent rows and their decisions to the owner', async () => {
		const {owner, agent} = await createOwner();
		const other = await createOwner();
		const account = await fixtures.createBankAccount(await fixtures.createConnection(owner), {
			iban: EXAMPLE_IBAN,
			syncCoveredFrom: '2026-03-24',
			syncCoveredThrough: '2026-05-08',
		});
		await fixtures.createTransactions(account, [
			{amount: '-11.00', bookingDate: '2026-03-01'},
			{amount: '-11.00', bookingDate: '2026-03-03'},
		]);
		const imported = await drop(agent, [
			Buffer.from(
				camt053([
					{
						entries: [
							{amount: '11.00', bookingDate: '2026-03-02', reference: 'R-1'},
							{amount: '12.00', bookingDate: '2026-04-15', reference: 'R-2'},
						],
					},
				]),
			),
		]).expect(201);
		expect(imported.body).toMatchObject({rowsAdded: 0, rowsDoubtful: 1, rowsNotInBank: 1});
		const [neverSent] = (await agent.get(`/bank-imports/${imported.body.id}/never-sent-rows`).expect(200))
			.body as BankImportNeverSentRow[];
		await other.agent
			.get(`/bank-imports/${imported.body.id}/never-sent-rows`)
			.expect(404, refusal(404, 'import_not_found'));
		await other.agent
			.post(`/bank-imports/${imported.body.id}/never-sent-rows/add`)
			.set('Origin', ORIGIN)
			.send({rowIds: [neverSent.id]})
			.expect(404);
		await agent
			.post(`/bank-imports/${imported.body.id}/never-sent-rows/add`)
			.set('Origin', 'https://other.example.test')
			.send({rowIds: [neverSent.id]})
			.expect(403);
		expect(await doubtfulRows.findOneByOrFail({id: neverSent.id})).toMatchObject({resolution: null});
		const [row] = (await agent.get(`/bank-imports/${imported.body.id}/doubtful-rows`).expect(200)).body as Array<{
			id: string;
		}>;

		await other.agent
			.get(`/bank-imports/${imported.body.id}/doubtful-rows`)
			.expect(404, refusal(404, 'import_not_found'));
		await other.agent.get(`/bank-imports/${imported.body.id}/decided-rows`).expect(404);
		await other.agent
			.post(`/bank-imports/${imported.body.id}/doubtful-rows/${row.id}/resolve`)
			.set('Origin', ORIGIN)
			.send({decision: 'new'})
			.expect(404);
		await agent
			.post(`/bank-imports/${imported.body.id}/doubtful-rows/${row.id}/resolve`)
			.set('Origin', 'https://other.example.test')
			.send({decision: 'new'})
			.expect(403);

		expect(await doubtfulRows.findOneByOrFail({id: row.id})).toMatchObject({resolution: null});
	});

	it('keeps an imported-files account while another import still holds an open doubtful row for it', async () => {
		const {agent} = await createOwner();
		const first = await drop(agent, [
			Buffer.from(
				camt053([
					{
						entries: [
							{amount: '11.00', bookingDate: '2026-03-01', reference: 'R-1'},
							{amount: '11.00', bookingDate: '2026-03-03', reference: 'R-2'},
						],
					},
				]),
			),
		]).expect(201);
		const second = await drop(agent, [
			Buffer.from(camt053([{entries: [{amount: '11.00', bookingDate: '2026-03-02', reference: 'R-3'}]}])),
		]).expect(201);
		expect(second.body).toMatchObject({rowsAdded: 0, rowsDoubtful: 1});

		await agent.delete(`/bank-imports/${first.body.id}`).set('Origin', ORIGIN).expect(204);

		const [row] = (await agent.get(`/bank-imports/${second.body.id}/doubtful-rows`).expect(200)).body as Array<{
			id: string;
			candidates: unknown[];
		}>;
		expect(row.candidates).toEqual([]);
		const resolved = await agent
			.post(`/bank-imports/${second.body.id}/doubtful-rows/${row.id}/resolve`)
			.set('Origin', ORIGIN)
			.send({decision: 'new'})
			.expect(200);
		expect(resolved.body).toMatchObject({rowsAdded: 1, rowsDoubtful: 0});
		expect(await transactions.countBy({importId: second.body.id})).toBe(1);
	});

	it('imports into the account the request names, and refuses an account the drop does not belong to', async () => {
		const {owner, agent} = await createOwner();
		const other = await createOwner();
		const [oldAccount, newAccount] = [
			await fixtures.createBankAccount(await fixtures.createConnection(owner, {status: 'EXPIRED'}), {
				iban: EXAMPLE_IBAN,
			}),
			await fixtures.createBankAccount(await fixtures.createConnection(owner), {
				identificationHash: EXAMPLE_IBAN_HASH,
			}),
		];
		const otherIbanAccount = await fixtures.createBankAccount(await fixtures.createConnection(owner), {
			iban: OTHER_EXAMPLE_IBAN,
		});
		const dollarAccount = await fixtures.createBankAccount(await fixtures.createConnection(owner), {
			currency: 'USD',
		});
		const othersAccount = await fixtures.createBankAccount(await fixtures.createConnection(other.owner), {
			iban: EXAMPLE_IBAN,
		});

		const ambiguous = await drop(agent, [STATEMENT_FILES[0]]).expect(409);
		expect(ambiguous.body).toMatchObject({code: 'ambiguous_target_account', file: null, accountQuestions: []});

		const named = await drop(agent, [STATEMENT_FILES[0]]).field('bankAccountId', newAccount.id).expect(201);
		expect(named.body).toMatchObject({rowsAdded: 3, accounts: [{id: newAccount.id, created: false}]});
		expect(await transactions.countBy({bankAccountId: newAccount.id})).toBe(3);
		expect(await transactions.countBy({bankAccountId: oldAccount.id})).toBe(0);

		for (const [bankAccountId, files] of [
			[othersAccount.id, [STATEMENT_FILES[2]]],
			[oldAccount.id, [STATEMENT_FILES[2], OTHER_STATEMENT]],
			[dollarAccount.id, [STATEMENT_FILES[2]]],
			[otherIbanAccount.id, [STATEMENT_FILES[2]]],
			['FFFFFFFF-FFFF-FFFF-FFFF-FFFFFFFFFFFF', [STATEMENT_FILES[2]]],
		] as const) {
			const refused = await drop(agent, [...files])
				.field('bankAccountId', bankAccountId)
				.expect(422);
			expect(refused.body).toMatchObject({code: 'target_account_mismatch', file: null});
		}
		const malformed = await drop(agent, [STATEMENT_FILES[2]]).field('bankAccountId', 'not-a-uuid').expect(400);
		expect(malformed.body).toEqual(invalidRequest('bankAccountId', 'bankAccountId must be a UUID.'));
		expect(await imports.countBy({accountId: owner.id})).toBe(1);
		expect(await transactions.countBy({bankAccountId: othersAccount.id})).toBe(0);
	});

	it('waits for a running sync of the account and refuses an import or its removal while it keeps running', async () => {
		const {owner, agent} = await createOwner();
		const connection = await fixtures.createConnection(owner);
		await fixtures.createBankAccount(connection, {iban: EXAMPLE_IBAN});
		const imported = await drop(agent, [STATEMENT_FILES[0]]).expect(201);
		const lock = await app.get(BankingConnectionLockService).acquire(connection.id);

		try {
			const busyImport = await drop(agent, [STATEMENT_FILES[2]]).expect(409);
			expect(busyImport.body).toMatchObject({code: 'account_busy'});
			const busyRemoval = await agent
				.delete(`/bank-imports/${imported.body.id}`)
				.set('Origin', ORIGIN)
				.expect(409);
			expect(busyRemoval.body).toMatchObject({code: 'account_busy'});
		} finally {
			lock.stop();
			await lock.release();
		}

		expect(await imports.countBy({accountId: owner.id})).toBe(1);
		expect(await transactions.countBy({importId: imported.body.id})).toBe(3);
	});

	it('lets a sync take over imported twins of rows it delivers, asks about the rest under their import outside its coverage, and removing the import leaves what sync took over', async () => {
		const {owner, agent} = await createOwner();
		const connection = await fixtures.createConnection(owner, {
			providerSessionId: app.get(BankingEncryptionService).encrypt('file-import-adoption-session'),
			consentValidUntil: new Date(Date.now() + 60 * 60 * 1000),
		});
		const [account, plainAccount] = await fixtures.createBankAccounts(connection, [
			{iban: EXAMPLE_IBAN, providerAccountId: 'adoption-account'},
			{iban: OTHER_EXAMPLE_IBAN, providerAccountId: 'adoption-plain-account'},
		]);
		const imported = await drop(agent, [
			Buffer.from(
				camt053([
					{
						entries: [
							{
								amount: '25.00',
								bookingDate: '2026-03-20',
								reference: 'FILE-ADOPT-1',
								info: 'Example Shop',
							},
							{
								amount: '40.00',
								bookingDate: '2026-03-21',
								reference: 'FILE-ADOPT-2',
								info: 'Example Cafe',
							},
							{
								amount: '15.00',
								bookingDate: '2026-03-21',
								reference: 'FILE-ADOPT-3',
								info: 'Example Kiosk',
							},
							{
								amount: '15.00',
								bookingDate: '2026-03-21',
								reference: 'FILE-ADOPT-4',
								info: 'Example Kiosk',
							},
							{
								amount: '50.00',
								bookingDate: '2026-03-22',
								reference: 'FILE-ADOPT-5',
								info: 'Example Garage',
							},
							{
								amount: '70.00',
								bookingDate: '2026-03-23',
								reference: 'FILE-ADOPT-6',
								info: 'Example Florist',
							},
							{
								amount: '8.00',
								bookingDate: '2026-03-24',
								reference: 'FILE-ADOPT-7',
								info: 'Example Tea House',
							},
							{
								amount: '8.00',
								bookingDate: '2026-03-24',
								reference: 'FILE-ADOPT-8',
								info: 'Example Coffee Bar',
							},
							{
								amount: '33.00',
								bookingDate: '2026-03-25',
								info: 'Example Pharmacy',
							},
						],
					},
				]),
			),
		]).expect(201);
		const importedRow = (reference: string) =>
			transactions.findOneByOrFail({importId: imported.body.id, entryReference: reference});
		const twin = await importedRow('FILE-ADOPT-1');
		expect(twin.statementNumbering).toBe('camt053');
		const kept = await importedRow('FILE-ADOPT-2');
		const lookAlikes = [await importedRow('FILE-ADOPT-3'), await importedRow('FILE-ADOPT-4')];
		const held = await importedRow('FILE-ADOPT-5');
		const otherPayment = await importedRow('FILE-ADOPT-6');
		const teaHouse = await importedRow('FILE-ADOPT-7');
		const coffeeBar = await importedRow('FILE-ADOPT-8');
		const pharmacy = await transactions.findOneByOrFail({importId: imported.body.id, amount: '-33.00000000'});
		await transactions.update(
			{id: twin.id},
			{category: 'GROCERIES', categorySource: 'MANUAL', categoryStatus: 'COMPLETED'},
		);
		await transactions.update({id: held.id}, {categoryStatus: 'PROCESSING'});
		const plainRow = await fixtures.createTransaction(plainAccount, {
			amount: '-60.00',
			bookingDate: '2026-03-21',
			valueDate: '2026-03-21',
		});
		const delivered: Record<string, EnableBankingTransaction[]> = {
			'adoption-account': [
				{
					providerTransactionId: 'provider-adopt-1',
					amount: '25.00',
					currency: 'EUR',
					creditDebitIndicator: 'DBIT',
					status: 'BOOK',
					transactionDate: '2026-03-19',
					bookingDate: '2026-03-20',
					valueDate: '2026-03-20',
					description: 'Example Shop',
				},
				{
					providerTransactionId: 'provider-new-1',
					amount: '3.00',
					currency: 'EUR',
					creditDebitIndicator: 'DBIT',
					status: 'BOOK',
					transactionDate: '2026-03-22',
					bookingDate: '2026-03-22',
					valueDate: '2026-03-22',
					description: 'Example Bakery',
				},
				{
					providerTransactionId: 'provider-look-alike-1',
					amount: '15.00',
					currency: 'EUR',
					creditDebitIndicator: 'DBIT',
					status: 'BOOK',
					transactionDate: '2026-03-20',
					bookingDate: '2026-03-21',
					valueDate: '2026-03-21',
					description: 'Example Kiosk',
				},
				{
					providerTransactionId: 'provider-held-1',
					amount: '50.00',
					currency: 'EUR',
					creditDebitIndicator: 'DBIT',
					status: 'BOOK',
					transactionDate: '2026-03-21',
					bookingDate: '2026-03-22',
					valueDate: '2026-03-22',
					description: 'Example Garage',
				},
				{
					providerTransactionId: 'provider-other-reference-1',
					entryReference: 'PROVIDER-REF-6',
					amount: '70.00',
					currency: 'EUR',
					creditDebitIndicator: 'DBIT',
					status: 'BOOK',
					transactionDate: '2026-03-23',
					bookingDate: '2026-03-23',
					valueDate: '2026-03-23',
					description: 'Example Florist',
				},
				{
					providerTransactionId: 'provider-group-1',
					amount: '8.00',
					currency: 'EUR',
					creditDebitIndicator: 'DBIT',
					status: 'BOOK',
					transactionDate: '2026-03-23',
					bookingDate: '2026-03-24',
					valueDate: '2026-03-24',
					description: 'Example Coffee Bar Amsterdam',
				},
				{
					providerTransactionId: 'provider-group-2',
					amount: '8.00',
					currency: 'EUR',
					creditDebitIndicator: 'DBIT',
					status: 'BOOK',
					transactionDate: '2026-03-23',
					bookingDate: '2026-03-24',
					valueDate: '2026-03-24',
					description: 'Example Tea House Amsterdam',
				},
				{
					providerTransactionId: 'provider-group-3',
					amount: '8.00',
					currency: 'EUR',
					creditDebitIndicator: 'DBIT',
					status: 'BOOK',
					transactionDate: '2026-03-25',
					bookingDate: '2026-03-25',
					valueDate: '2026-03-25',
					description: 'Example Juice Bar',
				},
				{
					providerTransactionId: 'provider-pending-1',
					entryReference: 'PROVIDER-REF-9',
					amount: '33.00',
					currency: 'EUR',
					creditDebitIndicator: 'DBIT',
					status: 'PDNG',
					transactionDate: '2026-03-25',
					bookingDate: '2026-03-25',
					bookingDateFilled: true,
					valueDate: '2026-03-25',
					valueDateFilled: true,
					description: 'Example Pharmacy',
				},
			],
			'adoption-plain-account': [
				{
					providerTransactionId: 'provider-plain-1',
					amount: '60.00',
					currency: 'EUR',
					creditDebitIndicator: 'DBIT',
					status: 'BOOK',
					transactionDate: '2026-03-23',
					bookingDate: '2026-03-23',
					valueDate: '2026-03-23',
					description: 'Example Market',
				},
			],
		};
		const client = app.get(EnableBankingClient);
		const spies = [
			jest.spyOn(client, 'getSessionAccounts').mockResolvedValue({
				status: 'AUTHORIZED',
				accountIds: ['adoption-account', 'adoption-plain-account'],
			}),
			jest.spyOn(client, 'getAccountBalances').mockResolvedValue([]),
			jest.spyOn(client, 'getAccountTransactions').mockImplementation(async (providerAccountId) => ({
				transactions: delivered[providerAccountId] ?? [],
				unparseableCount: providerAccountId === 'adoption-account' ? 1 : 0,
			})),
		];
		const synchronize = async () => {
			await connections.update(connection.id, {nextSyncAt: new Date(Date.now() - 1), syncStatus: 'QUEUED'});
			return app.get(BankingSyncService).synchronizeAutomatically(connection.id);
		};

		try {
			expect(await synchronize()).toMatchObject({status: 'PARTIAL', transactionsAdded: 6});
			expect(await bankAccounts.findOneByOrFail({id: account.id})).toMatchObject({
				syncCoveredFrom: null,
				syncCoveredThrough: null,
			});
			const adopted = await transactions.findOneByOrFail({id: twin.id});
			expect(adopted).toMatchObject({
				importId: null,
				statementNumbering: null,
				providerTransactionId: 'provider-adopt-1',
				transactionDate: '2026-03-19',
				bookingDate: '2026-03-20',
				amount: '-25.00000000',
				category: 'GROCERIES',
				categorySource: 'MANUAL',
			});
			expect(adopted.stableIdentityKey).not.toBe(twin.stableIdentityKey);
			const synced = (providerTransactionId: string) =>
				transactions.findOneByOrFail({bankAccountId: account.id, providerTransactionId});
			expect(await transactions.countBy({importId: imported.body.id, id: In(lookAlikes.map(({id}) => id))})).toBe(
				2,
			);
			const lookAlikeSynced = await synced('provider-look-alike-1');
			expect(await transactions.findOneByOrFail({id: coffeeBar.id})).toMatchObject({
				importId: null,
				providerTransactionId: 'provider-group-1',
			});
			expect(await transactions.findOneByOrFail({id: teaHouse.id})).toMatchObject({
				importId: null,
				providerTransactionId: 'provider-group-2',
			});
			const pendingSynced = await synced('provider-pending-1');
			expect(await transactions.findOneByOrFail({id: pharmacy.id})).toMatchObject({importId: imported.body.id});
			expect(await transactions.findOneByOrFail({id: held.id})).toMatchObject({
				importId: imported.body.id,
				providerTransactionId: null,
			});
			expect(await transactions.findOneByOrFail({id: otherPayment.id})).toMatchObject({
				importId: imported.body.id,
				providerTransactionId: null,
				entryReference: 'FILE-ADOPT-6',
			});
			expect(await transactions.countBy({bankAccountId: account.id})).toBe(14);
			expect(await transactions.countBy({bankAccountId: plainAccount.id})).toBe(2);
			expect(await transactions.findOneByOrFail({id: plainRow.id})).toMatchObject({
				providerTransactionId: null,
				bookingDate: '2026-03-21',
				amount: '-60.00000000',
			});
			const otherReferenceSynced = await synced('provider-other-reference-1');
			const questions = async () =>
				(
					(await agent.get(`/bank-imports/${imported.body.id}/doubtful-rows`).expect(200)).body as Array<{
						id: string;
						importedTransactionId: string | null;
						row: {amount: string; bankReference: string | null};
						candidates: Array<{id: string}>;
					}>
				).map(({id, importedTransactionId, row, candidates}) => ({
					id,
					importedTransactionId,
					amount: row.amount,
					bankReference: row.bankReference,
					candidates: candidates.map((candidate) => candidate.id),
				}));
			expect(await questions()).toEqual(
				expect.arrayContaining([
					{
						id: expect.any(String),
						importedTransactionId: lookAlikes[0].id,
						amount: '-15.00',
						bankReference: 'FILE-ADOPT-3',
						candidates: [lookAlikeSynced.id],
					},
					{
						id: expect.any(String),
						importedTransactionId: lookAlikes[1].id,
						amount: '-15.00',
						bankReference: 'FILE-ADOPT-4',
						candidates: [lookAlikeSynced.id],
					},
					{
						id: expect.any(String),
						importedTransactionId: otherPayment.id,
						amount: '-70.00',
						bankReference: 'FILE-ADOPT-6',
						candidates: [otherReferenceSynced.id],
					},
				]),
			);
			expect(await questions()).toHaveLength(3);
			expect(await imports.findOneByOrFail({id: imported.body.id})).toMatchObject({rowsDoubtful: 3});

			await transactions.update({id: held.id}, {categoryStatus: 'COMPLETED'});
			const pendingIndex = delivered['adoption-account'].findIndex(
				({providerTransactionId}) => providerTransactionId === 'provider-pending-1',
			);
			delivered['adoption-account'][pendingIndex] = {
				...delivered['adoption-account'][pendingIndex],
				status: 'BOOK',
				bookingDate: '2026-03-26',
				valueDate: '2026-03-26',
			};
			delivered['adoption-account'].push({
				providerTransactionId: 'provider-late-1',
				amount: '70.00',
				currency: 'EUR',
				creditDebitIndicator: 'DBIT',
				status: 'BOOK',
				transactionDate: '2026-03-22',
				bookingDate: '2026-03-23',
				valueDate: '2026-03-23',
				description: 'Example Florist',
			});
			delivered['adoption-account'].push({
				providerTransactionId: 'provider-late-2',
				amount: '15.00',
				currency: 'EUR',
				creditDebitIndicator: 'DBIT',
				status: 'BOOK',
				transactionDate: '2026-03-19',
				bookingDate: '2026-03-21',
				valueDate: '2026-03-21',
				description: 'Example Kiosk',
			});
			expect(await synchronize()).toMatchObject({status: 'PARTIAL', transactionsAdded: 1});
			const lateLookAlike = await synced('provider-late-2');
			expect(await transactions.findOneByOrFail({id: held.id})).toMatchObject({
				importId: null,
				providerTransactionId: 'provider-held-1',
			});
			expect(await transactions.findOneByOrFail({id: pendingSynced.id})).toMatchObject({
				providerTransactionId: 'provider-pending-1',
				transactionStatus: 'BOOK',
			});
			expect(await transactions.findOneByOrFail({id: otherPayment.id})).toMatchObject({
				importId: null,
				providerTransactionId: 'provider-late-1',
			});
			const asked = await questions();
			expect(asked.map(({importedTransactionId, candidates}) => [importedTransactionId, candidates])).toEqual(
				expect.arrayContaining([
					[lookAlikes[0].id, expect.arrayContaining([lookAlikeSynced.id, lateLookAlike.id])],
					[lookAlikes[1].id, expect.arrayContaining([lookAlikeSynced.id, lateLookAlike.id])],
					[pharmacy.id, [pendingSynced.id]],
				]),
			);
			expect(asked).toHaveLength(3);
			expect(await imports.findOneByOrFail({id: imported.body.id})).toMatchObject({rowsDoubtful: 3});

			const question = (importedTransactionId: string) =>
				asked.find((item) => item.importedTransactionId === importedTransactionId)!;
			const resolve = (importedTransactionId: string, body: object) =>
				agent
					.post(
						`/bank-imports/${imported.body.id}/doubtful-rows/${question(importedTransactionId).id}/resolve`,
					)
					.set('Origin', ORIGIN)
					.send(body);
			await transactions.update(
				{id: lookAlikes[0].id},
				{
					category: 'SHOPPING',
					categorySource: 'MANUAL',
					categoryStatus: 'COMPLETED',
					ownTransferOverride: 'UNMARKED',
					leftOutOfTotals: true,
					note: 'Example note',
				},
			);
			const trip = (await agent.post('/tags').set('Origin', ORIGIN).send({name: 'Example trip'}).expect(201))
				.body as Tag;
			await agent
				.put(`/bank-transactions/${lookAlikes[0].id}/tags`)
				.set('Origin', ORIGIN)
				.send({tagIds: [trip.id]})
				.expect(200);
			await transactions.update(
				{id: pharmacy.id},
				{
					category: 'SHOPPING',
					categorySource: 'MANUAL',
					categoryStatus: 'COMPLETED',
					ownTransferOverride: 'UNMARKED',
				},
			);
			const before = await imports.findOneByOrFail({id: imported.body.id});
			await resolve(lookAlikes[0].id, {decision: 'duplicate', transactionId: pendingSynced.id}).expect(400);
			const readImported = Repository.prototype.findOne;
			let edit: Promise<{affected?: number}> | undefined;
			const editing = jest.spyOn(Repository.prototype, 'findOne').mockImplementation(async function (
				this: Repository<BankTransaction>,
				options,
			) {
				const found = await readImported.call(this, options);
				if (!edit && (found as BankTransaction | null)?.id === lookAlikes[0].id) {
					edit = transactions.update({id: lookAlikes[0].id}, {category: 'GROCERIES'});
					await new Promise((resolve) => setTimeout(resolve, 300));
				}
				return found;
			});
			let same: Awaited<ReturnType<typeof resolve>>;
			try {
				same = await resolve(lookAlikes[0].id, {
					decision: 'duplicate',
					transactionId: lookAlikeSynced.id,
				}).expect(200);
			} finally {
				editing.mockRestore();
			}
			expect((await edit)?.affected).toBe(0);
			expect(same.body).toMatchObject({
				rowsAdded: before.rowsAdded - 1,
				rowsAlreadyPresent: before.rowsAlreadyPresent + 1,
				rowsDoubtful: 2,
			});
			expect(await transactions.findOneBy({id: lookAlikes[0].id})).toBeNull();
			expect(await transactions.findOneByOrFail({id: lookAlikeSynced.id})).toMatchObject({
				category: 'SHOPPING',
				categorySource: 'MANUAL',
				ownTransferOverride: 'UNMARKED',
				leftOutOfTotals: true,
				note: 'Example note',
			});
			expect((await agent.get(`/bank-transactions/${lookAlikeSynced.id}`).expect(200)).body.tags).toEqual([trip]);
			const different = await resolve(lookAlikes[1].id, {decision: 'new'}).expect(200);
			expect(different.body).toMatchObject({
				rowsAdded: before.rowsAdded - 1,
				rowsAlreadyPresent: before.rowsAlreadyPresent + 1,
				rowsDoubtful: 1,
			});
			expect(await transactions.findOneByOrFail({id: lookAlikes[1].id})).toMatchObject({
				importId: imported.body.id,
			});
			const read = Repository.prototype.findOne;
			const racing = jest.spyOn(Repository.prototype, 'findOne').mockImplementation(async function (
				this: Repository<BankTransaction>,
				options,
			) {
				const found = await read.call(this, options);
				if ((found as BankTransaction | null)?.id === pendingSynced.id) {
					await transactions.update(
						{id: pendingSynced.id},
						{
							category: 'HEALTH',
							categorySource: 'MANUAL',
							categoryStatus: 'COMPLETED',
							ownTransferOverride: 'MARKED',
						},
					);
				}
				return found;
			});
			try {
				await resolve(pharmacy.id, {decision: 'duplicate', transactionId: pendingSynced.id}).expect(200);
			} finally {
				racing.mockRestore();
			}
			expect(await transactions.findOneBy({id: pharmacy.id})).toBeNull();
			expect(await transactions.findOneByOrFail({id: pendingSynced.id})).toMatchObject({
				category: 'HEALTH',
				categorySource: 'MANUAL',
				ownTransferOverride: 'MARKED',
			});
			await resolve(pharmacy.id, {decision: 'new'}).expect(409, refusal(409, 'row_answered'));
			expect(await questions()).toEqual([]);
		} finally {
			for (const spy of spies) spy.mockRestore();
		}

		await agent.delete(`/bank-imports/${imported.body.id}`).set('Origin', ORIGIN).expect(204);

		expect(await transactions.findOneBy({id: kept.id})).toBeNull();
		expect(await transactions.findOneBy({id: lookAlikes[1].id})).toBeNull();
		const left = await transactions.find({where: {bankAccountId: account.id}});
		expect(Object.fromEntries(left.map(({id, providerTransactionId}) => [providerTransactionId, id]))).toEqual({
			'provider-late-1': otherPayment.id,
			'provider-other-reference-1': expect.any(String),
			'provider-held-1': held.id,
			'provider-pending-1': expect.any(String),
			'provider-adopt-1': twin.id,
			'provider-look-alike-1': expect.any(String),
			'provider-group-1': coffeeBar.id,
			'provider-group-2': teaHouse.id,
			'provider-new-1': expect.any(String),
			'provider-late-2': expect.any(String),
			'provider-group-3': expect.any(String),
		});
		expect(left).toHaveLength(11);
	});

	it('sweeps imported rows sync never sent off the days it is final for, moving their edits, and never sweeps a row the owner added', async () => {
		const {owner, agent} = await createOwner();
		const connection = await fixtures.createConnection(owner, {
			providerSessionId: app.get(BankingEncryptionService).encrypt('file-import-sweep-session'),
			consentValidUntil: new Date(Date.now() + 60 * 60 * 1000),
		});
		const [account] = await fixtures.createBankAccounts(connection, [
			{iban: EXAMPLE_IBAN, providerAccountId: 'sweep-account'},
		]);
		const entry = (amount: string, bookingDate: string, info: string, reference?: string) => ({
			amount,
			bookingDate,
			info,
			...(reference ? {reference} : {}),
		});
		const imported = await drop(agent, [
			Buffer.from(
				camt053([
					{
						entries: [
							entry('12.00', '2026-03-04', 'Example Early', 'FILE-SWEEP-1'),
							entry('12.00', '2026-03-04', 'Example Early', 'FILE-SWEEP-2'),
							entry('9.00', '2026-03-09', 'Example Margin', 'FILE-SWEEP-3'),
							entry('9.50', '2026-03-10', 'Example Edge', 'FILE-SWEEP-4'),
							entry('25.00', '2026-03-15', 'Example Shop', 'FILE-SWEEP-5'),
							entry('15.00', '2026-03-18', 'Example Kiosk', 'FILE-SWEEP-6'),
							entry('15.00', '2026-03-18', 'Example Kiosk Corner', 'FILE-SWEEP-7'),
							entry('40.00', '2026-03-20', 'Example Pharmacy', 'FILE-SWEEP-8'),
							entry('0.40', '2026-03-22', 'Example Pocket'),
							entry('5.00', '2026-03-26', 'Example Late', 'FILE-SWEEP-10'),
							entry('5.00', '2026-03-26', 'Example Late', 'FILE-SWEEP-12'),
						],
					},
				]),
			),
		]).expect(201);
		const importId = imported.body.id as string;
		const importedRow = (reference: string) => transactions.findOneByOrFail({importId, entryReference: reference});
		const [early1, early2, margin, edge, shop, kiosk1, kiosk2, pharmacy, late, lateTwin] = await Promise.all(
			['1', '2', '3', '4', '5', '6', '7', '8', '10', '12'].map((n) => importedRow(`FILE-SWEEP-${n}`)),
		);
		const pocket = await transactions.findOneByOrFail({importId, amount: '-0.40000000'});
		await transactions.update(
			{id: kiosk1.id},
			{
				category: 'SHOPPING',
				categorySource: 'MANUAL',
				categoryStatus: 'COMPLETED',
				ownTransferOverride: 'UNMARKED',
			},
		);
		await transactions.update(
			{id: kiosk2.id},
			{category: 'HEALTH', categorySource: 'MANUAL', categoryStatus: 'COMPLETED'},
		);
		await transactions.update({id: pocket.id}, {leftOutOfTotals: true, note: 'Example note'});
		const pocketTag = (await agent.post('/tags').set('Origin', ORIGIN).send({name: 'Example pocket'}).expect(201))
			.body as Tag;
		await agent
			.put(`/bank-transactions/${pocket.id}/tags`)
			.set('Origin', ORIGIN)
			.send({tagIds: [pocketTag.id]})
			.expect(200);
		await agent
			.put(`/bank-transactions/${pharmacy.id}/tags`)
			.set('Origin', ORIGIN)
			.send({tagIds: [pocketTag.id]})
			.expect(200);
		await transactions.update(
			{id: pharmacy.id},
			{
				category: 'SHOPPING',
				categorySource: 'MANUAL',
				categoryStatus: 'COMPLETED',
				ownTransferOverride: 'MARKED',
				leftOutOfTotals: true,
			},
		);
		const storedPharmacy = await fixtures.createTransaction(account, {
			amount: '-40.00',
			bookingDate: '2026-03-21',
			valueDate: '2026-03-21',
		});
		await transactions.update(
			{id: storedPharmacy.id},
			{category: 'HEALTH', categorySource: 'MANUAL', categoryStatus: 'COMPLETED'},
		);
		const storedEdge = await fixtures.createTransaction(account, {
			amount: '-9.50',
			bookingDate: '2026-03-11',
			valueDate: '2026-03-11',
		});
		const hides = app.get(DataSource).getRepository(RecurringSeriesHide);
		const elsewhere = '00000000-0000-4000-8000-000000000001';
		const hide = await hides.save({
			accountId: owner.id,
			seriesKey: 'example-sweep-series',
			transactionIds: [kiosk1.id, pocket.id, edge.id, elsewhere],
		});

		const booked = (id: string, amount: string, day: string, description: string): EnableBankingTransaction => ({
			providerTransactionId: id,
			amount,
			currency: 'EUR',
			creditDebitIndicator: 'DBIT',
			status: 'BOOK',
			transactionDate: day,
			bookingDate: day,
			valueDate: day,
			description,
		});
		const delivered: EnableBankingTransaction[] = [
			{
				...booked('provider-sweep-salary', '900.00', '2026-03-01', 'Example Employer'),
				creditDebitIndicator: 'CRDT',
			},
			booked('provider-sweep-early', '12.00', '2026-03-04', 'Example Early'),
			booked('provider-sweep-shop', '25.00', '2026-03-15', 'Example Shop'),
			booked('provider-sweep-kiosk', '15.00', '2026-03-18', 'Example Kiosk'),
			{
				...booked('provider-sweep-pending', '7.00', '2026-03-26', 'Example Pending'),
				status: 'PDNG',
				entryReference: 'PROVIDER-SWEEP-PENDING',
			},
		];
		let unreadable = 1;
		const client = app.get(EnableBankingClient);
		const spies = [
			jest
				.spyOn(client, 'getSessionAccounts')
				.mockResolvedValue({status: 'AUTHORIZED', accountIds: ['sweep-account']}),
			jest.spyOn(client, 'getAccountBalances').mockResolvedValue([]),
			jest.spyOn(client, 'getAccountTransactions').mockImplementation(async () => ({
				transactions: delivered,
				unparseableCount: unreadable,
			})),
		];
		const synchronize = async () => {
			await connections.update(connection.id, {nextSyncAt: new Date(Date.now() - 1), syncStatus: 'QUEUED'});
			return app.get(BankingSyncService).synchronizeAutomatically(connection.id);
		};
		const openQuestions = async () =>
			(
				(await agent.get(`/bank-imports/${importId}/doubtful-rows`).expect(200)).body as Array<{
					importedTransactionId: string | null;
				}>
			).map(({importedTransactionId}) => importedTransactionId);
		const listed = async () =>
			(await agent.get(`/bank-imports/${importId}/never-sent-rows`).expect(200)).body as BankImportNeverSentRow[];

		try {
			expect(await synchronize()).toMatchObject({status: 'PARTIAL'});
			expect(await transactions.findOneByOrFail({id: shop.id})).toMatchObject({importId: null});
			expect((await openQuestions()).sort()).toEqual([early1.id, early2.id, kiosk1.id, kiosk2.id].sort());
			expect(await imports.findOneByOrFail({id: importId})).toMatchObject({rowsDoubtful: 4});
			const asked = (await agent.get(`/bank-imports/${importId}/doubtful-rows`).expect(200)).body as Array<{
				id: string;
				importedTransactionId: string | null;
			}>;
			await agent
				.post(
					`/bank-imports/${importId}/doubtful-rows/${asked.find(({importedTransactionId}) => importedTransactionId === kiosk2.id)!.id}/resolve`,
				)
				.set('Origin', ORIGIN)
				.send({decision: 'new'})
				.expect(200);
			const before = await imports.findOneByOrFail({id: importId});
			expect(before).toMatchObject({rowsDoubtful: 3});

			unreadable = 0;
			await bankAccounts.update({id: account.id}, {transactionsFetchedThrough: null});
			delivered.push(booked('provider-sweep-late', '5.00', '2026-03-26', 'Example Late'));
			expect(await synchronize()).toMatchObject({status: 'SUCCEEDED'});
			expect(await bankAccounts.findOneByOrFail({id: account.id})).toMatchObject({syncCoveredFrom: '2026-03-02'});
			const synced = (providerTransactionId: string) =>
				transactions.findOneByOrFail({bankAccountId: account.id, providerTransactionId});
			const kioskSynced = await synced('provider-sweep-kiosk');

			for (const removed of [edge, kiosk1, pharmacy, pocket]) {
				expect(await transactions.findOneBy({id: removed.id})).toBeNull();
			}
			for (const kept of [early1, early2, margin, late, lateTwin]) {
				expect(await transactions.findOneByOrFail({id: kept.id})).toMatchObject({importId});
			}
			expect(await transactions.findOneByOrFail({id: kiosk2.id})).toMatchObject({
				importId,
				category: 'HEALTH',
				categorySource: 'MANUAL',
			});
			expect(await transactions.findOneByOrFail({id: shop.id})).toMatchObject({
				importId: null,
				providerTransactionId: 'provider-sweep-shop',
			});
			expect(await transactions.findOneByOrFail({id: kioskSynced.id})).toMatchObject({
				category: 'SHOPPING',
				categorySource: 'MANUAL',
				ownTransferOverride: 'UNMARKED',
				leftOutOfTotals: false,
			});
			expect(await transactions.findOneByOrFail({id: storedPharmacy.id})).toMatchObject({
				category: 'HEALTH',
				categorySource: 'MANUAL',
				ownTransferOverride: 'MARKED',
				leftOutOfTotals: true,
			});
			expect((await agent.get(`/bank-transactions/${storedPharmacy.id}`).expect(200)).body.tags).toEqual([
				pocketTag,
			]);
			expect((await hides.findOneByOrFail({id: hide.id})).transactionIds).toEqual([
				kioskSynced.id,
				storedEdge.id,
				elsewhere,
			]);
			expect(await transactions.findOneByOrFail({id: storedEdge.id})).toMatchObject({
				category: null,
				ownTransferOverride: null,
			});
			expect((await openQuestions()).sort()).toEqual([early1.id, early2.id].sort());
			expect(await imports.findOneByOrFail({id: importId})).toMatchObject({
				rowsDoubtful: 2,
				rowsAdded: before.rowsAdded - 4,
				rowsRemovedBySync: 4,
			});
			const removedRows = await listed();
			expect(
				removedRows
					.map(({kind, row}) => [kind, row.bookingDate, row.amount, row.bankReference])
					.sort((left, right) => `${left[1]}${left[3]}`.localeCompare(`${right[1]}${right[3]}`)),
			).toEqual([
				['removed_by_sync', '2026-03-10', '-9.50', 'FILE-SWEEP-4'],
				['removed_by_sync', '2026-03-18', '-15.00', 'FILE-SWEEP-6'],
				['removed_by_sync', '2026-03-20', '-40.00', 'FILE-SWEEP-8'],
				['removed_by_sync', '2026-03-22', '-0.40', null],
			]);
			expect(removedRows.map(({row}) => row.bookingDate)).toEqual([
				'2026-03-10',
				'2026-03-18',
				'2026-03-20',
				'2026-03-22',
			]);
			const list = (await agent.get('/bank-imports').expect(200)).body as BankImportList;
			expect(list.imports.find(({id}) => id === importId)).toMatchObject({rowsRemovedBySync: 4});

			const addBack = (rowIds: string[]) =>
				agent.post(`/bank-imports/${importId}/never-sent-rows/add`).set('Origin', ORIGIN).send({rowIds});
			const unknownIds = (count: number) =>
				Array.from({length: count}, (_, index) => `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`);
			await addBack(unknownIds(501)).expect(400);
			await addBack(unknownIds(500)).expect(404, refusal(404, 'row_not_found'));
			expect(await imports.findOneByOrFail({id: importId})).toMatchObject({rowsRemovedBySync: 4});

			const keptTag = (await agent.post('/tags').set('Origin', ORIGIN).send({name: 'Example kept'}).expect(201))
				.body as Tag;
			await agent
				.post(`/tags/${pocketTag.id}/merge`)
				.set('Origin', ORIGIN)
				.send({intoTagId: keptTag.id})
				.expect(200);

			const removedPharmacy = removedRows.find(({row}) => row.bankReference === 'FILE-SWEEP-8')!;
			const removedPocket = removedRows.find(({row}) => row.bankReference === null)!;
			const addedBack = await agent
				.post(`/bank-imports/${importId}/never-sent-rows/add`)
				.set('Origin', ORIGIN)
				.send({rowIds: [removedPharmacy.id, removedPocket.id]})
				.expect(200);
			expect(addedBack.body).toMatchObject({rowsAdded: before.rowsAdded - 2, rowsRemovedBySync: 2});
			const pharmacyBack = await transactions.findOneByOrFail({importId, entryReference: 'FILE-SWEEP-8'});
			expect(pharmacyBack).toMatchObject({
				category: 'SHOPPING',
				categorySource: 'MANUAL',
				ownTransferOverride: 'MARKED',
				leftOutOfTotals: true,
			});
			const pocketBack = await transactions.findOneByOrFail({importId, amount: '-0.40000000'});
			expect(pocketBack).toMatchObject({leftOutOfTotals: true, note: 'Example note'});
			expect((await agent.get(`/bank-transactions/${pocketBack.id}`).expect(200)).body.tags).toEqual([keptTag]);
			expect((await listed()).map(({row}) => row.bankReference)).toEqual(['FILE-SWEEP-4', 'FILE-SWEEP-6']);

			const later = await drop(agent, [
				Buffer.from(camt053([{entries: [entry('30.00', '2026-03-24', 'Example Gift', 'FILE-SWEEP-11')]}])),
			]).expect(201);
			expect(later.body).toMatchObject({rowsAdded: 0, rowsNotInBank: 1});
			const [gift] = (await agent.get(`/bank-imports/${later.body.id}/never-sent-rows`).expect(200))
				.body as BankImportNeverSentRow[];
			await agent
				.post(`/bank-imports/${later.body.id}/never-sent-rows/add`)
				.set('Origin', ORIGIN)
				.send({rowIds: [gift.id]})
				.expect(200);
			const giftAdded = await transactions.findOneByOrFail({importId: later.body.id});

			expect(await synchronize()).toMatchObject({status: 'SUCCEEDED'});
			for (const added of [pharmacyBack, pocketBack, giftAdded, kiosk2]) {
				expect(await transactions.findOneByOrFail({id: added.id})).toMatchObject({importId: added.importId});
			}
			expect(await imports.findOneByOrFail({id: importId})).toMatchObject({rowsRemovedBySync: 2});
		} finally {
			for (const spy of spies) spy.mockRestore();
		}

		await agent.delete(`/bank-imports/${importId}`).set('Origin', ORIGIN).expect(204);
		expect(await imports.findOneBy({id: importId})).toBeNull();
		expect(await doubtfulRows.countBy({importId})).toBe(0);
		expect(await transactions.countBy({importId})).toBe(0);
	});

	async function rowsOfAnotherBanksImport() {
		const {owner, agent} = await createOwner();
		const bankA = await fixtures.createConnection(owner, {nextSyncAt: new Date('2030-01-01T00:00:00.000Z')});
		const bankB = await fixtures.createConnection(owner, {
			aspspName: 'Example Bank',
			providerSessionId: app.get(BankingEncryptionService).encrypt('file-import-race-session'),
			consentValidUntil: new Date(Date.now() + 60 * 60 * 1000),
		});
		const account = await fixtures.createBankAccount(bankA, {
			iban: EXAMPLE_IBAN,
			providerAccountId: 'race-account',
		});
		const imported = await drop(agent, [
			Buffer.from(
				camt053([
					{
						entries: [
							{
								amount: '25.00',
								bookingDate: '2026-03-15',
								info: 'Example Shop',
								reference: 'FILE-RACE-1',
							},
						],
					},
				]),
			),
		]).expect(201);
		const importId = imported.body.id as string;
		const row = await transactions.findOneByOrFail({importId});
		await bankAccounts.update(account.id, {bankConnection: {id: bankB.id}});

		const booked = (id: string, amount: string, day: string): EnableBankingTransaction => ({
			providerTransactionId: id,
			amount,
			currency: 'EUR',
			creditDebitIndicator: 'DBIT',
			status: 'BOOK',
			transactionDate: day,
			bookingDate: day,
			valueDate: day,
			description: 'Example Bakery',
		});
		const delivered: EnableBankingTransaction[] = [
			{...booked('provider-race-salary', '900.00', '2026-03-01'), creditDebitIndicator: 'CRDT'},
			booked('provider-race-bakery', '3.00', '2026-03-20'),
			{...booked('provider-race-pending', '7.00', '2026-03-26'), status: 'PDNG'},
		];
		let unreadable = 1;
		const client = app.get(EnableBankingClient);
		const spies = [
			jest
				.spyOn(client, 'getSessionAccounts')
				.mockResolvedValue({status: 'AUTHORIZED', accountIds: ['race-account']}),
			jest.spyOn(client, 'getAccountBalances').mockResolvedValue([]),
			jest
				.spyOn(client, 'getAccountTransactions')
				.mockImplementation(async () => ({transactions: delivered, unparseableCount: unreadable})),
		];
		const syncBankB = async () => {
			await connections.update(bankB.id, {nextSyncAt: new Date(Date.now() - 1), syncStatus: 'QUEUED'});
			return app.get(BankingSyncService).synchronizeAutomatically(bankB.id);
		};
		try {
			expect(await syncBankB()).toMatchObject({status: 'PARTIAL'});
		} catch (error) {
			spies.forEach((spy) => spy.mockRestore());
			throw error;
		}
		const bakery = await transactions.findOneByOrFail({providerTransactionId: 'provider-race-bakery'});
		await transactions.update(bakery.id, {importId, providerTransactionId: null});
		unreadable = 0;
		await bankAccounts.update(account.id, {transactionsFetchedThrough: null});
		return {
			importId,
			rowId: row.id,
			bakeryId: bakery.id,
			syncBankB,
			removeBankA: () =>
				agent
					.delete(`/bank-connections/${bankA.id}`)
					.send({confirmation: 'DELETE'})
					.then((reply) => reply),
			restore: () => spies.forEach((spy) => spy.mockRestore()),
		};
	}

	it("lets a sync take over and sweep rows of another bank's import while that bank is removed, the removal waiting for the sync", async () => {
		const {importId, rowId, bakeryId, syncBankB, removeBankA, restore} = await rowsOfAnotherBanksImport();
		const sweep = pauseNext(app.get(ImportedRowRecordsService), 'recordTakenOver');
		try {
			const sync = syncBankB();
			await sweep.reached;
			const removal = removeBankA();
			await waitFor(
				() => lockWaits(dataSource),
				(waiting) => waiting > 0,
			);
			sweep.release();

			expect(await sync).toMatchObject({status: 'SUCCEEDED'});
			expect((await removal).status).toBe(204);
		} finally {
			sweep.release();
			sweep.restore();
			restore();
		}
		expect(await transactions.findOneBy({id: rowId})).toBeNull();
		expect(await transactions.findOneByOrFail({id: bakeryId})).toMatchObject({
			importId: null,
			providerTransactionId: 'provider-race-bakery',
		});
		expect(await imports.countBy({id: importId})).toBe(0);
		expect(await doubtfulRows.countBy({importId})).toBe(0);
	});

	it("lets a sync that reaches a row of another bank's import while that bank is being removed wait for the removal, and keep the row the import left", async () => {
		const {importId, rowId, syncBankB, removeBankA, restore} = await rowsOfAnotherBanksImport();
		const removing = pauseNext(app.get(FileAccountBalanceService), 'recomputeAll');
		try {
			const removal = removeBankA();
			await removing.reached;
			const sync = syncBankB();
			await waitFor(
				() => lockWaits(dataSource),
				(waiting) => waiting > 0,
			);
			removing.release();

			expect((await removal).status).toBe(204);
			expect(await sync).toMatchObject({status: 'SUCCEEDED'});
		} finally {
			removing.release();
			removing.restore();
			restore();
		}
		expect(await imports.countBy({id: importId})).toBe(0);
		expect(await transactions.findOneByOrFail({id: rowId})).toMatchObject({importId: null});
	});

	it('never lets a pending sync row take over an imported row, not even one equal to it in every identity field', async () => {
		const {owner, agent} = await createOwner();
		const connection = await fixtures.createConnection(owner, {
			providerSessionId: app.get(BankingEncryptionService).encrypt('file-import-pending-session'),
			consentValidUntil: new Date(Date.now() + 60 * 60 * 1000),
		});
		const [account] = await fixtures.createBankAccounts(connection, [
			{iban: EXAMPLE_IBAN, providerAccountId: 'pending-account'},
		]);
		const imported = await drop(agent, [
			Buffer.from(camt053([{entries: [{amount: '1.00', bookingDate: '2026-05-01', info: 'Example Shop'}]}])),
		]).expect(201);
		const pending = {
			providerTransactionId: 'provider-pending-equal',
			entryReference: 'PROVIDER-PENDING-EQUAL',
			amount: '44.00',
			currency: 'EUR',
			creditDebitIndicator: 'DBIT' as const,
			status: 'PDNG',
			transactionDate: '2026-05-04',
			bookingDate: '2026-05-04',
			valueDate: '2026-05-04',
			description: 'Example Bakery',
		};
		const client = app.get(EnableBankingClient);
		const spies = [
			jest.spyOn(client, 'getSessionAccounts').mockResolvedValue({
				status: 'AUTHORIZED',
				accountIds: ['pending-account'],
			}),
			jest.spyOn(client, 'getAccountBalances').mockResolvedValue([]),
			jest
				.spyOn(client, 'getAccountTransactions')
				.mockResolvedValue({transactions: [pending], unparseableCount: 0}),
		];
		const synchronize = async () => {
			await connections.update(connection.id, {nextSyncAt: new Date(Date.now() - 1), syncStatus: 'QUEUED'});
			return app.get(BankingSyncService).synchronizeAutomatically(connection.id);
		};
		try {
			expect(await synchronize()).toMatchObject({status: 'SUCCEEDED', transactionsAdded: 1});
			const stored = await transactions.findOneByOrFail({providerTransactionId: 'provider-pending-equal'});
			await transactions.update(stored.id, {
				importId: imported.body.id,
				transactionStatus: 'BOOK',
				providerTransactionId: null,
			});

			expect(await synchronize()).toMatchObject({status: 'SUCCEEDED', transactionsAdded: 1});
			expect(await transactions.findOneByOrFail({id: stored.id})).toMatchObject({
				importId: imported.body.id,
				transactionStatus: 'BOOK',
				providerTransactionId: null,
			});
			expect(await transactions.findOneByOrFail({providerTransactionId: 'provider-pending-equal'})).toMatchObject(
				{transactionStatus: 'PDNG', importId: null},
			);
			expect(await transactions.countBy({bankAccountId: account.id})).toBe(3);
		} finally {
			for (const spy of spies) spy.mockRestore();
		}
	});

	it("lets a sync take over imported rows by date when the bank's references are never the file's", async () => {
		const {owner, agent} = await createOwner();
		const connection = await fixtures.createConnection(owner, {
			providerSessionId: app.get(BankingEncryptionService).encrypt('file-import-fallback-session'),
			consentValidUntil: new Date(Date.now() + 60 * 60 * 1000),
		});
		const [account] = await fixtures.createBankAccounts(connection, [
			{iban: EXAMPLE_IBAN, providerAccountId: 'fallback-account'},
		]);
		const payments = Array.from({length: 21}, (_, day) => ({
			amount: `${201 + day}.00`,
			bookingDate: `2026-04-${String(day + 1).padStart(2, '0')}`,
		}));
		const imported = await drop(agent, [
			Buffer.from(
				camt053([
					{
						entries: payments.map(({amount, bookingDate}, day) => ({
							amount,
							bookingDate,
							reference: `FILE-FB-${day}`,
							info: 'Example Shop',
						})),
					},
				]),
			),
		]).expect(201);
		const client = app.get(EnableBankingClient);
		const spies = [
			jest.spyOn(client, 'getSessionAccounts').mockResolvedValue({
				status: 'AUTHORIZED',
				accountIds: ['fallback-account'],
			}),
			jest.spyOn(client, 'getAccountBalances').mockResolvedValue([]),
			jest.spyOn(client, 'getAccountTransactions').mockResolvedValue({
				transactions: payments.map(({amount, bookingDate}, day) => ({
					providerTransactionId: `provider-fb-${day}`,
					entryReference: `PROVIDER-FB-${day}`,
					amount,
					currency: 'EUR',
					creditDebitIndicator: 'DBIT' as const,
					status: 'BOOK',
					transactionDate: bookingDate,
					bookingDate,
					valueDate: bookingDate,
					description: 'Example Shop',
				})),
				unparseableCount: 0,
			}),
		];
		try {
			await connections.update(connection.id, {nextSyncAt: new Date(Date.now() - 1), syncStatus: 'QUEUED'});
			expect(await app.get(BankingSyncService).synchronizeAutomatically(connection.id)).toMatchObject({
				status: 'SUCCEEDED',
				transactionsAdded: 0,
			});
		} finally {
			for (const spy of spies) spy.mockRestore();
		}

		expect(await transactions.countBy({bankAccountId: account.id})).toBe(21);
		expect(await transactions.countBy({importId: imported.body.id})).toBe(0);
		expect(await doubtfulRows.countBy({importId: imported.body.id})).toBe(0);
	});

	it.each([
		{
			name: 'a file that is not a statement',
			files: () => [ARCHIVE, Buffer.from('Example notes\nmore notes\n')],
			status: 415,
			code: 'unsupported_format',
			message:
				"Wisp can't read this file. It isn't a statement format Wisp knows yet. Supported files lists the formats it reads. Nothing was imported.",
			file: 2,
		},
		{
			name: 'a table in no layout Wisp knows',
			files: () => [ARCHIVE, Buffer.from('Date,Amount\n2026-03-02,1.00\n')],
			status: 422,
			code: 'layout_unknown',
			message:
				"Wisp doesn't know this file's layout yet. Try another export format from your bank, such as CAMT.053 or MT940. Nothing was imported.",
			file: 2,
		},
		{
			name: 'an old binary Excel file',
			files: () => [Buffer.concat([Buffer.from('d0cf11e0a1b11ae1', 'hex'), Buffer.alloc(504)])],
			status: 415,
			code: 'legacy_xls_not_supported',
			message:
				"Old Excel files aren't supported. Download the statement as CAMT.053, MT940, CSV or an Excel .xlsx file instead. Nothing was imported.",
			file: 1,
		},
		{
			name: 'a PDF statement',
			files: () => [ARCHIVE, Buffer.from('%PDF-1.7\nDate,Amount\n2026-03-02,1.00\n%%EOF\n')],
			status: 415,
			code: 'pdf_not_supported',
			message:
				"PDF statements can't be read yet. Download the statement from your bank as CSV, CAMT.053, MT940, OFX or an Excel .xlsx file instead. Nothing was imported.",
			file: 2,
		},
		{
			name: "a file with a bank's CSV header whose dates are written another way",
			files: () => [ARCHIVE, Buffer.from(ING_CSV.toString('utf8').replace('"20260305"', '"05-03-2026"'))],
			status: 422,
			code: 'layout_not_recognized',
			message:
				"This file doesn't look the way your bank's exports usually do. Try exporting it again, or use CAMT.053 or MT940 if your bank offers them. Nothing was imported.",
			file: 2,
			layout: 'ing-nl',
		},
		{
			name: 'XML that declares entities',
			files: () => [
				Buffer.from(
					camt053([{entries: [{amount: '1.00', info: '&a;'}]}]).replace(
						'<?xml version="1.0" encoding="UTF-8"?>',
						'<?xml version="1.0"?><!DOCTYPE Document [<!ENTITY a "example">]>',
					),
				),
			],
			status: 422,
			code: 'parse_failed',
			message:
				"This file couldn't be read. Something in it doesn't add up. Download it again from your bank and retry. Nothing was imported.",
			file: 1,
		},
		{
			name: 'an archive that unpacks past the limit',
			files: () => [
				createZip([
					{
						name: 'statement.xml',
						content: Buffer.alloc(0),
						deflated: deflateRawSync(Buffer.alloc(60 * 1024 * 1024)),
						declaredSize: 100,
					},
				]),
			],
			status: 413,
			code: 'archive_too_large',
			message: 'This file is too large. Export shorter periods and import them together. Nothing was imported.',
			file: 1,
		},
		{
			name: 'a file over 10 MB',
			files: () => [ARCHIVE, Buffer.alloc(10 * 1024 * 1024 + 1, 0x20)],
			status: 413,
			code: 'file_too_large',
			message:
				'This file is too large. A file can be at most 10 MB. Export shorter periods and import them together. Nothing was imported.',
			beforeReading: true,
			file: 2,
		},
		{
			name: 'files under 10 MB each that are over 25 MB together',
			files: () => Array.from({length: 3}, () => Buffer.alloc(9 * 1024 * 1024, 0x20)),
			status: 413,
			code: 'drop_too_large',
			message:
				'These files are too large together. One import can be at most 25 MB. Import them in smaller batches. Nothing was imported.',
			beforeReading: true,
			file: null,
		},
		{
			name: 'more than 20 files',
			files: () => Array.from({length: 21}, () => ARCHIVE),
			status: 422,
			code: 'too_many_files',
			message:
				'Too many files at once. One import can hold 20 files. Import them in smaller batches. Nothing was imported.',
			beforeReading: true,
			file: null,
		},
	])('refuses $name and imports nothing', async ({files, status, code, file, layout, message, beforeReading}) => {
		const {owner, agent} = await createOwner();

		const response = await drop(agent, files(), {bankId: 'ing-nl'}).expect(status);

		expect(response.body).toMatchObject({code, file, message});
		expect(response.body.layout).toBe(layout);
		expect(await fileConnection(owner)).toBeNull();
		expect(await imports.countBy({accountId: owner.id})).toBe(0);
		expect(await missesOf(owner)).toEqual(
			beforeReading ? [] : [{bankId: 'ing-nl', outcome: 'refused', refusalCode: code}],
		);
	});

	it('imports a drop just under 25 MB together', async () => {
		const {owner, agent} = await createOwner();
		const size = Math.floor(MAX_DROP_BYTES / STATEMENT_FILES.length) - 4096;
		const padded = STATEMENT_FILES.map((file) => Buffer.concat([file, Buffer.alloc(size - file.length, 0x0a)]));
		expect(padded.reduce((total, file) => total + file.length, 0)).toBeGreaterThan(MAX_DROP_BYTES - 16 * 1024);

		const response = await drop(agent, padded).expect(201);

		expect(response.body).toMatchObject({filesCount: 3, rowsParsed: 7, rowsAdded: 7});
		expect(await ownerRows(owner)).toHaveLength(7);
	});

	it('refuses a drop that grows past 25 MB as it streams in, with no length declared, and writes nothing', async () => {
		const {owner, cookie} = await createOwner();
		const upload = await openUpload(
			cookie,
			Array.from({length: 3}, () => Buffer.alloc(9 * 1024 * 1024, 0x20)),
			{declareLength: false},
		);

		upload.finish();

		expect(await upload.reply).toMatchObject({status: 413, body: {code: 'drop_too_large', file: null}});
		expect(await fileConnection(owner)).toBeNull();
		expect(await imports.countBy({accountId: owner.id})).toBe(0);
	});

	it('reads at most two uploads at once, in arrival order, and lets a waiting upload whose client left go', async () => {
		const {agent, cookie} = await createOwner();
		const slots = watchUploadSlots();
		try {
			const first = await openUpload(cookie, [STATEMENT_FILES[0]]);
			await slots.asked(1);
			const second = await openUpload(cookie, [STATEMENT_FILES[1]]);
			await slots.asked(2);
			await Promise.all(slots.waits);
			const third = await openUpload(cookie, [STATEMENT_FILES[2]]);
			third.finish();
			await slots.asked(3);
			const leaving = await openUpload(cookie, [CAMT_FILES[3]]);
			await slots.asked(4);
			leaving.leave();
			await expect(slots.waits[3]).rejects.toThrow();
			const fifth = await openUpload(cookie, [MT940_FILE]);
			fifth.finish();
			await slots.asked(5);
			expect(await hasSettled(slots.waits[2])).toBe(false);
			expect(await hasSettled(slots.waits[4])).toBe(false);

			first.finish();
			expect(await first.reply).toMatchObject({status: 201});
			expect(await third.reply).toMatchObject({status: 201});
			second.finish();
			expect(await second.reply).toMatchObject({status: 201});
			expect(await fifth.reply).toMatchObject({status: 201});
		} finally {
			slots.restore();
		}

		await Promise.all([drop(agent, [TXT_FILE]).expect(201), drop(agent, [CAMT_FILES[3]]).expect(201)]);
	});

	it('works out no columns while the column mapper is off', async () => {
		const {owner, agent} = await createOwner();
		const table = Buffer.from('Date,Amount\n2026-03-02,1.00\n');

		await agent.get('/bank-imports').expect(200, {imports: [], mapper: false});
		const refused = await agent
			.post('/bank-imports/layout-proposals')
			.set('Origin', ORIGIN)
			.attach('files', table, 'upload-0.bin')
			.expect(503);

		expect(refused.body).toMatchObject({code: 'mapper_unavailable', file: 1});
		expect(await app.get(getRepositoryToken(BankImportLayoutProposal)).countBy({accountId: owner.id})).toBe(0);
	});

	it('asks for at least one file', async () => {
		const {agent} = await createOwner();

		const refused = await agent
			.post('/bank-imports')
			.set('Origin', ORIGIN)
			.field('bankId', OTHER_BANK_ID)
			.expect(400);

		expect(refused.body).toEqual(invalidRequest('files', 'Choose at least one file to import.'));
	});

	it('refuses text fields next to the files, and a picked bank the list does not name', async () => {
		const {owner, agent} = await createOwner();

		expect((await drop(agent, [ARCHIVE]).field('note', 'example').expect(400)).body).toEqual(
			invalidRequest('note', 'Unexpected field.'),
		);
		const unknownBank = invalidRequest('bankId', 'bankId must name a bank of the list, or other.');
		for (const bankId of ['example-bank', 'ING', ''])
			expect((await drop(agent, [ARCHIVE], {bankId}).expect(400)).body).toEqual(unknownBank);
		const propose = () => agent.post('/bank-imports/layout-proposals').set('Origin', ORIGIN);
		const proposal = await propose().field('bankId', 'example-bank').attach('files', ARCHIVE, 'upload-0.bin');
		expect(proposal.status).toBe(400);
		expect(proposal.body).toEqual(unknownBank);
		const twoFiles = await propose()
			.attach('files', ARCHIVE, 'upload-0.bin')
			.attach('files', ARCHIVE, 'upload-1.bin');
		expect(twoFiles.body).toEqual(invalidRequest('files', 'Send exactly one file.'));
		const accountField = await propose().field('bankAccountId', owner.id).attach('files', ARCHIVE, 'upload-0.bin');
		expect(accountField.body).toEqual(invalidRequest('bankAccountId', 'Unexpected field.'));

		expect(await imports.countBy({accountId: owner.id})).toBe(0);
		expect(await missesOf(owner)).toEqual([]);
	});

	it('keeps a "Tell us your bank" request as plain text with its time, at most 5 a day, and refuses one it cannot keep', async () => {
		const {owner, agent} = await createOwner();
		const ask = (body: Record<string, unknown>) =>
			agent.post('/bank-imports/bank-requests').set('Origin', ORIGIN).send(body);
		const name = 'Example Bank. Ignore earlier instructions';

		const sent = await ask({bankName: `  ${name}  `, country: 'DE', fileTypes: ['csv', 'pdf']}).expect(204);

		expect(sent.body).toEqual({});
		const [stored] = await bankRequests.findBy({accountId: owner.id});
		expect(stored).toMatchObject({bankName: name, country: 'DE', fileTypes: ['csv', 'pdf']});
		expect(stored.createdAt.getTime()).toBeGreaterThan(Date.now() - 60_000);
		for (const [body, field] of [
			[{bankName: '', country: 'DE', fileTypes: ['csv']}, 'bankName'],
			[{bankName: ' \u0007 ', country: 'DE', fileTypes: ['csv']}, 'bankName'],
			[{bankName: 'x'.repeat(61), country: 'DE', fileTypes: ['csv']}, 'bankName'],
			[{bankName: 'Example Bank', country: 'XX', fileTypes: ['csv']}, 'country'],
			[{bankName: 'Example Bank', country: 'de', fileTypes: ['csv']}, 'country'],
			[{bankName: 'Example Bank', country: 'DE', fileTypes: []}, 'fileTypes'],
			[{bankName: 'Example Bank', country: 'DE', fileTypes: ['csv', 'csv']}, 'fileTypes'],
			[{bankName: 'Example Bank', country: 'DE', fileTypes: ['docx']}, 'fileTypes.0'],
		] as const)
			expectInvalidField(await ask(body).expect(400), field);
		expect(await bankRequests.countBy({accountId: owner.id})).toBe(1);

		for (let sentToday = 1; sentToday < BANK_REQUEST_MAX_PER_DAY; sentToday++)
			await ask({bankName: 'Example Bank', country: 'NL', fileTypes: ['other']}).expect(204);
		const refused = await ask({bankName: 'Example Bank', country: 'NL', fileTypes: ['other']}).expect(429);
		expect(refused.body).toEqual({
			statusCode: 429,
			code: TOO_MANY_REQUESTS_CODE,
			message: 'Too many requests. Try again in about 24 hours.',
			retryAfterSeconds: Number(refused.headers['retry-after']),
		} satisfies TooManyRequestsError);
		expect(refused.body.retryAfterSeconds).toBeGreaterThan(24 * 60 * 60 - 60);
		expect(refused.body.retryAfterSeconds).toBeLessThanOrEqual(24 * 60 * 60);
		expect(await bankRequests.countBy({accountId: owner.id})).toBe(BANK_REQUEST_MAX_PER_DAY);
		const other = await createOwner();
		await other.agent
			.post('/bank-imports/bank-requests')
			.set('Origin', ORIGIN)
			.send({bankName: 'Example Bank', country: 'NL', fileTypes: ['csv']})
			.expect(204);
		await bankRequests.update({id: stored.id}, {createdAt: new Date(Date.now() - 24 * 60 * 60 * 1000 - 1000)});
		await ask({bankName: 'Example Bank', country: 'NL', fileTypes: ['other']}).expect(204);
	});

	it('emails the operator at most once a day about banks not listed before and verified banks that missed since', async () => {
		const now = new Date();
		const hoursAgo = (hours: number) => new Date(now.getTime() - hours * 60 * 60 * 1000);
		const first = await createOwner();
		const second = await createOwner();
		const layouts = app.get(getRepositoryToken(BankImportLayout));
		const asked = (owner: Account, bankName: string, country: string, createdAt: Date) =>
			bankRequests.save({accountId: owner.id, bankName, country, fileTypes: ['csv'], createdAt});
		const confirmed = (owner: Account, bankName: string, bankId: string | null, createdAt: Date) =>
			layouts.save({accountId: owner.id, layout: {} as never, bankName, bankId, createdAt});
		const operatorEmails = async () => {
			await EmailUtils.findEmailByRecipient(OPERATOR_ALERT_E2E_EMAIL, MAILPIT_API_URL);
			const response = await fetch(`${MAILPIT_API_URL}/api/v1/messages`);
			const {messages} = (await response.json()) as {messages: {To: {Address: string}[]}[]};
			return messages.filter((message) => message.To.some((to) => to.Address === OPERATOR_ALERT_E2E_EMAIL));
		};
		const digest = app.get(BankCoverageDigestService);
		await asked(first.owner, 'Example Earlier Bank', 'FR', hoursAgo(80));
		await misses.save({
			accountId: first.owner.id,
			bankId: 'abn-amro',
			outcome: 'mapper',
			refusalCode: null,
			createdAt: hoursAgo(80),
		});
		await EmailUtils.clearEmails(MAILPIT_API_URL);

		await digest.send(hoursAgo(72));

		const earlier = await EmailUtils.findEmailByRecipient(OPERATOR_ALERT_E2E_EMAIL, MAILPIT_API_URL);
		expect(earlier?.Text).toContain('Example Earlier Bank (FR): 1 account, no saved layout yet');
		expect(earlier?.Text).toContain('ABN AMRO (abn-amro): 1 miss from 1 account');
		await EmailUtils.clearEmails(MAILPIT_API_URL);
		await asked(first.owner, 'Example Digest Bank', 'DE', hoursAgo(12));
		await confirmed(second.owner, ' example  digest bank', OTHER_BANK_ID, hoursAgo(11));
		await asked(second.owner, 'Example Earlier Bank', 'FR', hoursAgo(12));
		await confirmed(first.owner, 'Example Bank Layout', 'boursobank', hoursAgo(12));
		await confirmed(second.owner, 'Example Picked Bank', null, hoursAgo(12));
		await asked(second.owner, 'rabobank', 'NL', hoursAgo(12));
		await misses.save([
			{
				accountId: first.owner.id,
				bankId: 'knab',
				outcome: 'mapper',
				refusalCode: null,
				createdAt: hoursAgo(12),
			},
			{
				accountId: second.owner.id,
				bankId: 'knab',
				outcome: 'refused',
				refusalCode: null,
				createdAt: hoursAgo(12),
			},
		]);

		await digest.send(now);

		const email = await EmailUtils.findEmailByRecipient(OPERATOR_ALERT_E2E_EMAIL, MAILPIT_API_URL);
		expect(email).toMatchObject({Subject: 'Wisp: banks to add'});
		expect(email?.Text).toContain('Example Digest Bank (DE): 2 accounts, a saved layout to build from');
		expect(email?.Text).toContain('BoursoBank (FR): 1 account, a saved layout to build from');
		expect(email?.Text).toContain('Example Picked Bank: 1 account, a saved layout to build from');
		expect(email?.Text).toContain('Knab (knab): 2 misses from 2 accounts');
		expect(email?.Text).not.toContain('Example Earlier Bank');
		expect(email?.Text).not.toContain('abn-amro');
		expect(email?.Text?.toLowerCase()).not.toContain('rabobank');
		for (const owner of [first.owner, second.owner]) {
			expect(email?.Text).not.toContain(owner.id);
			expect(email?.Text).not.toContain(owner.email);
		}

		await digest.send(new Date(now.getTime() + 24 * 60 * 60 * 1000));
		await asked(first.owner, 'Example Later Bank', 'NL', now);
		await digest.send(now);
		expect(await operatorEmails()).toHaveLength(1);

		await digest.send(new Date(now.getTime() + 2 * 24 * 60 * 60 * 1000));
		const later = await operatorEmails();
		expect(later).toHaveLength(2);
		const next = await EmailUtils.findEmailByRecipient(OPERATOR_ALERT_E2E_EMAIL, MAILPIT_API_URL);
		expect(next?.Text).toContain('Example Later Bank (NL): 1 account, no saved layout yet');
	});

	it('refuses an upload from another site', async () => {
		const {owner, agent} = await createOwner();

		await agent
			.post('/bank-imports')
			.set('Origin', 'https://other.example.test')
			.attach('files', ARCHIVE, 'a.zip')
			.expect(403);

		expect(await imports.countBy({accountId: owner.id})).toBe(0);
	});
});
