import {getQueueToken} from '@nestjs/bullmq';
import {Queue} from 'bullmq';
import {DataSource} from 'typeorm';

import {OperatorSettings} from '@core/operator-settings/operator-settings.entity';
import {EMAIL_QUEUE} from '@core/queue/queue.constants';
import {DEFAULT_WINDOW} from '@core/rate-limit/rate-limit.module';
import {DEMOS_FULL_ALERT_SUBJECT} from '@modules/demo/demo.service';

import {
	OPERATOR_ALERT_E2E_EMAIL,
	enableOperatorAlertsE2e,
	endRequestWindowsE2e,
	getApp,
	withRequestLimitsE2e,
} from '../../setup/e2e.setup';
import {
	DELETE_UNUSED_DEMOS,
	closeDemo,
	demoIds,
	openDemo,
	removeDemos,
	startDemo,
	visitor,
} from '../../utils/demo-utils';
import {EmailUtils, MAILPIT_API_URL} from '../../utils/email-utils';
import {listenOnLoopback} from '../../utils/http-server';
import {runJob} from '../../utils/job-utils';
import {signedInOperator} from '../../utils/operator-utils';
import {createOwner} from '../../utils/owner';
import {type TestClock, stopClockAt} from '../../utils/test-clock';
import {waitFor, waitForLocks} from '../../utils/wait-utils';

enableOperatorAlertsE2e();

const HOUR_MS = 60 * 60 * 1000;
const HOURLY = ['started', 'started', 'started', 'started', 'started', 'busy'];

