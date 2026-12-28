import {getQueueToken} from '@nestjs/bullmq';
import type {Account} from '@wisp/contracts';
import {OTHER_BANK_ID, TOO_MANY_REQUESTS_CODE} from '@wisp/contracts';
import {Queue} from 'bullmq';
import TestAgent from 'supertest/lib/agent';

import {EMAIL_QUEUE} from '@core/queue/queue.constants';
import {COMPUTER_LINK_WINDOW} from '@core/rate-limit/rate-limit.module';
import {AccountService} from '@modules/account/account.service';
import {ADD_DATA_REMINDER_QUEUE} from '@modules/add-data-reminder/add-data-reminder-queue.constants';
import type {AddDataReminderJob} from '@modules/add-data-reminder/add-data-reminder.service';

import {EXAMPLE_IBAN, camt053} from '../../fixtures/statement-file.fixture';
import {enableFileImportE2e, endRequestWindowsE2e, getApp, withRequestLimitsE2e} from '../../setup/e2e.setup';
import {expectInvalidField} from '../../utils/auth-utils';
import {
	authorizeBank,
	bankSession,
	connectThroughBank,
	mockBankProvider,
	returnFromBank,
} from '../../utils/bank-provider';
import {EmailUtils, MAILPIT_API_URL} from '../../utils/email-utils';
import {importFile} from '../../utils/import-utils';
import {createOwner} from '../../utils/owner';
import {waitFor} from '../../utils/wait-utils';

enableFileImportE2e();

const REMINDER = '/accounts/me/add-data-reminder';
const COMPUTER_LINK = '/accounts/me/computer-link';
const COMPUTER_LINKS_PER_HOUR = 5;
const THREE_DAYS_MS = 3 * 24 * 60 * 60 * 1000;

const readAccount = async (agent: TestAgent): Promise<Account> => (await agent.get('/accounts/me').expect(200)).body;

const importStatement = (agent: TestAgent) =>
	importFile(
		agent,
		Buffer.from(
			camt053([
				{
					iban: EXAMPLE_IBAN,
					entries: [{amount: '12.40', indicator: 'DBIT', bookingDate: '2026-12-20', info: 'Example Bakery'}],
				},
			]),
		),
	);

async function askForReminder(agent: TestAgent): Promise<AddDataReminderJob> {
	const {id, addDataReminderAt}: Account = (await agent.put(REMINDER).expect(200)).body;
	return {accountId: id, at: addDataReminderAt!};
}

async function plannedReminders(accountId: string) {
	const queue = getApp().get<Queue<AddDataReminderJob>>(getQueueToken(ADD_DATA_REMINDER_QUEUE));
	return (await queue.getDelayed()).filter(({data}) => data.accountId === accountId);
}

async function remindersAfter(job: AddDataReminderJob, email: string) {
	const reminder = (await plannedReminders(job.accountId)).find(({data}) => data.at === job.at);
	if (reminder) {
		await reminder.promote();
		const state = await waitFor(
			() => reminder.getState(),
			(current) => ['unknown', 'completed', 'failed'].includes(current),
		);
		expect(state).not.toBe('failed');
	}
	return (await EmailUtils.findEmailsByRecipient(email, MAILPIT_API_URL)).filter(({Subject}) =>
		Subject.startsWith('Your reminder'),
	);
}

