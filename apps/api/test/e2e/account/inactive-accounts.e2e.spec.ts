import {jest} from '@jest/globals';
import {MailerService} from '@nestjs-modules/mailer';
import {INestApplication} from '@nestjs/common';
import {getRepositoryToken} from '@nestjs/typeorm';
import {randomUUID} from 'node:crypto';
import {Server} from 'node:net';
import request from 'supertest';
import {DataSource, EntityManager, Repository} from 'typeorm';

import {PersonalAccessToken} from '@core/personal-access-token/personal-access-token.entity';
import {dateInAppTimeZone} from '@core/time/app-time-zone';
import {Clock} from '@core/time/clock';
import {ACCOUNT_CLEANUP_QUEUE, CLEAN_UP_INACTIVE_ACCOUNTS_JOB} from '@modules/account/account-cleanup-queue.constants';
import {Account} from '@modules/account/account.entity';
import {ACCOUNT_STILL_IN_USE_SUBJECT} from '@modules/account/inactive-account.service';
import {addDays} from '@modules/banking/banking.utils';

import {
	OPERATOR_ALERT_E2E_EMAIL,
	enableFileImportE2e,
	enableOperatorAlertsE2e,
	getApp,
	webOrigin,
} from '../../setup/e2e.setup';
import {BankProvider, connectBank, mockBankProvider} from '../../utils/bank-provider';
import {EmailUtils, MAILPIT_API_URL} from '../../utils/email-utils';
import {runJob} from '../../utils/job-utils';
import {createAccessToken} from '../../utils/mcp-utils';
import {TestOwner, createOwner, storeBankData} from '../../utils/owner';
import {waitFor, waitForLocks} from '../../utils/wait-utils';

enableFileImportE2e();
enableOperatorAlertsE2e();

