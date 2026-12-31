import {getQueueToken} from '@nestjs/bullmq';
import {INestApplication} from '@nestjs/common';
import {ConfigService} from '@nestjs/config';
import {getRepositoryToken} from '@nestjs/typeorm';
import {IMPORT_REMINDER_ERROR_MESSAGES, type ImportReminder, type ImportReminderList} from '@wisp/contracts';
import {Queue} from 'bullmq';
import {randomUUID} from 'node:crypto';
import {Server} from 'node:net';
import request from 'supertest';
import TestAgent from 'supertest/lib/agent';
import {DataSource, Repository} from 'typeorm';

import {EmailJobData, EmailService} from '@core/email/email.service';
import {EMAIL_QUEUE} from '@core/queue/queue.constants';
import {Clock} from '@core/time/clock';
import {ACCOUNT_DELETED_EMAIL_SUBJECT} from '@modules/account/account-deletion.service';
import {BankImport} from '@modules/file-import/importing/bank-import.entity';
import {
	IMPORT_REMINDER_QUEUE,
	SEND_IMPORT_REMINDERS_JOB,
} from '@modules/import-reminders/import-reminder-queue.constants';
import {IMPORT_REMINDER_SUBJECT} from '@modules/import-reminders/import-reminder.service';

import {EXAMPLE_IBAN, OTHER_EXAMPLE_IBAN, camt053, exampleNlIban} from '../../fixtures/statement-file.fixture';
import {enableFileImportE2e, getApp, webOrigin, withRequestLimitsE2e} from '../../setup/e2e.setup';
import {expectInvalidField, uniqueEmail} from '../../utils/auth-utils';
import {EmailUtils, MAILPIT_API_URL} from '../../utils/email-utils';
import {importFile} from '../../utils/import-utils';
import {runJob} from '../../utils/job-utils';
import {createOwner} from '../../utils/owner';
import {waitForLocks} from '../../utils/wait-utils';

enableFileImportE2e();

const at = (day: string) => new Date(`${day}T09:00:00Z`);
const IMPORTED_AT = at('2027-01-04');

function statement(iban: string, bookingDate: string, info: string) {
	return Buffer.from(camt053([{iban, entries: [{amount: '12.40', indicator: 'DBIT', bookingDate, info}]}]));
}

