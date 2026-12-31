import {Messages} from '@anthropic-ai/sdk/resources/messages';
import {MailerService} from '@nestjs-modules/mailer';
import {getQueueToken} from '@nestjs/bullmq';
import {DEMO_ERROR_MESSAGES} from '@wisp/contracts';
import {Queue} from 'bullmq';
import {DataSource, Not} from 'typeorm';

import {ClaudeCalls} from '@core/anthropic/claude-calls.service';
import {DEMO_CHANGES} from '@core/demo/demo-locks';
import {EmailService} from '@core/email/email.service';
import {EMAIL_QUEUE} from '@core/queue/queue.constants';
import {ACCOUNT_CLEANUP_QUEUE, CLEAN_UP_INACTIVE_ACCOUNTS_JOB} from '@modules/account/account-cleanup-queue.constants';
import {Account} from '@modules/account/account.entity';
import {BankTransaction} from '@modules/banking/bank-transaction.entity';
import {LogoDevClient} from '@modules/banking/merchant-logos/logo-dev.client';
import {
	CHECK_MERCHANT_SITES_JOB,
	IDENTIFY_MERCHANTS_JOB,
	MERCHANT_LOGO_QUEUE,
	RECONCILE_MERCHANT_LOGOS_JOB,
} from '@modules/banking/merchant-logos/merchant-logo-queue.constants';
import {MerchantLogo} from '@modules/banking/merchant-logos/merchant-logo.entity';
import {MerchantSiteFetcher} from '@modules/banking/merchant-logos/merchant-site-fetcher';
import {Merchant} from '@modules/banking/merchant-logos/merchant.entity';

import {
	enableAiCategorizationE2e,
	enableFileImportMapperE2e,
	enableMerchantLogosE2e,
	getApp,
} from '../../setup/e2e.setup';
import {HOURLY_SWEEP, categorizeJob} from '../../utils/ai-categorization';
import {DELETE_UNUSED_DEMOS, closeDemo, openDemo, removeDemos, startDemo} from '../../utils/demo-utils';
import {runJob, waitForIdleQueue} from '../../utils/job-utils';
import {registeredRoutes} from '../../utils/registered-routes';
import {stopClockAt} from '../../utils/test-clock';

enableAiCategorizationE2e();
enableMerchantLogosE2e();
enableFileImportMapperE2e();

const THREE_YEARS_MS = 3 * 366 * 24 * 60 * 60 * 1000;
const ID = '00000000-0000-4000-8000-000000000000';
const REFUSAL = {statusCode: 403, code: 'needs_real_account', message: DEMO_ERROR_MESSAGES.needs_real_account};

const LOCKED_CHANGES: Record<string, string[]> = {
	'connecting and syncing a bank': [
		'post /bank-connections/authorize',
		'post /bank-connections/:connectionId/refresh',
		'post /bank-connections/join',
		'post /bank-connections/join/undo/:undoId',
	],
	'importing a file': [
		'post /bank-imports',
		'post /bank-imports/preview',
		'post /bank-imports/layout-proposals',
		'post /bank-imports/layout-proposals/:proposalId/confirm',
		'post /bank-imports/layout-proposals/:proposalId/correct',
		'post /bank-imports/layout-proposals/:proposalId/reject',
		'delete /bank-imports/layouts/:layoutId',
		'post /bank-imports/:importId/doubtful-rows/:rowId/resolve',
		'post /bank-imports/:importId/never-sent-rows/add',
	],
	'changing the email or password': [
		'post /auth/change-email/request',
		'post /auth/change-email/verify',
		'delete /auth/change-email',
		'post /auth/change-password',
	],
	'two-factor authentication': [
		'post /auth/two-factor/setup',
		'post /auth/two-factor/enable',
		'post /auth/two-factor/disable',
	],
	'access tokens': ['post /personal-access-tokens', 'delete /personal-access-tokens/:id'],
	'what sends an email': [
		'post /bank-imports/bank-requests',
		'post /data-exports',
		'put /import-reminders/:bankAccountId',
		'put /accounts/me/add-data-reminder',
		'delete /accounts/me/add-data-reminder',
		'post /accounts/me/computer-link',
	],
	'the operator’s controls': ['patch /operator/settings', 'put /operator/not-counted'],
	'the test data': ['post /test-data/bank-connections'],
};

const askClaude = jest.spyOn(Messages.prototype, 'create').mockRejectedValue(new Error('Synthetic model'));
const sendMail = jest.spyOn(MailerService.prototype, 'sendMail').mockResolvedValue(undefined as never);
jest.spyOn(LogoDevClient.prototype, 'findLogo').mockResolvedValue({status: 'none'});
jest.spyOn(MerchantSiteFetcher.prototype, 'fetch').mockRejectedValue(new Error('Synthetic offline site'));

