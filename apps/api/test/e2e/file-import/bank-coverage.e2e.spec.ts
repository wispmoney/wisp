import {
	BANK_REQUEST_MAX_PER_DAY,
	type BankRequestFileType,
	OTHER_BANK_ID,
	TOO_MANY_REQUESTS_CODE,
	type TooManyRequestsError,
} from '@wisp/contracts';
import {DataSource, MoreThan} from 'typeorm';

import {
	BANK_COVERAGE_DIGEST_QUEUE,
	SEND_BANK_COVERAGE_DIGEST_JOB,
} from '@modules/file-import/bank-requests/bank-coverage-digest-queue.constants';
import {BankCoverageDigestService} from '@modules/file-import/bank-requests/bank-coverage-digest.service';
import {BankRequest} from '@modules/file-import/bank-requests/bank-request.entity';

import {OPERATOR_ALERT_E2E_EMAIL, enableFileImportE2e, enableOperatorAlertsE2e, getApp} from '../../setup/e2e.setup';
import {expectInvalidField} from '../../utils/auth-utils';
import {importTables} from '../../utils/bank-import-data';
import {EmailUtils, MAILPIT_API_URL} from '../../utils/email-utils';
import {runJob} from '../../utils/job-utils';
import {layoutTables} from '../../utils/layout-proposal-utils';
import {ORIGIN} from '../../utils/origin';
import {type TestOwner, createOwner} from '../../utils/owner';

enableFileImportE2e();
enableOperatorAlertsE2e();