describe('Import reminders', () => {
	let app: INestApplication<Server>;
	let httpServer: Server;
	let imports: Repository<BankImport>;
	let now: jest.SpyInstance<Date, []>;

	beforeAll(() => {
		app = getApp();
		httpServer = app.getHttpServer();
		imports = app.get(getRepositoryToken(BankImport));
		now = jest.spyOn(app.get(Clock), 'now').mockImplementation(() => new Date());
	});

	afterEach(() => now.mockImplementation(() => new Date()));
	afterAll(() => now.mockRestore());

	async function ownerWithTwoAccounts(timeZone = 'Europe/Amsterdam') {
		const owner = await createOwner({signup: {timeZone}});
		await importFile(owner.agent, statement(EXAMPLE_IBAN, '2026-12-20', 'Example Bakery'));
		await importFile(owner.agent, statement(OTHER_EXAMPLE_IBAN, '2026-12-21', 'Example Garage'));
		await imports.update({accountId: owner.id}, {createdAt: IMPORTED_AT});
		const {reminders: list} = await listOf(owner.agent);
		expect(list).toHaveLength(2);
		return {...owner, first: list[0].bankAccountId, second: list[1].bankAccountId};
	}

	async function ownerWithOneAccount(importedAt: Date, timeZone?: string) {
		const owner = await createOwner({signup: {timeZone}});
		await importFileAt(owner.agent, statement(EXAMPLE_IBAN, '2026-12-20', 'Example Bakery'), importedAt);
		const [{bankAccountId}] = (await listOf(owner.agent)).reminders;
		return {...owner, bankAccountId};
	}

	async function importFileAt(agent: TestAgent, file: Buffer, importedAt: Date) {
		const {id} = (await importFile(agent, file)).body;
		await imports.update({id}, {createdAt: importedAt});
	}

	async function listOf(agent: TestAgent): Promise<ImportReminderList> {
		return (await agent.get('/import-reminders').expect(200)).body;
	}

	async function reminderOf(agent: TestAgent, bankAccountId: string): Promise<ImportReminder> {
		return (await listOf(agent)).reminders.find((reminder) => reminder.bankAccountId === bankAccountId)!;
	}

	async function runAt(instant: Date, email: string) {
		now.mockReturnValue(instant);
		await runJob({queue: IMPORT_REMINDER_QUEUE, job: SEND_IMPORT_REMINDERS_JOB});
		return (await EmailUtils.findEmailsByRecipient(email, MAILPIT_API_URL)).filter(
			({Subject}) => Subject === IMPORT_REMINDER_SUBJECT,
		);
	}

	it('lists each imported-files account, out of date once its newest import is more than 35 days old, and saves its reminder day', async () => {
		const owner = await ownerWithTwoAccounts();
		expect((await owner.agent.get('/accounts/me').expect(200)).body).toMatchObject({importReminderStep: true});

		now.mockReturnValue(at('2027-02-08'));
		expect((await listOf(owner.agent)).reminders).toEqual([
			{
				bankAccountId: owner.first,
				lastImportedAt: IMPORTED_AT.toISOString(),
				outOfDate: false,
				day: null,
				paused: false,
				nextEmailDate: null,
			},
			expect.objectContaining({bankAccountId: owner.second, outOfDate: false, day: null}),
		]);
		now.mockReturnValue(at('2027-02-09'));
		expect((await listOf(owner.agent)).reminders.map(({outOfDate}) => outOfDate)).toEqual([true, true]);

		await importFileAt(owner.agent, statement(EXAMPLE_IBAN, '2027-01-31', 'Example Market'), at('2027-02-09'));
		expect((await listOf(owner.agent)).reminders.map(({outOfDate}) => outOfDate)).toEqual([false, true]);

		const saved = await owner.agent.put(`/import-reminders/${owner.first}`).send({day: 28}).expect(200);
		expect(saved.body).toMatchObject({
			bankAccountId: owner.first,
			day: 28,
			paused: false,
			nextEmailDate: '2027-02-28',
		});
		expect(await reminderOf(owner.agent, owner.first)).toMatchObject({day: 28});
		expect(await reminderOf(owner.agent, owner.second)).toMatchObject({day: null});
		await owner.agent.put(`/import-reminders/${owner.first}`).send({day: null}).expect(200);
		expect(await reminderOf(owner.agent, owner.first)).toMatchObject({day: null});
	}, 30_000);

	it.each([0, 29, 1.5, '5', undefined])('refuses %p as a reminder day, saving nothing', async (day) => {
		const {agent, bankData} = await createOwner({
			bankData: [{statementFiles: true, accounts: [{importedAt: IMPORTED_AT.toISOString()}]}],
		});
		const [{id}] = bankData[0].bankAccounts;

		expectInvalidField(await agent.put(`/import-reminders/${id}`).send({day}).expect(400), 'day');
		expect(await reminderOf(agent, id)).toMatchObject({day: null});
	});

	it('emails on the picked day unless an import came in the 14 days before, never for an account left off, and stops after two with no import until the next import', async () => {
		await EmailUtils.clearEmails(MAILPIT_API_URL);
		const owner = await ownerWithTwoAccounts();
		const email = owner.credentials.email;
		await owner.agent.put(`/import-reminders/${owner.first}`).send({day: 5}).expect(200);
		const nextEmailDate = async () => (await reminderOf(owner.agent, owner.first)).nextEmailDate;

		expect(await runAt(at('2027-02-04'), email)).toHaveLength(0);
		expect(await nextEmailDate()).toBe('2027-02-05');
		expect(await runAt(new Date('2027-02-05T06:00:00Z'), email)).toHaveLength(0);
		expect(await nextEmailDate()).toBe('2027-02-05');
		const india = await ownerWithTwoAccounts('Asia/Kolkata');
		await india.agent.put(`/import-reminders/${india.first}`).send({day: 5}).expect(200);
		const [first] = await runAt(at('2027-02-05'), email);
		expect(first).toBeDefined();
		expect(
			await EmailUtils.findEmailByRecipient(india.credentials.email, MAILPIT_API_URL, IMPORT_REMINDER_SUBJECT),
		).toBeDefined();
		const message = await EmailUtils.findEmailByRecipient(email, MAILPIT_API_URL, IMPORT_REMINDER_SUBJECT);
		const [turnOffUrl] = message!.Text.match(new RegExp(`${webOrigin()}/reminder-off#[A-Za-z0-9_-]{43}`))!;
		expect(EmailUtils.normalizeEmailText(message!.Text)).toBe(
			`Add a statement for Bank account ••4300
Download your newest statement from your bank's website, then add it in Wisp.
Add a statement ( ${webOrigin()}/import )
This reminder comes on day 5 of each month. It stops after two reminders in a row with no import, and starts again with your next import.
Wisp sent this email about your account. Questions? Write to support@wispmoney.com.
Turn off this reminder ( ${turnOffUrl} ) Wisp's official addresses ( ${webOrigin()}/help#official-addresses )`,
		);
		expect([...message!.HTML.matchAll(/href="([^"]+)"/g)].map(([, link]) => link)).toEqual([
			`${webOrigin()}/import`,
			turnOffUrl,
			`${webOrigin()}/help#official-addresses`,
		]);
		expect(message!.HTML).not.toMatch(/NL91|0417|DE89/);
		expect(await runAt(new Date('2027-02-05T15:00:00Z'), email)).toHaveLength(1);
		expect(await nextEmailDate()).toBe('2027-03-05');
		now.mockReturnValue(at('2027-02-06'));
		expect(await nextEmailDate()).toBe('2027-03-05');

		const [connection] = (await owner.agent.get('/bank-connections').expect(200)).body;
		await owner.agent
			.patch(`/bank-connections/${connection.id}/accounts/${owner.first}`)
			.send({alias: 'Rent & bills'})
			.expect(200);
		expect(await runAt(at('2027-03-05'), email)).toHaveLength(2);
		const renamed = await EmailUtils.findEmailByRecipient(email, MAILPIT_API_URL, IMPORT_REMINDER_SUBJECT);
		expect(EmailUtils.normalizeEmailText(renamed?.Text)).toMatch(/^Add a statement for Rent & bills\n/);
		expect(await reminderOf(owner.agent, owner.first)).toMatchObject({day: 5, paused: true, nextEmailDate: null});
		expect(await runAt(at('2027-04-05'), email)).toHaveLength(2);
		const moved = await owner.agent.put(`/import-reminders/${owner.first}`).send({day: 6}).expect(200);
		expect(moved.body).toMatchObject({day: 6, paused: true});
		await owner.agent.put(`/import-reminders/${owner.first}`).send({day: 5}).expect(200);
		expect(await reminderOf(owner.agent, owner.first)).toMatchObject({day: 5, paused: true});

		const lateImport = new Date('2027-04-21T21:30:00Z');
		await importFileAt(owner.agent, statement(EXAMPLE_IBAN, '2027-04-20', 'Example Market'), lateImport);
		now.mockReturnValue(lateImport);
		expect(await reminderOf(owner.agent, owner.first)).toMatchObject({
			day: 5,
			paused: false,
			nextEmailDate: '2027-06-05',
		});
		expect(await runAt(at('2027-05-05'), email)).toHaveLength(2);
		expect(await runAt(new Date('2027-05-05T21:05:00Z'), email)).toHaveLength(2);
		expect(await runAt(at('2027-06-05'), email)).toHaveLength(3);
		expect(await runAt(at('2027-07-05'), email)).toHaveLength(4);
		expect(await runAt(at('2027-08-05'), email)).toHaveLength(4);
	}, 30_000);

	it('names the account in its email as the app does: alone when no other account has the name, else with what tells them apart, and an IBAN only by its last digits', async () => {
		await EmailUtils.clearEmails(MAILPIT_API_URL);
		const importedAt = IMPORTED_AT.toISOString();
		const [household, joint] = [exampleNlIban(1234), exampleNlIban(5678)];
		const owner = await createOwner({
			bankData: [
				{
					statementFiles: true,
					accounts: [
						{alias: 'Current account', bankName: 'Example Bank', currency: 'EUR', importedAt},
						{alias: 'Current account', bankName: 'Example Bank', currency: 'USD', importedAt},
						{alias: 'Household', iban: household, importedAt},
						{alias: 'Household', iban: joint, importedAt},
						{alias: 'Savings', bankName: 'Example Bank', importedAt},
						{alias: 'Holidays', bankName: 'Example Bank', iban: EXAMPLE_IBAN, importedAt},
						{name: 'NL91 ABNA 0417 1643 00', iban: EXAMPLE_IBAN, importedAt},
						{name: 'DE89 3704 0044 0532 0130 00', iban: OTHER_EXAMPLE_IBAN, importedAt},
						{
							name: 'DE89 3704 0044 0532 0130 00',
							iban: OTHER_EXAMPLE_IBAN,
							currency: 'USD',
							importedAt,
						},
						{alias: `Rent ${EXAMPLE_IBAN}`, importedAt},
					],
				},
				{bankName: 'Other Bank', accounts: [{alias: 'Savings'}]},
			],
		});
		for (const {bankAccountId} of (await listOf(owner.agent)).reminders)
			await owner.agent.put(`/import-reminders/${bankAccountId}`).send({day: 5}).expect(200);

		const sent = await runAt(at('2027-02-05'), owner.credentials.email);

		const emails = await Promise.all(sent.map((message) => EmailUtils.wholeEmail(message, MAILPIT_API_URL)));
		const named = emails.map(
			({Text}) => /^Add a statement for (.+)$/m.exec(EmailUtils.normalizeEmailText(Text))?.[1],
		);
		expect(named.map((name) => name?.replaceAll('\u00a0', ' ')).sort()).toEqual([
			'Bank account ••3000 · EUR',
			'Bank account ••3000 · USD',
			'Bank account ••4300',
			'Current account · EUR',
			'Current account · USD',
			'Example Bank · Savings',
			'Holidays',
			'Household · ••1234',
			'Household · ••5678',
			'Rent ••4300',
		]);
		for (const {HTML, Text} of emails) expect(HTML + Text).not.toMatch(/0417|0532/);
	}, 30_000);

	it('sends no reminder to an owner who deletes the account while it is being queued', async () => {
		const owner = await ownerWithOneAccount(IMPORTED_AT);
		const {password} = owner.credentials;
		await owner.agent.put(`/import-reminders/${owner.bankAccountId}`).send({day: 5}).expect(200);
		const emails = app.get(EmailService);
		const send = emails.send.bind(emails);
		let deletion!: Promise<unknown>;
		jest.spyOn(emails, 'send').mockImplementationOnce(async (...reminder) => {
			deletion = owner.agent.delete('/accounts/me').send({password}).expect(204).then();
			await Promise.race([deletion, waitForLocks(app.get(DataSource), 1)]);
			await send(...reminder);
		});
		const queue = app.get<Queue<EmailJobData>>(getQueueToken(EMAIL_QUEUE));

		await queue.pause();
		try {
			now.mockReturnValue(at('2027-02-05'));
			await runJob({queue: IMPORT_REMINDER_QUEUE, job: SEND_IMPORT_REMINDERS_JOB});
			await deletion;

			const waiting = (await queue.getWaiting()).filter(({data}) => data.accountId === owner.id);
			expect(waiting.map(({data}) => data.subject)).toEqual([ACCOUNT_DELETED_EMAIL_SUBJECT]);
		} finally {
			await queue.resume();
		}
	}, 30_000);

	it('names no next email day while file import, and with it the reminder job, is off', async () => {
		const owner = await ownerWithOneAccount(IMPORTED_AT);
		await owner.agent.put(`/import-reminders/${owner.bankAccountId}`).send({day: 28}).expect(200);
		const config = app.get(ConfigService);
		config.set('FILE_IMPORT_ENABLED', false);
		try {
			expect(await reminderOf(owner.agent, owner.bankAccountId)).toMatchObject({day: 28, nextEmailDate: null});
		} finally {
			config.set('FILE_IMPORT_ENABLED', true);
		}
	});

	it('names the day of the next email by the last hourly run on a clock offset by half an hour', async () => {
		await EmailUtils.clearEmails(MAILPIT_API_URL);
		const lateImport = new Date('2027-01-23T02:50:00Z');
		const owner = await ownerWithOneAccount(lateImport, 'America/St_Johns');
		await owner.agent.put(`/import-reminders/${owner.bankAccountId}`).send({day: 5}).expect(200);
		now.mockReturnValue(lateImport);
		expect(await reminderOf(owner.agent, owner.bankAccountId)).toMatchObject({nextEmailDate: '2027-02-05'});

		expect(await runAt(new Date('2027-02-06T02:05:00Z'), owner.credentials.email)).toHaveLength(0);
		expect(await runAt(new Date('2027-02-06T03:05:00Z'), owner.credentials.email)).toHaveLength(1);
	});

	it('sends a reminder that was queued as plain text', async () => {
		const email = uniqueEmail();
		const text = "It's time to import the newest statement for Bank account ••4300.";
		await app.get(EmailService).send({to: email, subject: IMPORT_REMINDER_SUBJECT, text}, randomUUID());
		const message = await EmailUtils.findEmailByRecipient(email, MAILPIT_API_URL, IMPORT_REMINDER_SUBJECT);
		expect(message).toMatchObject({HTML: ''});
		expect(message!.Text.trim()).toBe(text);
	});

	it('turns the reminder off from the link in its email, without logging in', async () => {
		await EmailUtils.clearEmails(MAILPIT_API_URL);
		const owner = await ownerWithTwoAccounts();
		const email = owner.credentials.email;
		await owner.agent.put(`/import-reminders/${owner.first}`).send({day: 5}).expect(200);
		await owner.agent.put(`/import-reminders/${owner.second}`).send({day: 5}).expect(200);
		const sent = await runAt(at('2027-02-05'), email);
		expect(sent).toHaveLength(2);
		const message = await EmailUtils.findEmailByRecipient(email, MAILPIT_API_URL, IMPORT_REMINDER_SUBJECT);
		const token = message!.Text.match(/\/reminder-off#([A-Za-z0-9_-]+)/)![1];
		const remindedAccount = message!.Text.includes('••4300') ? owner.first : owner.second;
		const otherAccount = remindedAccount === owner.first ? owner.second : owner.first;

		const unsubscribe = (body: object) =>
			request(httpServer).post('/import-reminders/unsubscribe').set('Origin', webOrigin()).send(body);
		expect((await unsubscribe({token: 'A'.repeat(43)}).expect(404)).body).toEqual({
			statusCode: 404,
			code: 'reminder_link_invalid',
			message: IMPORT_REMINDER_ERROR_MESSAGES.reminder_link_invalid,
		});
		expectInvalidField(await unsubscribe({}).expect(400), 'token');
		await unsubscribe({token}).expect(204);
		await unsubscribe({token}).expect(204);

		expect(await reminderOf(owner.agent, remindedAccount)).toMatchObject({day: null});
		expect(await reminderOf(owner.agent, otherAccount)).toMatchObject({day: 5});
		expect(await runAt(at('2027-03-05'), email)).toHaveLength(3);
	}, 30_000);

	it("turns the reminder off from the mail app's own unsubscribe button, whose request carries no login or origin", async () => {
		await EmailUtils.clearEmails(MAILPIT_API_URL);
		const owner = await ownerWithTwoAccounts();
		await owner.agent.put(`/import-reminders/${owner.first}`).send({day: 5}).expect(200);
		await owner.agent.put(`/import-reminders/${owner.second}`).send({day: 6}).expect(200);
		const [email] = await runAt(at('2027-02-05'), owner.credentials.email);
		const headers = await EmailUtils.headersOf(email, MAILPIT_API_URL);
		expect(headers).toMatchObject({
			'List-Unsubscribe-Post': ['List-Unsubscribe=One-Click'],
			'Auto-Submitted': ['auto-generated'],
			'X-Auto-Response-Suppress': ['OOF, AutoReply'],
		});
		const [, path] = headers['List-Unsubscribe'][0].match(
			new RegExp(`^<${webOrigin()}/api(/import-reminders/one-click-unsubscribe/[A-Za-z0-9_-]{43})>$`),
		)!;
		const oneClick = (to: string) => request(httpServer).post(to).type('form').send('List-Unsubscribe=One-Click');

		await request(httpServer).get(path).expect(404);
		await oneClick(`/import-reminders/one-click-unsubscribe/${'A'.repeat(43)}`).expect(404);
		expectInvalidField(await oneClick('/import-reminders/one-click-unsubscribe/not-a-code').expect(400), 'token');
		expect(await reminderOf(owner.agent, owner.first)).toMatchObject({day: 5});

		const answer = await oneClick(path).expect(204);
		expect(answer.headers['set-cookie']).toBeUndefined();
		await oneClick(path).expect(204);
		expect(await reminderOf(owner.agent, owner.first)).toMatchObject({day: null});
		expect(await reminderOf(owner.agent, owner.second)).toMatchObject({day: 6});
	}, 30_000);

	it(
		'takes 300 one-click requests a minute from one mail provider address, then refuses',
		() =>
			withRequestLimitsE2e(async () => {
				const oneClick = () =>
					request(httpServer).post(`/import-reminders/one-click-unsubscribe/${'A'.repeat(43)}`);
				for (let sent = 0; sent < 300; sent++) await oneClick().expect(404);
				await oneClick().expect(429);
			}),
		30_000,
	);
});