describe('What a demo may not do', () => {
	jest.setTimeout(60_000);

	let dataSource: DataSource;

	beforeAll(() => {
		dataSource = getApp().get(DataSource);
	});

	beforeEach(async () => {
		askClaude.mockClear();
		sendMail.mockClear();
		await openDemo();
	});

	afterEach(async () => {
		await removeDemos();
		await closeDemo();
	});

	afterAll(() => jest.restoreAllMocks());

	it.each(
		Object.entries(LOCKED_CHANGES).flatMap(([change, routes]) => routes.map((route) => [change, route] as const)),
	)('refuses %s, saying it needs a real account: %s', async (_, route) => {
		const {agent} = await startDemo();
		const [method, path] = route.split(' ') as ['post' | 'put' | 'patch' | 'delete', string];
		const {status, body} = await agent[method](path.replace(/:\w+/g, ID)).send({});
		expect({status, body}).toEqual({status: 403, body: REFUSAL});
	});

	it('has decided every change a logged-in person can make', () => {
		const changes = registeredRoutes(getApp())
			.filter(({method, needsSession}) => needsSession && !['get', 'head'].includes(method))
			.map(({method, path}) => `${method} ${path}`);
		const open = [...DEMO_CHANGES].map((change) => change.replace(/^\w+/, (method) => method.toLowerCase()));

		expect([...open, ...Object.values(LOCKED_CHANGES).flat()].sort()).toEqual([...new Set(changes)].sort());
	});

	it('refuses turning AI on while other settings are saved', async () => {
		const {agent} = await startDemo();
		expect((await agent.patch('/accounts/me').send({aiCategorizationEnabled: true}).expect(403)).body).toEqual(
			REFUSAL,
		);
		const {body} = await agent.patch('/accounts/me').send({monthStartDay: 25}).expect(200);
		expect(body).toMatchObject({monthStartDay: 25, aiCategorizationEnabled: false});
	});

	it('refuses any call to the AI for a demo, whatever asks for it', async () => {
		const {id: demoId} = await startDemo();
		const request = {model: 'test-model', max_tokens: 1, messages: []};
		const call = {kind: 'example', items: 1, timeoutMs: 1000};
		await expect(
			getApp()
				.get(ClaudeCalls)
				.create({...call, usage: {accountId: demoId, kind: 'CATEGORIZE'}}, request),
		).rejects.toMatchObject({code: 'needs_real_account'});
		expect(askClaude).not.toHaveBeenCalled();
	});

	it('asks the AI nothing about a demo’s rows and merchants, also with its AI setting forced on', async () => {
		const {id: demoId} = await startDemo();
		await dataSource.getRepository(Account).update({id: demoId}, {aiCategorizationEnabled: true});
		const [row] = await dataSource
			.getRepository(BankTransaction)
			.find({where: {bankAccount: {bankConnection: {accountId: demoId}}}, take: 1});
		await dataSource
			.getRepository(BankTransaction)
			.update({id: row.id}, {categoryStatus: 'PENDING', category: null, categorySource: null});
		await dataSource
			.getRepository(MerchantLogo)
			.update({domain: Not('')}, {status: 'READY', siteTextVersion: 'read'});
		const [merchant] = await dataSource
			.getRepository(Merchant)
			.find({where: {accountId: demoId, status: 'IDENTIFIED'}, take: 1});
		await dataSource.getRepository(Merchant).update({id: merchant.id}, {status: 'PENDING'});

		await runJob({...categorizeJob([row.id]), attempts: 1}).catch(() => undefined);
		await runJob(HOURLY_SWEEP);
		await runJob({queue: MERCHANT_LOGO_QUEUE, job: CHECK_MERCHANT_SITES_JOB, data: {accountId: demoId}});
		await waitForIdleQueue(MERCHANT_LOGO_QUEUE);

		expect(askClaude).not.toHaveBeenCalled();
	});

	it('leaves a demo out of the hourly work on merchants', async () => {
		const {id: demoId} = await startDemo();
		const merchants = dataSource.getRepository(Merchant);
		const [removed, pending, checked] = await merchants.find({
			where: {accountId: demoId, status: 'IDENTIFIED'},
			take: 3,
		});
		await merchants.delete({id: removed.id});
		await merchants.update({id: pending.id}, {status: 'PENDING'});
		await dataSource
			.getRepository(MerchantLogo)
			.update({id: checked.logoId!}, {status: 'READY', siteTextVersion: 'read'});
		const stored = () => merchants.find({where: {accountId: demoId}, order: {id: 'ASC'}});
		const before = await stored();
		const add = jest.spyOn(getApp().get<Queue>(getQueueToken(MERCHANT_LOGO_QUEUE)), 'add');

		await runJob({queue: MERCHANT_LOGO_QUEUE, job: RECONCILE_MERCHANT_LOGOS_JOB});
		await waitForIdleQueue(MERCHANT_LOGO_QUEUE);

		const asked = add.mock.calls.filter(([name]) =>
			[IDENTIFY_MERCHANTS_JOB, CHECK_MERCHANT_SITES_JOB].includes(name as string),
		);
		add.mockRestore();
		expect(asked).toEqual([]);
		expect(await stored()).toEqual(before);
	});

	it('refuses any email about a demo, and sends none from its start to its end', async () => {
		const {id: demoId} = await startDemo();
		const emails = getApp().get(EmailService);
		const options = {to: 'user@example.com', subject: 'Example', text: 'Example'};
		await expect(emails.send(options, demoId)).rejects.toMatchObject({code: 'needs_real_account'});
		await expect(emails.deliverNow(options, demoId)).rejects.toMatchObject({code: 'needs_real_account'});

		expect(sendMail).not.toHaveBeenCalled();
		const clock = stopClockAt(new Date(Date.now() + THREE_YEARS_MS).toISOString());
		await runJob({queue: ACCOUNT_CLEANUP_QUEUE, job: CLEAN_UP_INACTIVE_ACCOUNTS_JOB});
		await runJob(DELETE_UNUSED_DEMOS);
		clock.restore();

		expect(await dataSource.getRepository(Account).existsBy({id: demoId})).toBe(false);
		expect(await getApp().get<Queue>(getQueueToken(EMAIL_QUEUE)).getJobCountByTypes('waiting', 'delayed')).toBe(0);
		expect(sendMail.mock.calls.filter(([{to}]) => !to)).toEqual([]);
	});
});