describe('First setup', () => {
	it('is open for a new account, keeps the picked bank, and ends when it is skipped', async () => {
		const {agent} = await createOwner();
		expect(await readAccount(agent)).toMatchObject({
			setupDoneAt: null,
			statementBankId: null,
			addDataReminderAt: null,
		});

		await agent.patch('/accounts/me').send({statementBankId: 'rabobank'}).expect(200);
		await agent.patch('/accounts/me').send({setupDone: true}).expect(200);
		const skipped = await readAccount(agent);
		expect(skipped).toMatchObject({setupDoneAt: expect.any(String), statementBankId: 'rabobank'});

		await agent.patch('/accounts/me').send({setupDone: true, statementBankId: OTHER_BANK_ID}).expect(200);
		expect(await readAccount(agent)).toMatchObject({
			setupDoneAt: skipped.setupDoneAt,
			statementBankId: OTHER_BANK_ID,
		});
	});

	it('keeps the time it first ended when two devices end it at once', async () => {
		const {agent, id} = await createOwner();
		await agent.patch('/accounts/me').send({setupDone: true}).expect(200);
		const {setupDoneAt} = await readAccount(agent);

		await getApp()
			.get(AccountService)
			.updateSettings(id, {setupDoneAt: new Date(Date.now() + THREE_DAYS_MS)});

		expect(await readAccount(agent)).toMatchObject({setupDoneAt});
	});

	it('refuses a bank that is not in the list, changing nothing', async () => {
		const {agent} = await createOwner();
		await agent.patch('/accounts/me').send({statementBankId: 'rabobank'}).expect(200);

		expectInvalidField(
			await agent.patch('/accounts/me').send({statementBankId: 'example-bank'}).expect(400),
			'statementBankId',
		);

		expect(await readAccount(agent)).toMatchObject({statementBankId: 'rabobank'});
	});

	it('ends with the first import, and every later import clears the picked bank', async () => {
		const {agent} = await createOwner();
		await agent.patch('/accounts/me').send({statementBankId: 'rabobank'}).expect(200);
		await agent.put(REMINDER).expect(200);

		await importStatement(agent);

		const imported = await readAccount(agent);
		expect(imported).toMatchObject({
			setupDoneAt: expect.any(String),
			statementBankId: null,
			addDataReminderAt: null,
		});

		await agent.patch('/accounts/me').send({statementBankId: 'bunq'}).expect(200);
		await importStatement(agent);
		expect(await readAccount(agent)).toMatchObject({setupDoneAt: imported.setupDoneAt, statementBankId: null});
	});

	it('ends with a connected bank, and stays open when connecting is cancelled', async () => {
		const provider = await mockBankProvider();
		const {agent} = await createOwner();
		await agent.patch('/accounts/me').send({statementBankId: 'rabobank'}).expect(200);

		await returnFromBank({state: await authorizeBank(agent, provider), error: 'access_denied'}, 'cancelled');
		expect(await readAccount(agent)).toMatchObject({setupDoneAt: null, statementBankId: 'rabobank'});

		await connectThroughBank(
			agent,
			provider,
			bankSession('first-session', [{uid: 'first-account', identificationHash: 'first-hash', currency: 'EUR'}]),
		);
		expect(await readAccount(agent)).toMatchObject({setupDoneAt: expect.any(String), statementBankId: null});
	});
});

