import {jest} from '@jest/globals';
import {INestApplication} from '@nestjs/common';
import {getRepositoryToken} from '@nestjs/typeorm';
import type {TestBankAccountInput, TestBankDataRequest} from '@wisp/contracts';
import request from 'supertest';
import {DataSource, Repository} from 'typeorm';

import {EmailService} from '@core/email/email.service';
import {Account} from '@modules/account/account.entity';
import {
	BANK_CONNECTION_ALERT_QUEUE,
	SCAN_BANK_CONNECTION_ALERTS_JOB,
} from '@modules/banking/alerts/bank-connection-alert-queue.constants';
import {BankConnectionAlertService} from '@modules/banking/alerts/bank-connection-alert.service';
import {lockReportingCurrencyForChange} from '@modules/banking/amount-conversion/reporting-currency';
import {BankConnection} from '@modules/banking/bank-connection.entity';
import {EnableBankingClientError} from '@modules/banking/sync/enable-banking.client';

import {BankingFixtures} from '../../../scripts/seed-data/banking-fixtures';
import {getApp, webOrigin} from '../../setup/e2e.setup';
import {MailpitMessageSummaryResponse} from '../../types/mailpit';
import {
	BankProvider,
	PROVIDER_BANK,
	authorizeBank,
	mockBankProvider,
	openBankSession,
	returnFromBank,
	synchronizeDue,
} from '../../utils/bank-provider';
import {EmailUtils, MAILPIT_API_URL} from '../../utils/email-utils';
import {runJob} from '../../utils/job-utils';
import {TestOwner, createAccountCredentials, createOwner} from '../../utils/owner';
import {lockWaits, waitFor} from '../../utils/wait-utils';

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const BANK_NAME = PROVIDER_BANK.name;
const SYNTHETIC_IBAN = 'NL91ABNA0417164300';
const OWNER_TIME_ZONE = 'Europe/Helsinki';
const TEST_TIMEOUT_FOR_SEVERAL_EMAIL_DELIVERIES = 30_000;
const ENDS_SOON = `Your ${BANK_NAME} connection to Wisp ends soon`;
const LAST_DAY = `Last day to reconnect ${BANK_NAME} in Wisp`;
const CANNOT_SYNC = `Can't sync ${BANK_NAME}`;

const ownerTime = (instant: Date) =>
	new Intl.DateTimeFormat('en-GB', {
		timeZone: OWNER_TIME_ZONE,
		day: 'numeric',
		month: 'long',
		year: 'numeric',
		hour: '2-digit',
		minute: '2-digit',
		hourCycle: 'h23',
		timeZoneName: 'short',
	}).format(instant);
const oneLine = (text: string) => text.replace(/\s+/g, ' ');
const ahead = (milliseconds: number) => new Date(Date.now() + milliseconds);
const ago = (milliseconds: number) => ahead(-milliseconds);

type ConnectionInput = Omit<TestBankDataRequest, 'accounts' | 'syncedAt' | 'consentValidUntil'> & {
	syncedAt?: Date | null;
	consentValidUntil?: Date;
	account?: TestBankAccountInput;
};