const WARNING_SUBJECT = 'Your Wisp account will be deleted on ';
const longDate = new Intl.DateTimeFormat('en-GB', {day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC'});

function firstOfMonthAfter(day: string, months: number): string {
	const [year, month] = day.split('-').map(Number);
	return new Date(Date.UTC(year, month - 1 + months, 1)).toISOString().slice(0, 10);
}

const at = (day: string) => new Date(`${day}T11:00:00Z`);

describe('Inactive accounts', () => {
	let app: INestApplication<Server>;
	let accounts: Repository<Account>;
	let dataSource: DataSource;
	let now: jest.SpiedFunction<Clock['now']>;
	let provider: BankProvider;
	let lastUsedOn: string;

	beforeAll(async () => {
		app = getApp();
		accounts = app.get(getRepositoryToken(Account));
		dataSource = app.get(DataSource);
		now = jest.spyOn(app.get(Clock), 'now').mockImplementation(() => new Date());
		provider = await mockBankProvider();
		lastUsedOn = firstOfMonthAfter(new Date().toISOString().slice(0, 10), 2);
	});

	beforeEach(async () => {
		now.mockImplementation(() => new Date());
		await EmailUtils.clearEmails(MAILPIT_API_URL);
	});

	afterAll(() => jest.restoreAllMocks());

	const monthsAfterUse = (months: number) => firstOfMonthAfter(lastUsedOn, months);

	async function unusedAccount(changes: Partial<Account> = {}) {
		const owner = await createOwner({signup: {ref: `inactive-${randomUUID().slice(0, 8)}`}});
		await lastVisited(owner.id, changes);
		return owner;
	}

	async function lastVisited(accountId: Account['id'], changes: Partial<Account> = {}) {
		await accounts.update({id: accountId}, {lastVisitOn: lastUsedOn, ...changes});
	}

	async function runOn(day: string, email: string) {
		now.mockReturnValue(at(day));
		await runJob({queue: ACCOUNT_CLEANUP_QUEUE, job: CLEAN_UP_INACTIVE_ACCOUNTS_JOB});
		await runJob({queue: ACCOUNT_CLEANUP_QUEUE, job: CLEAN_UP_INACTIVE_ACCOUNTS_JOB});
		return (await EmailUtils.findEmailsByRecipient(email, MAILPIT_API_URL)).filter(({Subject}) =>
			Subject.startsWith(WARNING_SUBJECT),
		);
	}

	async function addTokenLastUsed(owner: TestOwner, lastUsedAt: Date | null) {
		const created = await createAccessToken(owner);
		await setTokenLastUse(created.id, lastUsedAt);
		await lastVisited(owner.id);
		return created;
	}

	async function setTokenLastUse(id: PersonalAccessToken['id'], lastUsedAt: Date | null) {
		await dataSource.getRepository(PersonalAccessToken).update({id}, {lastUsedAt});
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
		await connectBank(provider, {owner, sessionId: 'inactive-account-session', due: false});
		await addTokenLastUsed(owner, null);
		await addTokenLastUsed(owner, at(lastUsedOn));
		await lastVisited(owner.id);
		const deleteOn = monthsAfterUse(24);

		expect(await runOn(addDays(monthsAfterUse(23), -1), email)).toHaveLength(0);
		const [first] = await runOn(monthsAfterUse(23), email);
		expect(first?.Subject).toBe(`${WARNING_SUBJECT}${longDate.format(new Date(deleteOn))}`);
		const firstMessage = await EmailUtils.findEmailByRecipient(email, MAILPIT_API_URL, first.Subject);
		expect(firstMessage?.Text).toContain(`log in before ${longDate.format(new Date(deleteOn))}`);
		expect(firstMessage?.Text).toContain(`${webOrigin()}/login`);
		expect(firstMessage?.Text).not.toContain('last email');

		expect(await runOn(addDays(deleteOn, -16), email)).toHaveLength(1);
		const warnings = await runOn(addDays(deleteOn, -15), email);
		expect(warnings.map(({Subject}) => Subject)).toEqual([first.Subject, first.Subject]);
		await EmailUtils.expectSeparateConversationsWithoutAutoReplies(warnings, MAILPIT_API_URL);
		// Mailpit: lists the newest first.
		const secondMessage = await EmailUtils.findEmailByRecipient(email, MAILPIT_API_URL, first.Subject);
		expect(secondMessage?.ID).not.toBe(firstMessage?.ID);
		expect(secondMessage?.Text).toContain(`${webOrigin()}/login`);
		expect(secondMessage?.Text).toContain('This is the last email before then.');

		expect(await runOn(addDays(deleteOn, -1), email)).toHaveLength(2);
		expect(await accounts.existsBy({id: owner.id})).toBe(true);
		expect(await tallies(source)).toEqual([]);

		await runOn(deleteOn, email);
		expect(await accounts.existsBy({id: owner.id})).toBe(false);
		await owner.agent.get('/accounts/me').expect(401);
		await waitFor(
			async () => provider.deleteSession.mock.calls.map(([sessionId]) => sessionId),
			(closed) => closed.includes('inactive-account-session'),
		);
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

	it('starts the 24 months again from an import', async () => {
		const owner = await unusedAccount();
		const email = owner.credentials.email;
		await storeBankData(owner.agent, {
			statementFiles: true,
			accounts: [{importedAt: at(monthsAfterUse(2)).toISOString()}],
		});
		await lastVisited(owner.id);

		expect(await runOn(monthsAfterUse(23), email)).toHaveLength(0);
		expect(await runOn(monthsAfterUse(25), email)).toHaveLength(1);
	}, 60_000);

	it('starts the 24 months again from the latest use of an access token, even one revoked since', async () => {
		const owner = await unusedAccount();
		const email = owner.credentials.email;
		const token = await addTokenLastUsed(owner, null);
		await addTokenLastUsed(owner, at(lastUsedOn));
		expect(await runOn(monthsAfterUse(23), email)).toHaveLength(1);

		await request(app.getHttpServer()).get('/bank-connections').auth(token.token, {type: 'bearer'}).expect(200);
		await owner.agent.delete(`/personal-access-tokens/${token.id}`).expect(204);
		await setTokenLastUse(token.id, new Date(`${addDays(monthsAfterUse(24), -1)}T23:30:00Z`));
		await lastVisited(owner.id);

		expect(await runOn(monthsAfterUse(25), email)).toHaveLength(1);
		expect(await accounts.existsBy({id: owner.id})).toBe(true);
		expect(await runOn(addDays(monthsAfterUse(47), -1), email)).toHaveLength(1);
		const warnings = await runOn(monthsAfterUse(47), email);
		expect(warnings.map(({Subject}) => Subject)).toContain(
			`${WARNING_SUBJECT}${longDate.format(new Date(monthsAfterUse(48)))}`,
		);
		expect(warnings).toHaveLength(2);
	}, 60_000);

	it('sends no warning to an account whose access token is used while the job runs', async () => {
		const owners = [await unusedAccount(), await unusedAccount()];
		const tokens = [await addTokenLastUsed(owners[0], null), await addTokenLastUsed(owners[1], null)];
		const emails = owners.map(({credentials}) => credentials.email);
		const mailer = app.get(MailerService);
		const deliver = mailer.sendMail.bind(mailer);
		const send = jest.spyOn(mailer, 'sendMail').mockImplementation(async (options) => {
			const warned = emails.indexOf(String(options.to));
			if (warned >= 0) await setTokenLastUse(tokens[1 - warned].id, at(monthsAfterUse(23)));
			return deliver(options);
		});

		const first = await runOn(monthsAfterUse(23), emails[0]);
		const second = await runOn(monthsAfterUse(23), emails[1]);
		send.mockRestore();
		expect(first.length + second.length).toBe(1);
	}, 60_000);

	it.each<[string, (manager: EntityManager, accountId: string, day: string) => Promise<unknown>]>([
		['a visit', (manager, id, day) => manager.update(Account, {id}, {lastVisitOn: day})],
		[
			'an access token use',
			(manager, accountId, day) => manager.update(PersonalAccessToken, {accountId}, {lastUsedAt: at(day)}),
		],
	])(
		'keeps an account, its access token and its bank connection when %s arrives as its deletion starts',
		async (kind, recordUse) => {
			const owner = await unusedAccount();
			const sessionId = `used-while-deleting: ${kind}`;
			await connectBank(provider, {owner, sessionId, due: false});
			const token = await addTokenLastUsed(owner, null);
			const deleteOn = monthsAfterUse(24);
			await runOn(monthsAfterUse(23), owner.credentials.email);
			await runOn(addDays(deleteOn, -15), owner.credentials.email);

			now.mockReturnValue(at(deleteOn));
			const use = dataSource.createQueryRunner();
			await use.startTransaction();
			await recordUse(use.manager, owner.id, deleteOn);
			const deletion = runJob({queue: ACCOUNT_CLEANUP_QUEUE, job: CLEAN_UP_INACTIVE_ACCOUNTS_JOB});
			await waitForLocks(dataSource, 1);
			await use.commitTransaction();
			await use.release();
			await deletion;

			await request(app.getHttpServer()).get('/bank-connections').auth(token.token, {type: 'bearer'}).expect(200);
			await owner.agent.get('/accounts/me').expect(200);
			expect(provider.deleteSession).not.toHaveBeenCalledWith(sessionId, expect.anything());
		},
		60_000,
	);

	it('keeps an account with a login newer than its stored last use, and alerts the operator once', async () => {
		const owner = await createOwner();
		const email = owner.credentials.email;
		const today = dateInAppTimeZone(new Date());
		const unusedSince = firstOfMonthAfter(today, -30);
		await lastVisited(owner.id, {lastVisitOn: unusedSince, inactivityCountsFrom: unusedSince});
		expect(await runOn(today, email)).toHaveLength(0);

		const warned = {
			lastVisitOn: unusedSince,
			inactivityFirstWarningOn: addDays(today, -60),
			inactivitySecondWarningOn: addDays(today, -30),
		};
		await lastVisited(owner.id, warned);
		await runOn(today, email);
		expect(await accounts.existsBy({id: owner.id})).toBe(true);
		const alerts = await waitFor(
			() => EmailUtils.findEmailsByRecipient(OPERATOR_ALERT_E2E_EMAIL, MAILPIT_API_URL),
			(found) => found.length > 0,
		);
		expect(alerts.map(({Subject}) => Subject)).toEqual([ACCOUNT_STILL_IN_USE_SUBJECT]);

		await owner.agent.post('/auth/logout').expect(204);
		await lastVisited(owner.id, warned);
		await runOn(today, email);
		expect(await accounts.existsBy({id: owner.id})).toBe(false);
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

	it('sends a warning the mail server refused on the next day, and counts the month from then', async () => {
		const owner = await unusedAccount();
		const email = owner.credentials.email;
		const mailer = app.get(MailerService);
		const deliver = mailer.sendMail.bind(mailer);
		const send = jest
			.spyOn(mailer, 'sendMail')
			.mockImplementation((options) =>
				options.to === email ? Promise.reject(new Error('mail server unavailable')) : deliver(options),
			);

		expect(await runOn(addDays(monthsAfterUse(30), -1), email)).toHaveLength(0);
		send.mockRestore();
		const [first] = await runOn(monthsAfterUse(30), email);
		expect(first?.Subject).toBe(`${WARNING_SUBJECT}${longDate.format(new Date(monthsAfterUse(31)))}`);
	}, 60_000);
});