describe('Limits of the demo', () => {
	jest.setTimeout(120_000);

	let clock: TestClock;

	beforeAll(listenOnLoopback);

	beforeEach(async () => {
		clock = stopClockAt('2027-05-19T12:00:00.000Z');
		await emailQueue().clean(0, 0, 'completed');
		await EmailUtils.clearEmails(MAILPIT_API_URL);
	});

	afterEach(async () => {
		jest.restoreAllMocks();
		await removeDemos();
		await closeDemo();
	});

	const emailQueue = () => getApp().get<Queue>(getQueueToken(EMAIL_QUEUE));
	const start = async () => (await visitor().post('/demo').send({}).expect(200)).body.outcome as string;
	const outcomes = async (times: number, send = start) => {
		await endRequestWindowsE2e(DEFAULT_WINDOW);
		const answered: string[] = [];
		while (answered.length < times) answered.push(await send());
		return answered;
	};
	const alerts = async (count: number) =>
		waitFor(
			() => EmailUtils.findEmailsByRecipient(OPERATOR_ALERT_E2E_EMAIL, MAILPIT_API_URL),
			(emails) => emails.length >= count,
		);

	it('refuses every start on a new installation, and again once the operator closes the demo', async () => {
		const settings = getApp().get(DataSource).getRepository(OperatorSettings);
		await settings.delete({id: 1});
		await settings.insert({id: 1});
		expect(await start()).toBe('closed');

		const operator = (await signedInOperator(getApp())).agent;
		await operator.patch('/operator/settings').send({demoOpen: true}).expect(200);
		expect(await start()).toBe('started');
		await operator.patch('/operator/settings').send({demoOpen: false}).expect(200);
		expect(await start()).toBe('closed');
		expect(await demoIds()).toHaveLength(1);
	});

	it('refuses a start that was sent before the operator closed the demo and reaches its place after', async () => {
		await openDemo();
		const dataSource = getApp().get(DataSource);
		const closing = dataSource.createQueryRunner();
		await closing.startTransaction();
		try {
			await closing.manager.update(OperatorSettings, {id: 1}, {demoOpen: false});
			const outcome = start();
			await waitForLocks(dataSource, 1);
			await closing.commitTransaction();
			expect(await outcome).toBe('closed');
		} finally {
			await closing.release();
		}
		expect(await demoIds()).toEqual([]);
	});

	it('answers busy to the sixth demo from one address in an hour and to the twenty-first in a day', async () => {
		await openDemo();
		let hours = 0;
		const realNow = Date.now.bind(Date);
		jest.spyOn(Date, 'now').mockImplementation(() => realNow() + hours * HOUR_MS);
		await withRequestLimitsE2e(async () => {
			for (; hours < 3; hours++) expect(await outcomes(6)).toEqual(HOURLY);
			expect(await outcomes(5)).toEqual(HOURLY.slice(0, 5));
			hours++;
			expect(await outcomes(1)).toEqual(['busy']);
			expect(await demoIds()).toHaveLength(20);

			hours = 25;
			expect(await outcomes(1)).toEqual(['started']);
		});
	});

	it('counts only starts that made a demo towards the limit of an address', async () => {
		const owner = await createOwner();
		await withRequestLimitsE2e(async () => {
			expect(await outcomes(6)).toEqual(Array(6).fill('closed'));
			await openDemo();
			const fromAccount = async () =>
				(await owner.agent.post('/demo').send({}).expect(200)).body.outcome as string;
			expect(await outcomes(6, fromAccount)).toEqual(Array(6).fill('logged_in'));
			await openDemo(0);
			expect(await outcomes(6)).toEqual(Array(6).fill('busy'));
			await openDemo();
			failNextLoad();
			await visitor().post('/demo').send({}).expect(500);

			expect(await outcomes(6)).toEqual(HOURLY);
		});
	});

	it('answers busy to any request past ten a minute', async () => {
		await withRequestLimitsE2e(async () => {
			expect(await outcomes(11)).toEqual([...Array(10).fill('closed'), 'busy']);
		});
	});

	it('answers busy at the limit with one alert until a place frees or the limit is set, and one more at the next refusal', async () => {
		await openDemo(1);
		const {agent} = await startDemo();
		const {agent: operator} = await signedInOperator(getApp());
		const demosAlive = async () => (await operator.get('/operator/settings').expect(200)).body.demosAlive;
		await EmailUtils.clearEmails(MAILPIT_API_URL);

		expect(await Promise.all([start(), start(), start()])).toEqual(['busy', 'busy', 'busy']);
		for (let refused = 0; refused < 2; refused++) {
			clock.pass(90);
			expect(await start()).toBe('busy');
		}
		expect((await alerts(1)).map(({Subject}) => Subject)).toEqual([DEMOS_FULL_ALERT_SUBJECT]);

		await agent.delete('/accounts/me').send({}).expect(204);
		clock.pass(1);
		expect(await outcomes(3)).toEqual(['started', 'busy', 'busy']);
		expect(await alerts(2)).toHaveLength(2);

		await operator.patch('/operator/settings').send({demoLimit: 2}).expect(200);
		clock.pass(1);
		expect(await outcomes(3)).toEqual(['started', 'busy', 'busy']);
		expect(await alerts(3)).toHaveLength(3);

		await operator.patch('/operator/settings').send({demoLimit: 3}).expect(200);
		await operator.patch('/operator/settings').send({demoLimit: 2}).expect(200);
		clock.pass(1);
		expect(await outcomes(2)).toEqual(['busy', 'busy']);
		expect(await alerts(4)).toHaveLength(4);

		clock.pass(62);
		expect(await demosAlive()).toBe(2);
		await runJob(DELETE_UNUSED_DEMOS);
		expect(await demosAlive()).toBe(0);
		expect((await Promise.all([start(), start(), start()])).sort()).toEqual(['busy', 'started', 'started']);
		expect(await alerts(5)).toHaveLength(5);
	});

	it('sends the alert at the next refusal when it could not be queued before', async () => {
		await openDemo(0);
		jest.spyOn(emailQueue(), 'add').mockRejectedValueOnce(new Error('Synthetic Redis failure'));
		expect(await start()).toBe('busy');
		expect(await alerts(0)).toEqual([]);
		clock.pass(5);
		expect(await outcomes(2)).toEqual(['busy', 'busy']);
		expect(await alerts(1)).toHaveLength(1);
	});

	it('gives the place back when the data cannot be loaded', async () => {
		await openDemo(1);
		failNextLoad();
		const agent = visitor();
		await agent.post('/demo').send({}).expect(500);
		await agent.get('/accounts/me').expect(401);
		expect(await demoIds()).toEqual([]);
		expect(await start()).toBe('started');
	});
});

function failNextLoad(): void {
	const dataSource = getApp().get(DataSource);
	const takesPlace = dataSource.transaction.bind(dataSource);
	jest.spyOn(dataSource, 'transaction')
		.mockImplementationOnce(takesPlace as DataSource['transaction'])
		.mockRejectedValueOnce(new Error('Synthetic failure'));
}