describe('Reminder to add data', () => {
	it('is set once for three days later, and emails the steps of the picked bank once', async () => {
		const {agent, credentials} = await createOwner();
		await agent.patch('/accounts/me').send({statementBankId: 'rabobank'}).expect(200);
		const before = Date.now();

		const job = await askForReminder(agent);

		expect(Date.parse(job.at)).toBeGreaterThanOrEqual(before + THREE_DAYS_MS);
		expect(Date.parse(job.at)).toBeLessThanOrEqual(Date.now() + THREE_DAYS_MS);
		expect(await askForReminder(agent)).toEqual(job);
		expect((await plannedReminders(job.accountId)).map(({data}) => data)).toEqual([job]);

		const [reminder] = await remindersAfter(job, credentials.email);
		expect(await askForReminder(agent)).toEqual(job);
		expect(await remindersAfter(job, credentials.email)).toHaveLength(1);
		const email = await EmailUtils.findEmailByRecipient(credentials.email, MAILPIT_API_URL, reminder.Subject);
		expect(email!.Subject).toBe('Your reminder to add your Rabobank transactions');
		expect(email!.Text).toContain('Log in to Rabo Online Bankieren.');
		expect(email!.Text).toContain('/add-data?step=file&bank=rabobank');
	});

	it('asks for the bank when none was picked', async () => {
		const {agent, credentials} = await createOwner();

		const [reminder] = await remindersAfter(await askForReminder(agent), credentials.email);

		expect(reminder.Subject).toBe('Your reminder to add your transactions');
	});

	it.each<[string, (agent: TestAgent) => Promise<unknown>]>([
		['it was taken back', (agent) => agent.delete(REMINDER).expect(200)],
		['a statement was imported', importStatement],
	])('sends nothing once %s', async (_case, happened) => {
		const {agent, credentials} = await createOwner();
		const job = await askForReminder(agent);

		await happened(agent);

		expect(await readAccount(agent)).toMatchObject({addDataReminderAt: null});
		expect(await remindersAfter(job, credentials.email)).toEqual([]);
	});

	it('goes out for an account whose only import was removed again', async () => {
		const {agent, credentials} = await createOwner();
		const {id} = (await importStatement(agent)).body;
		await agent.delete(`/bank-imports/${id}`).expect(204);

		expect(await remindersAfter(await askForReminder(agent), credentials.email)).toHaveLength(1);
	});

	it('is sent by the job that checks it, without waiting for other emails', async () => {
		const {agent, credentials} = await createOwner();
		const job = await askForReminder(agent);
		const emails = getApp().get<Queue>(getQueueToken(EMAIL_QUEUE));

		await emails.pause();
		try {
			expect(await remindersAfter(job, credentials.email)).toHaveLength(1);
		} finally {
			await emails.resume();
		}
	});

	it('sends nothing to an account that already had data when it asked', async () => {
		const {agent, credentials} = await createOwner();
		await importStatement(agent);

		expect(await remindersAfter(await askForReminder(agent), credentials.email)).toEqual([]);
	});
});

describe('Link for a computer', () => {
	const emailWith = (email: string, subject: string) =>
		EmailUtils.findEmailByRecipient(email, MAILPIT_API_URL, subject);

	it("is emailed to the owner's own address and opens the file step of the named bank", async () => {
		const {agent, credentials} = await createOwner();
		const stranger = 'someone-else@example.test';

		await agent.post(COMPUTER_LINK).send({bankId: 'rabobank', email: stranger, to: stranger}).expect(204);

		const email = await emailWith(credentials.email, 'Your link to add your Rabobank file');
		expect(email!.Text).toContain('/add-data?step=file&bank=rabobank');
		expect(await EmailUtils.findEmailsByRecipient(stranger, MAILPIT_API_URL)).toEqual([]);
	});

	it('names no bank for one outside the list, and refuses a bank it does not know', async () => {
		const {agent, credentials} = await createOwner();

		expectInvalidField(await agent.post(COMPUTER_LINK).send({bankId: 'example-bank'}).expect(400), 'bankId');
		await agent.post(COMPUTER_LINK).send({bankId: OTHER_BANK_ID}).expect(204);

		const email = await emailWith(credentials.email, 'Your link to add your file');
		expect(email!.Text).toContain(`/add-data?step=file&bank=${OTHER_BANK_ID}`);
	});

	it('is sent only so often in an hour, counted for each account', () =>
		withRequestLimitsE2e(async () => {
			const {agent} = await createOwner();
			const {agent: other} = await createOwner();
			const ask = (owner: TestAgent) => owner.post(COMPUTER_LINK).send({bankId: 'rabobank'});
			for (let sent = 0; sent < COMPUTER_LINKS_PER_HOUR; sent++) await ask(agent).expect(204);

			expect((await ask(agent).expect(429)).body).toMatchObject({code: TOO_MANY_REQUESTS_CODE});
			await ask(other).expect(204);

			await endRequestWindowsE2e(COMPUTER_LINK_WINDOW);
			await ask(agent).expect(204);
		}));
});

describe('The step that asks for an import reminder', () => {
	it('is there for a new account and stays away once it is closed', async () => {
		const {agent} = await createOwner();
		expect(await readAccount(agent)).toMatchObject({importReminderStep: true});

		await agent.patch('/accounts/me').send({importReminderStep: true}).expect(400);
		await agent.patch('/accounts/me').send({importReminderStep: false}).expect(200);

		expect(await readAccount(agent)).toMatchObject({importReminderStep: false});
	});
});
