import type {ExampleAnswers} from '@wisp/contracts';
import request from 'supertest';
import {DataSource} from 'typeorm';

import {Clock} from '@core/time/clock';
import {MerchantLogo} from '@modules/banking/merchant-logos/merchant-logo.entity';
import {ExampleAccountService} from '@modules/example-account/example-account.service';
import {
	EXAMPLE_ANSWERS_QUEUE,
	PREPARE_EXAMPLE_ANSWERS_JOB,
} from '@modules/example-answers/example-answers-queue.constants';
import {ExampleAnswersService} from '@modules/example-answers/example-answers.service';

import {
	enableAiCategorizationE2e,
	enableFileImportE2e,
	enableMerchantLogosE2e,
	getApp,
	webOrigin,
	withRequestLimitsE2e,
} from '../../setup/e2e.setup';
import {closeDemo, demoIds} from '../../utils/demo-utils';
import {runJob} from '../../utils/job-utils';
import {mockMerchantSources} from '../../utils/merchant-sources';
import {createOwner} from '../../utils/owner';

enableAiCategorizationE2e();
enableFileImportE2e();
enableMerchantLogosE2e();

const SITE = 'https://site.example.test';
const PATH = '/example-answers';
const TODAY = '2027-05-19';
const PREPARE = {queue: EXAMPLE_ANSWERS_QUEUE, job: PREPARE_EXAMPLE_ANSWERS_JOB};
const LOGO = Buffer.from('an invented picture');

const IDS = /\b[0-9a-f]{32}\b|[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/g;

const ask = () => request(getApp().getHttpServer()).get(PATH);
const answers = async () => (await ask().expect(200)).body as ExampleAnswers;
const comparable = (value: unknown) =>
	JSON.stringify(value, (key, part: unknown) =>
		['imports', 'accounts'].includes(key)
			? (part as object[]).map((one) => JSON.stringify(one).replace(IDS, 'id')).sort()
			: part,
	)
		.replace(IDS, 'id')
		.replace(/\d{4}-\d\d-\d\dT[\d:.]+Z/g, 'moment');

describe('The example account’s prepared answers', () => {
	jest.setTimeout(60_000);

	let today: string;
	let clock: jest.SpyInstance;

	beforeAll(async () => {
		await closeDemo();
		await mockMerchantSources();
		await getApp()
			.get(DataSource)
			.getRepository(MerchantLogo)
			.insert({domain: 'netflix.com', status: 'READY', version: 'a'.repeat(64), image: LOGO});
	});

	beforeEach(() => {
		today = TODAY;
		clock = jest.spyOn(getApp().get(Clock), 'now').mockImplementation(() => new Date(`${today}T12:00:00.000Z`));
	});

	afterEach(() => clock.mockRestore());

	it('answers 503 until the first ones are ready, then what a real account with the same data reads that day', async () => {
		const early = await ask().expect(503);
		expect(early.headers['cache-control']).toBe('no-store');

		await runJob(PREPARE);
		const prepared = await answers();
		expect(prepared.day).toBe(TODAY);

		const owner = await createOwner();
		await getApp().get(ExampleAccountService).load(owner.id, TODAY);
		const paths = Object.keys(prepared.reads).filter((path) => path !== '/accounts/me');
		expect(paths.length).toBeGreaterThan(15);
		for (const path of paths) {
			const {body} = (await owner.agent.get(path).expect(200)) as {body: unknown};
			expect(comparable(prepared.reads[path])).toBe(comparable(body));
		}
	});

	it('leaves no account behind, and carries nothing of the real accounts', async () => {
		const owner = await createOwner();
		today = '2027-05-20';
		await runJob(PREPARE);

		expect(await demoIds()).toEqual([]);
		const prepared = await answers();
		expect(prepared.reads['/accounts/me']).toMatchObject({email: null, isDemo: true});
		const text = JSON.stringify(prepared);
		expect(text).not.toContain(owner.id);
		expect(text).not.toContain('@');
	});

	it('brings the stored logos of the example’s own brands with it', async () => {
		const {reads, logos} = await answers();
		const named = new Set(JSON.stringify(reads).match(/\/merchant-logos\/[\w/-]+/g));
		expect(Object.keys(logos)).toEqual([...named]);
		expect(Object.values(logos)).toContain(`data:image/png;base64,${LOGO.toString('base64')}`);
		for (const logo of Object.values(logos)) expect(logo).toMatch(/^data:image\/png;base64,/);
	});

	it('keeps the last good ones when a preparation fails, and prepares again at the next run', async () => {
		today = '2027-05-21';
		jest.spyOn(globalThis, 'fetch').mockRejectedValueOnce(new Error('broken'));
		await expect(runJob({...PREPARE, attempts: 1})).rejects.toThrow();
		expect((await answers()).day).toBe('2027-05-20');
		expect(await demoIds()).toEqual([]);

		await runJob(PREPARE);
		const prepared = await answers();
		expect(prepared.day).toBe('2027-05-21');
		await runJob(PREPARE);
		expect(await answers()).toEqual(prepared);
	});

	it('prepares once when two processes start at the same moment', async () => {
		today = '2027-05-22';
		const service = getApp().get(ExampleAnswersService);
		const starts = [service.prepareIfDue(), service.prepareIfDue()];
		await Promise.race(starts);
		expect((await answers()).day).toBe('2027-05-21');
		await Promise.all(starts);
		expect((await answers()).day).toBe('2027-05-22');
	});

	it('opens to the public site without a login, for reading only and for no other address', async () => {
		const shared = await ask().set('Origin', SITE).expect(200);
		expect(shared.headers['access-control-allow-origin']).toBe(SITE);
		expect(shared.headers['access-control-allow-credentials']).toBeUndefined();
		expect(shared.headers['cache-control']).toBe('public, max-age=300');
		expect(shared.headers['set-cookie']).toBeUndefined();
		await ask().set('If-None-Match', shared.headers.etag).expect(304);

		const other = await request(getApp().getHttpServer()).get('/accounts/me').set('Origin', SITE).expect(401);
		expect(other.headers['access-control-allow-origin']).toBe(webOrigin());
		for (const method of ['post', 'put', 'patch', 'delete'] as const)
			await request(getApp().getHttpServer())[method](PATH).set('Origin', webOrigin()).send({}).expect(404);
	});

	it('has a request limit of its own for each address', async () => {
		await withRequestLimitsE2e(async () => {
			for (let sent = 0; sent < 30; sent++) await ask().expect(200);
			await ask().expect(429);
			await request(getApp().getHttpServer()).get('/health').expect(200);
		});
	});
});