describe('Bank connection email alerts', () => {
	jest.setTimeout(TEST_TIMEOUT_FOR_SEVERAL_EMAIL_DELIVERIES);

	let app: INestApplication;
	let dataSource: DataSource;
	let connections: Repository<BankConnection>;
	let alerts: BankConnectionAlertService;
	let provider: BankProvider;

	beforeAll(() => {
		app = getApp();
		dataSource = app.get(DataSource);
		connections = app.get(getRepositoryToken(BankConnection));
		alerts = app.get(BankConnectionAlertService);
	});

	beforeEach(async () => {
		jest.restoreAllMocks();
		provider = await mockBankProvider();
	});

	const scan = () => runJob({queue: BANK_CONNECTION_ALERT_QUEUE, job: SCAN_BANK_CONNECTION_ALERTS_JOB});

	async function createConnectedOwner({
		syncedAt = ago(HOUR),
		consentValidUntil = ahead(90 * DAY),
		account = {},
		...connection
	}: ConnectionInput = {}) {
		const {bankData, ...owner} = await createOwner({
			signup: {timeZone: OWNER_TIME_ZONE},
			bankData: [
				{
					syncStatus: 'SUCCEEDED',
					...connection,
					syncedAt: syncedAt && syncedAt.toISOString(),
					consentValidUntil: consentValidUntil.toISOString(),
					accounts: [account],
				},
			],
		});
		return {...owner, connectionId: bankData[0].connectionId, bankAccountId: bankData[0].bankAccounts[0].id};
	}

	async function alertsTo({credentials}: Pick<TestOwner, 'credentials'>): Promise<MailpitMessageSummaryResponse[]> {
		const emails = await EmailUtils.findEmailsByRecipient(credentials.email, MAILPIT_API_URL);
		const [signUp, ...alertEmails] = emails;
		expect(signUp.Subject).toBe('Confirm your email for Wisp');
		return Promise.all(
			alertEmails.map(async ({ID}) => {
				const full = await fetch(`${MAILPIT_API_URL}/api/v1/message/${ID}`);
				return (await full.json()) as MailpitMessageSummaryResponse;
			}),
		);
	}

	const subjectsTo = async (owner: Pick<TestOwner, 'credentials'>) =>
		(await alertsTo(owner)).map(({Subject}) => Subject);

	it('sends no email for a healthy connection', async () => {
		const owner = await createConnectedOwner();

		await scan();

		expect(await subjectsTo(owner)).toEqual([]);
	});

	it('warns once a week before consent ends, then once more on the last day', async () => {
		const consentValidUntil = ahead(30 * HOUR);
		const owner = await createConnectedOwner({consentValidUntil});

		await scan();
		await scan();

		const emails = await alertsTo(owner);
		expect(emails.map(({Subject}) => Subject)).toEqual([ENDS_SOON]);
		expect(emails[0].Text).toContain(BANK_NAME);
		expect(oneLine(emails[0].Text)).toContain(`ends on ${ownerTime(consentValidUntil)}.`);
		expect(emails[0].HTML).toContain(`href="${webOrigin()}/accounts"`);

		await alerts.scan(ahead(10 * HOUR));
		await alerts.scan(ahead(10 * HOUR));

		expect(await subjectsTo(owner)).toEqual([ENDS_SOON, LAST_DAY]);
	});

	it('sends a single last-day warning when the 7-day window was missed', async () => {
		const owner = await createConnectedOwner({consentValidUntil: ahead(20 * HOUR)});

		await scan();
		await scan();

		expect(await subjectsTo(owner)).toEqual([LAST_DAY]);
	});

	it('warns again about a reauthorized consent once its new end date is near', async () => {
		const owner = await createConnectedOwner({consentValidUntil: ahead(3 * DAY)});
		const {providerAccountIds} = await openBankSession(provider, owner.connectionId, {due: false});
		await scan();
		expect(await subjectsTo(owner)).toEqual([ENDS_SOON]);

		const newConsentValidUntil = ahead(5 * DAY);
		provider.sessionsByCode.set('reauthorization-code', {
			sessionId: 'renewed-session',
			consentValidUntil: newConsentValidUntil.toISOString(),
			aspsp: PROVIDER_BANK,
			accounts: [{uid: providerAccountIds[0], identificationHash: 'alert-identification', currency: 'EUR'}],
		});
		const state = await authorizeBank(owner.agent, provider);
		await returnFromBank({state, code: 'reauthorization-code'}, 'connected');
		expect(await connections.findBy({accountId: owner.id})).toEqual([
			expect.objectContaining({id: owner.connectionId, consentValidUntil: newConsentValidUntil}),
		]);

		await scan();
		await scan();

		expect(await subjectsTo(owner)).toEqual([ENDS_SOON, ENDS_SOON]);
	});

	it.each([
		['failed', {syncStatus: 'FAILED'}],
		['rate limited', {syncStatus: 'RATE_LIMITED'}],
		['stuck', {syncStatus: 'RUNNING'}],
	] as const)('alerts once when a %s connection has not synced for a day', async (_name, connection) => {
		const syncedAt = ago(25 * HOUR);
		const owner = await createConnectedOwner({syncedAt, ...connection});

		await scan();
		await scan();

		expect(await subjectsTo(owner)).toEqual([CANNOT_SYNC]);
		expect((await connections.findOneByOrFail({id: owner.connectionId})).syncAlertFor).toEqual(syncedAt);
	});

	it('does not alert about a rate-limited connection that synced within the day', async () => {
		const owner = await createConnectedOwner({syncStatus: 'RATE_LIMITED', syncedAt: ago(20 * HOUR)});

		await scan();

		expect(await subjectsTo(owner)).toEqual([]);
	});

	it('alerts about an expired consent that has stopped syncing', async () => {
		const syncedAt = ago(2 * DAY);
		const owner = await createConnectedOwner({
			status: 'EXPIRED',
			syncStatus: 'EXPIRED',
			consentValidUntil: ago(2 * DAY),
			syncedAt,
		});

		await scan();
		await scan();

		const emails = await alertsTo(owner);
		expect(emails.map(({Subject}) => Subject)).toEqual([CANNOT_SYNC]);
		expect(emails[0].Text).toContain(`The access you gave Wisp to ${BANK_NAME} has ended.`);
		expect(oneLine(emails[0].Text)).toContain(
			`The last successful sync was on ${ownerTime(syncedAt)}. Reconnect the bank to sync again.`,
		);
	});

	it('gives a never-synced connection a day from creation before alerting', async () => {
		const owner = await createConnectedOwner({syncedAt: null, syncStatus: 'FAILED'});

		await alerts.scan(ahead(23 * HOUR));
		expect(await subjectsTo(owner)).toEqual([]);

		await alerts.scan(ahead(25 * HOUR));

		const emails = await alertsTo(owner);
		expect(emails.map(({Subject}) => Subject)).toEqual([CANNOT_SYNC]);
		expect(oneLine(emails[0].Text)).toContain(
			"It hasn't synced since you connected it. Open your bank connections to see if you need to reconnect.",
		);
	});

	it('alerts about a new broken-sync episode only after a successful sync', async () => {
		const owner = await createConnectedOwner({syncedAt: ago(25 * HOUR), syncStatus: 'FAILED'});
		await openBankSession(provider, owner.connectionId);
		await scan();
		expect(await subjectsTo(owner)).toEqual([CANNOT_SYNC]);

		expect(await synchronizeDue(owner.connectionId)).toMatchObject({status: 'SUCCEEDED'});

		await alerts.scan(ahead(23 * HOUR));
		expect(await subjectsTo(owner)).toEqual([CANNOT_SYNC]);

		await alerts.scan(ahead(25 * HOUR));
		await alerts.scan(ahead(26 * HOUR));
		expect(await subjectsTo(owner)).toEqual([CANNOT_SYNC, CANNOT_SYNC]);
	});

	it('resets the sync alert when a success captured before the scan commits afterwards', async () => {
		const owner = await createConnectedOwner({syncedAt: ago(25 * HOUR), syncStatus: 'FAILED'});
		await openBankSession(provider, owner.connectionId);
		let sync!: ReturnType<typeof synchronizeDue>;
		await dataSource.transaction(async (manager) => {
			await lockReportingCurrencyForChange(manager, owner.id);
			sync = synchronizeDue(owner.connectionId);
			await waitFor(
				() => lockWaits(dataSource),
				(waiting) => waiting > 0,
			);
			await alerts.scan(ahead(60_000));
		});
		expect(await sync).toMatchObject({status: 'SUCCEEDED'});
		expect(await subjectsTo(owner)).toEqual([CANNOT_SYNC]);

		await alerts.scan(ahead(25 * HOUR));
		await alerts.scan(ahead(26 * HOUR));

		expect(await subjectsTo(owner)).toEqual([CANNOT_SYNC, CANNOT_SYNC]);
	});

	it('alerts after a day without a successful sync even when partial rate-limited runs refresh lastSyncedAt', async () => {
		const owner = await createConnectedOwner({syncedAt: ago(25 * HOUR)});
		await openBankSession(provider, owner.connectionId);
		for (let attempt = 0; attempt < 2; attempt++) {
			provider.getAccountBalances.mockRejectedValueOnce(
				new EnableBankingClientError('ASPSP_RATE_LIMIT_EXCEEDED', 429, 17),
			);
			expect(await synchronizeDue(owner.connectionId)).toMatchObject({status: 'PARTIAL'});
		}
		const {lastSyncedAt} = await connections.findOneByOrFail({id: owner.connectionId});
		expect(lastSyncedAt!.getTime()).toBeGreaterThan(Date.now() - HOUR);

		await scan();
		await scan();

		expect(await subjectsTo(owner)).toEqual([CANNOT_SYNC]);
	});

	it('retries only the alert whose email could not be queued', async () => {
		const owner = await createConnectedOwner({
			consentValidUntil: ahead(3 * DAY),
			syncedAt: ago(2 * DAY),
			syncStatus: 'FAILED',
		});
		const emailService = app.get(EmailService);
		const send = emailService.send.bind(emailService);
		let refused = false;
		jest.spyOn(emailService, 'send').mockImplementation(async (...args) => {
			if (refused || args[0].subject !== CANNOT_SYNC || args[0].to !== owner.credentials.email)
				return send(...args);
			refused = true;
			throw new Error('Email queue unavailable.');
		});

		await scan();
		expect(await subjectsTo(owner)).toEqual([ENDS_SOON]);
		await scan();
		await scan();

		expect(await subjectsTo(owner)).toEqual([ENDS_SOON, CANNOT_SYNC]);
	});

	it('does not duplicate an email when the database commit fails after enqueue', async () => {
		const consentValidUntil = ahead(3 * DAY);
		const owner = await createConnectedOwner({consentValidUntil});
		const markedFor = async () =>
			(await connections.findOneByOrFail({id: owner.connectionId})).consentExpiringAlertFor;
		failNextCommitUpdating(owner.connectionId);

		await scan();
		expect(await markedFor()).toBeNull();
		await scan();

		expect(await markedFor()).toEqual(consentValidUntil);
		expect(await subjectsTo(owner)).toEqual([ENDS_SOON]);
	});

	it('does not duplicate alerts across overlapping scans', async () => {
		const owner = await createConnectedOwner({
			consentValidUntil: ahead(3 * DAY),
			syncedAt: ago(2 * DAY),
			syncStatus: 'FAILED',
		});

		await Promise.all([alerts.scan(), alerts.scan(), alerts.scan()]);
		await scan();

		expect((await subjectsTo(owner)).sort()).toEqual([CANNOT_SYNC, ENDS_SOON]);
	});

	it("emails each connection's own verified owner only", async () => {
		const brokenSync = {syncedAt: ago(2 * DAY), syncStatus: 'FAILED'} as const;
		const broken = await createConnectedOwner(brokenSync);
		const cancelled = await createConnectedOwner({status: 'CANCELLED', ...brokenSync});
		const pending = await createConnectedOwner({status: 'PENDING_AUTHORIZATION', ...brokenSync});
		const unverified = await createUnverifiedOwnerWithConnection(brokenSync);

		await scan();

		expect(await subjectsTo(cancelled)).toEqual([]);
		expect(await subjectsTo(pending)).toEqual([]);
		expect(await subjectsTo(unverified)).toEqual([]);
		const emails = await alertsTo(broken);
		expect(emails.map(({Subject}) => Subject)).toEqual([CANNOT_SYNC]);
		expect(emails[0].To.map((recipient) => recipient.Address)).toEqual([broken.credentials.email]);
	});

	it('keeps account and transaction data out of the email', async () => {
		const owner = await createConnectedOwner({
			consentValidUntil: ahead(3 * DAY),
			syncedAt: ago(2 * DAY),
			syncStatus: 'FAILED',
			account: {
				name: 'Synthetic Savings',
				iban: SYNTHETIC_IBAN,
				balance: '4321.09',
				transactions: [
					{
						amount: '-987.65',
						bookingDate: '2026-08-20',
						counterpartyName: 'Example Shop',
						description: 'Synthetic reference 4242',
					},
				],
			},
		});

		await scan();

		const emails = await alertsTo(owner);
		expect(emails).toHaveLength(2);
		for (const email of emails) {
			const content = `${email.Subject}\n${email.Text}\n${email.HTML}`;
			for (const privateValue of [
				SYNTHETIC_IBAN,
				'Synthetic Savings',
				'4321',
				'987',
				'Example Shop',
				'Synthetic reference',
				owner.connectionId,
				owner.bankAccountId,
			]) {
				expect(content).not.toContain(privateValue);
			}
		}
	});

	async function createUnverifiedOwnerWithConnection({syncedAt, syncStatus}: {syncedAt: Date; syncStatus: 'FAILED'}) {
		const credentials = createAccountCredentials();
		await request(app.getHttpServer())
			.post('/auth/signup')
			.set('Origin', webOrigin())
			.send(credentials)
			.expect(204);
		const account = await dataSource.getRepository(Account).findOneByOrFail({email: credentials.email});
		// apps/api/docs/e2e-and-seeding.md, "Reusing test setup": the route needs a signed-in owner, which an unverified one can't be.
		const fixtures = new BankingFixtures(app);
		const connection = await fixtures.createConnection(account, {lastSyncedAt: syncedAt, syncStatus});
		await fixtures.createSyncRun(connection, {finishedAt: syncedAt});
		return {credentials};
	}

	function failNextCommitUpdating(rowId: string) {
		const createQueryRunner = dataSource.createQueryRunner.bind(dataSource);
		let failed = false;
		jest.spyOn(dataSource, 'createQueryRunner').mockImplementation((mode) => {
			const runner = createQueryRunner(mode);
			const query = runner.query.bind(runner) as (...args: unknown[]) => Promise<unknown>;
			const commit = runner.commitTransaction.bind(runner);
			let updatesRow = false;
			jest.spyOn(runner, 'query').mockImplementation((async (sql: string, ...rest: unknown[]) => {
				updatesRow ||= sql.startsWith('UPDATE') && (rest[0] as unknown[]).includes(rowId);
				return query(sql, ...rest);
			}) as typeof runner.query);
			jest.spyOn(runner, 'commitTransaction').mockImplementation(async () => {
				if (!updatesRow || failed) return commit();
				failed = true;
				throw new Error('Commit failed.');
			});
			return runner;
		});
	}
});