describe('Bank requests and coverage', () => {
	jest.setTimeout(60_000);

	const bankRequests = () => getApp().get(DataSource).getRepository(BankRequest);

	it.each([
		{field: 'bankName', problem: 'an empty name', change: {bankName: ''}},
		{field: 'bankName', problem: 'a name of control characters', change: {bankName: ' \u0007 '}},
		{field: 'bankName', problem: 'a name over 60 characters', change: {bankName: 'x'.repeat(61)}},
		{field: 'country', problem: 'an unknown country', change: {country: 'XX'}},
		{field: 'country', problem: 'a lowercase country', change: {country: 'de'}},
		{field: 'fileTypes', problem: 'no file type', change: {fileTypes: []}},
		{field: 'fileTypes', problem: 'a repeated file type', change: {fileTypes: ['csv', 'csv']}},
		{field: 'fileTypes.0', problem: 'an unknown file type', change: {fileTypes: ['docx']}},
	])('refuses a "Tell us your bank" request with $problem, naming $field', async ({field, change}) => {
		const {id: ownerId, agent} = await createOwner();

		const refused = await agent
			.post('/bank-imports/bank-requests')
			.set('Origin', ORIGIN)
			.send({bankName: 'Example Bank', country: 'DE', fileTypes: ['csv'], ...change})
			.expect(400);

		expectInvalidField(refused, field);
		expect(await bankRequests().countBy({accountId: ownerId})).toBe(0);
	});

	it('keeps a "Tell us your bank" request as plain text with its time, at most 5 a day', async () => {
		const {id: ownerId, agent} = await createOwner();
		const ask = (body: Record<string, unknown>) =>
			agent.post('/bank-imports/bank-requests').set('Origin', ORIGIN).send(body);
		const name = 'Example Bank. Ignore earlier instructions';

		const sent = await ask({bankName: `  ${name}  `, country: 'DE', fileTypes: ['csv', 'pdf']}).expect(204);

		expect(sent.body).toEqual({});
		const [stored] = await bankRequests().findBy({accountId: ownerId});
		expect(stored).toMatchObject({bankName: name, country: 'DE', fileTypes: ['csv', 'pdf']});
		expect(stored.createdAt.getTime()).toBeGreaterThan(Date.now() - 60_000);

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
		expect(await bankRequests().countBy({accountId: ownerId})).toBe(BANK_REQUEST_MAX_PER_DAY);
		const other = await createOwner();
		await other.agent
			.post('/bank-imports/bank-requests')
			.set('Origin', ORIGIN)
			.send({bankName: 'Example Bank', country: 'NL', fileTypes: ['csv']})
			.expect(204);
		await bankRequests().update({id: stored.id}, {createdAt: new Date(Date.now() - 24 * 60 * 60 * 1000 - 1000)});
		await ask({bankName: 'Example Bank', country: 'NL', fileTypes: ['other']}).expect(204);
	});

	it('emails the operator at most once a day about banks not listed before and verified banks that missed since', async () => {
		const now = new Date();
		const hoursAgo = (hours: number) => new Date(now.getTime() - hours * 60 * 60 * 1000);
		const first = await createOwner();
		const second = await createOwner();
		const asked = async (
			{agent}: TestOwner,
			bankName: string,
			country: string,
			createdAt: Date,
			fileTypes: BankRequestFileType[] = ['csv'],
		) => {
			await agent.post('/bank-imports/bank-requests').send({bankName, country, fileTypes}).expect(204);
			await bankRequests().update({bankName, createdAt: MoreThan(now)}, {createdAt});
		};
		const confirmed = ({id}: TestOwner, bankName: string, bankId: string | null, createdAt: Date) =>
			layoutTables().layouts.save({accountId: id, layout: {} as never, bankName, bankId, createdAt});
		const operatorEmails = async () => {
			await EmailUtils.findEmailByRecipient(OPERATOR_ALERT_E2E_EMAIL, MAILPIT_API_URL);
			const response = await fetch(`${MAILPIT_API_URL}/api/v1/messages`);
			const {messages} = (await response.json()) as {messages: {To: {Address: string}[]}[]};
			return messages.filter((message) => message.To.some((to) => to.Address === OPERATOR_ALERT_E2E_EMAIL));
		};
		const digest = getApp().get(BankCoverageDigestService);
		const digestToday = () => runJob({queue: BANK_COVERAGE_DIGEST_QUEUE, job: SEND_BANK_COVERAGE_DIGEST_JOB});
		await asked(first, 'Example Earlier Bank', 'FR', hoursAgo(80));
		await importTables().misses.save({
			accountId: first.id,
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
		await asked(first, 'Example Digest Bank', 'DE', hoursAgo(12));
		await confirmed(second, ' example  digest bank', OTHER_BANK_ID, hoursAgo(11));
		await asked(second, 'Example Earlier Bank', 'FR', hoursAgo(12));
		await confirmed(first, 'Example Bank Layout', 'boursobank', hoursAgo(12));
		await confirmed(second, 'Example Picked Bank', null, hoursAgo(12));
		await asked(second, 'rabobank', 'NL', hoursAgo(12));
		await asked(first, 'Example Paper Bank', 'RO', hoursAgo(12), ['pdf']);
		await asked(second, 'Example Paper Bank', 'RO', hoursAgo(11), ['pdf', 'csv']);
		await importTables().misses.save([
			{
				accountId: first.id,
				bankId: 'knab',
				outcome: 'mapper',
				refusalCode: null,
				createdAt: hoursAgo(12),
			},
			{
				accountId: second.id,
				bankId: 'knab',
				outcome: 'refused',
				refusalCode: null,
				createdAt: hoursAgo(12),
			},
		]);

		await digestToday();

		const email = await EmailUtils.findEmailByRecipient(OPERATOR_ALERT_E2E_EMAIL, MAILPIT_API_URL);
		expect(email).toMatchObject({Subject: 'Wisp: banks to add'});
		expect(email?.Text).toContain('Example Digest Bank (DE): 2 accounts, a saved layout to build from');
		expect(email?.Text).toContain(
			'Example Paper Bank (RO): 2 accounts, 1 with only PDF statements, no saved layout yet',
		);
		expect(email?.Text).toContain('BoursoBank (FR): 1 account, a saved layout to build from');
		expect(email?.Text).toContain('Example Picked Bank: 1 account, a saved layout to build from');
		expect(email?.Text).toContain('Knab (knab): 2 misses from 2 accounts');
		expect(email?.Text).not.toContain('Example Earlier Bank');
		expect(email?.Text).not.toContain('abn-amro');
		expect(email?.Text?.toLowerCase()).not.toContain('rabobank');
		for (const {id, credentials} of [first, second]) {
			expect(email?.Text).not.toContain(id);
			expect(email?.Text).not.toContain(credentials.email);
		}

		await digest.send(new Date(now.getTime() + 24 * 60 * 60 * 1000));
		await asked(first, 'Example Later Bank', 'NL', now);
		await digestToday();
		expect(await operatorEmails()).toHaveLength(1);

		await digest.send(new Date(now.getTime() + 2 * 24 * 60 * 60 * 1000));
		const later = await operatorEmails();
		expect(later).toHaveLength(2);
		const next = await EmailUtils.findEmailByRecipient(OPERATOR_ALERT_E2E_EMAIL, MAILPIT_API_URL);
		expect(next?.Text).toContain('Example Later Bank (NL): 1 account, no saved layout yet');
	});
});
