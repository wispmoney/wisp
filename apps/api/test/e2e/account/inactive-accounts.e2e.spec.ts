import {jest} from '@jest/globals';
import {INestApplication} from '@nestjs/common';
import {getRepositoryToken} from '@nestjs/typeorm';
import {randomUUID} from 'node:crypto';
import {Server} from 'node:net';
import {DataSource, Repository} from 'typeorm';

import {EmailService} from '@core/email/email.service';
import {Clock} from '@core/time/clock';
import {Account} from '@modules/account/account.entity';
import {InactiveAccountService} from '@modules/account/inactive-account.service';
import {BankingEncryptionService} from '@modules/banking/services/banking-encryption.service';
import {EnableBankingClient} from '@modules/banking/services/enable-banking.client';
import {BankImport} from '@modules/file-import/bank-import.entity';

import {BankingFixtures} from '../../../scripts/seed-data/banking-fixtures';
import {EXAMPLE_IBAN, camt053} from '../../fixtures/statement-file.fixture';
import {enableFileImportE2e, getApp, webOrigin} from '../../setup/e2e.setup';
import {createVerifiedAccount} from '../../utils/auth-utils';
import {EmailUtils, MAILPIT_API_URL} from '../../utils/email-utils';

enableFileImportE2e();

const WARNING_SUBJECT = 'Your Wisp account will be deleted on ';
const longDate = new Intl.DateTimeFormat('en-GB', {day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC'});

/** The first day of the month `months` after the month `day` is in. */
function firstOfMonthAfter(day: string, months: number): string {
	const [year, month] = day.split('-').map(Number);
	return new Date(Date.UTC(year, month - 1 + months, 1)).toISOString().slice(0, 10);
}

function addDays(day: string, days: number): string {
	const value = new Date(`${day}T00:00:00Z`);
	value.setUTCDate(value.getUTCDate() + days);
	return value.toISOString().slice(0, 10);
}

/** Noon in Amsterdam on `day`. */
const at = (day: string) => new Date(`${day}T11:00:00Z`);

describe('Inactive accounts', () => {
	let app: INestApplication<Server>;
	let httpServer: Server;
	let accounts: Repository<Account>;
	let imports: Repository<BankImport>;
	let dataSource: DataSource;
	let inactiveAccounts: InactiveAccountService;
	let now: jest.SpiedFunction<Clock['now']>;
	let deleteSession: jest.SpiedFunction<EnableBankingClient['deleteSession']>;
	/** The last day an account was used: the first of a month after account creation, so every month adds cleanly. */
	let lastUsedOn: string;

	beforeAll(() => {
		app = getApp();
		httpServer = app.getHttpServer();
		accounts = app.get(getRepositoryToken(Account));
		imports = app.get(getRepositoryToken(BankImport));
		dataSource = app.get(DataSource);
		inactiveAccounts = app.get(InactiveAccountService);
		now = jest.spyOn(app.get(Clock), 'now').mockImplementation(() => new Date());
		deleteSession = jest.spyOn(app.get(EnableBankingClient), 'deleteSession').mockResolvedValue(undefined);
		lastUsedOn = firstOfMonthAfter(new Date().toISOString().slice(0, 10), 2);
	});

	beforeEach(async () => {
		now.mockImplementation(() => new Date());
		await EmailUtils.clearEmails(MAILPIT_API_URL);
	});

	afterAll(() => jest.restoreAllMocks());

	const monthsAfterUse = (months: number) => firstOfMonthAfter(lastUsedOn, months);

	/** A confirmed account last visited on `lastUsedOn`. */
	async function unusedAccount(changes: Partial<Account> = {}) {
		const owner = await createVerifiedAccount(httpServer, MAILPIT_API_URL, {
			ref: `inactive-${randomUUID().slice(0, 8)}`,
		});
		await accounts.update({id: owner.id}, {lastVisitOn: lastUsedOn, ...changes});
		return owner;
	}

	/** Runs the daily job on `day`, twice, and answers the deletion warnings the address holds afterwards. */
	async function runOn(day: string, email: string) {
		now.mockReturnValue(at(day));
		await inactiveAccounts.run();
		await inactiveAccounts.run();
		return (await EmailUtils.findEmailsByRecipient(email, MAILPIT_API_URL)).filter(({Subject}) =>
			Subject.startsWith(WARNING_SUBJECT),
		);
	}

	const tallies = (source: string) =>
		dataSource.query<{activationWeek: string | null}[]>(
			`SELECT "activationWeek"::text FROM account_tallies WHERE "source" = $1`,
			[source],
		);

	it('warns at 23 and at 23 and a half months with a link to log in, then deletes the account through the normal path at 24 months', async () => {
		const owner = await unusedAccount({firstImportOn: lastUsedOn});
		const email = owner.credentials.email;
		const source = owner.credentials.ref!;
		await new BankingFixtures(app).createConnection(
			{id: owner.id},
			{providerSessionId: app.get(BankingEncryptionService).encrypt('inactive-account-session')},
		);
		const deleteOn = monthsAfterUse(24);

		expect(await runOn(addDays(monthsAfterUse(23), -1), email)).toHaveLength(0);
		const [first] = await runOn(monthsAfterUse(23), email);
		expect(first?.Subject).toBe(`${WARNING_SUBJECT}${longDate.format(new Date(deleteOn))}`);
		const firstMessage = await EmailUtils.findEmailByRecipient(email, MAILPIT_API_URL, first.Subject);
		expect(firstMessage?.Text).toContain(`${webOrigin()}/login`);
		expect(firstMessage?.Text).not.toContain('last warning');

		expect(await runOn(addDays(deleteOn, -16), email)).toHaveLength(1);
		const warnings = await runOn(addDays(deleteOn, -15), email);
		expect(warnings.map(({Subject}) => Subject)).toEqual([first.Subject, first.Subject]);
		// Mailpit lists the newest first.
		const secondMessage = await EmailUtils.findEmailByRecipient(email, MAILPIT_API_URL, first.Subject);
		expect(secondMessage?.ID).not.toBe(firstMessage?.ID);
		expect(secondMessage?.Text).toContain(`${webOrigin()}/login`);
		expect(secondMessage?.Text).toContain('This is the last warning.');

		expect(await runOn(addDays(deleteOn, -1), email)).toHaveLength(2);
		expect(await accounts.existsBy({id: owner.id})).toBe(true);
		expect(await tallies(source)).toEqual([]);

		await runOn(deleteOn, email);
		expect(await accounts.existsBy({id: owner.id})).toBe(false);
		await owner.agent.get('/accounts/me').expect(401);
		expect(deleteSession).toHaveBeenCalledWith('inactive-account-session', expect.anything());
		// Run twice on the day, the deletion leaves one tally.
		expect(await tallies(source)).toEqual([{activationWeek: expect.any(String)}]);
	}, 60_000);

	it('starts the 24 months again from a visit after a warning', async () => {
		const owner = await unusedAccount();
		const email = owner.credentials.email;
		expect(await runOn(monthsAfterUse(23), email)).toHaveLength(1);

		const visitedOn = addDays(monthsAfterUse(23), 3);
		now.mockReturnValue(at(visitedOn));
		await owner.agent.get('/accounts/me').expect(200);

		expect(await runOn(addDays(monthsAfterUse(24), -15), email)).toHaveLength(1);
		expect(await runOn(addDays(monthsAfterUse(24), 20), email)).toHaveLength(1);
		expect(await accounts.existsBy({id: owner.id})).toBe(true);

		expect(await runOn(addDays(firstOfMonthAfter(visitedOn, 23), 2), email)).toHaveLength(1);
		const warnings = await runOn(addDays(firstOfMonthAfter(visitedOn, 23), 3), email);
		expect(warnings).toHaveLength(2);
		expect(warnings[1].Subject).toBe(
			`${WARNING_SUBJECT}${longDate.format(new Date(addDays(firstOfMonthAfter(visitedOn, 24), 3)))}`,
		);
	}, 60_000);

	it('starts the 24 months again from an import, undone or kept', async () => {
		const owner = await unusedAccount();
		const email = owner.credentials.email;
		const statement = camt053([
			{
				iban: EXAMPLE_IBAN,
				entries: [{amount: '12.40', indicator: 'DBIT', bookingDate: '2026-11-20', info: 'Example Bakery'}],
			},
		]);
		const {id} = (
			await owner.agent.post('/bank-imports').attach('files', Buffer.from(statement), 'statement.xml').expect(201)
		).body;
		await imports.update({id}, {createdAt: at(monthsAfterUse(2)), undoneAt: at(monthsAfterUse(2))});
		// The import request was a visit too.
		await accounts.update({id: owner.id}, {lastVisitOn: lastUsedOn});

		expect(await runOn(monthsAfterUse(23), email)).toHaveLength(0);
		expect(await runOn(monthsAfterUse(25), email)).toHaveLength(1);
	}, 60_000);

	it('never warns or deletes the operator or a not-counted account', async () => {
		const operator = await unusedAccount({isOperator: true});
		const notCounted = await unusedAccount({notCounted: true});

		for (const day of [
			monthsAfterUse(23),
			addDays(monthsAfterUse(24), -15),
			monthsAfterUse(24),
			monthsAfterUse(30),
		]) {
			expect(await runOn(day, operator.credentials.email)).toHaveLength(0);
			expect(await runOn(day, notCounted.credentials.email)).toHaveLength(0);
		}
		expect(await accounts.existsBy({id: operator.id})).toBe(true);
		expect(await accounts.existsBy({id: notCounted.id})).toBe(true);
	}, 60_000);

	it('gives an account found long unused both warnings and a month before deleting it', async () => {
		const owner = await unusedAccount();
		const email = owner.credentials.email;
		const firstWarnedOn = monthsAfterUse(30);
		const deleteOn = monthsAfterUse(31);

		const [first] = await runOn(firstWarnedOn, email);
		expect(first?.Subject).toBe(`${WARNING_SUBJECT}${longDate.format(new Date(deleteOn))}`);
		expect(await runOn(addDays(deleteOn, -16), email)).toHaveLength(1);
		expect(await runOn(addDays(deleteOn, -15), email)).toHaveLength(2);
		expect(await runOn(addDays(deleteOn, -1), email)).toHaveLength(2);
		expect(await accounts.existsBy({id: owner.id})).toBe(true);

		await runOn(deleteOn, email);
		expect(await accounts.existsBy({id: owner.id})).toBe(false);
	}, 60_000);

	it('sends a warning the email queue refused on the next day, and counts the month from then', async () => {
		const owner = await unusedAccount();
		const email = owner.credentials.email;
		const emailService = app.get(EmailService);
		const queue = emailService.send.bind(emailService);
		const send = jest
			.spyOn(emailService, 'send')
			.mockImplementation((options, ...rest) =>
				options.to === email ? Promise.reject(new Error('queue unavailable')) : queue(options, ...rest),
			);

		expect(await runOn(addDays(monthsAfterUse(30), -1), email)).toHaveLength(0);
		send.mockRestore();
		const [first] = await runOn(monthsAfterUse(30), email);
		expect(first?.Subject).toBe(`${WARNING_SUBJECT}${longDate.format(new Date(monthsAfterUse(31)))}`);
	}, 60_000);
});
