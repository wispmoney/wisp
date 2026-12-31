import {DataSource} from 'typeorm';

import {OperatorSettings} from '@core/operator-settings/operator-settings.entity';
import {DEFAULT_WINDOW, SIGN_UP_DAY_WINDOW, SIGN_UP_HOUR_WINDOW} from '@core/rate-limit/rate-limit.module';
import {Clock} from '@core/time/clock';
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
import {runJob} from '../../utils/job-utils';
import {signedInOperator} from '../../utils/operator-utils';
import {waitFor} from '../../utils/wait-utils';

enableOperatorAlertsE2e();

const MINUTE_MS = 60_000;

describe('Limits of the demo', () => {
	jest.setTimeout(120_000);

	let now: Date;

	beforeEach(async () => {
		now = new Date('2027-05-19T12:00:00.000Z');
		jest.spyOn(getApp().get(Clock), 'now').mockImplementation(() => now);
		await EmailUtils.clearEmails(MAILPIT_API_URL);
	});

	afterEach(async () => {
		jest.restoreAllMocks();
		await removeDemos();
		await closeDemo();
	});

	const pass = (minutes: number) => (now = new Date(now.getTime() + minutes * MINUTE_MS));
	const start = async () => (await visitor().post('/demo').send({}).expect(200)).body.outcome as string;
	const startTimes = async (times: number) => {
		const outcomes: string[] = [];
		while (outcomes.length < times) outcomes.push(await start());
		return outcomes;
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

	it('answers busy to the sixth start from one address in an hour and to the twenty-first in a day', async () => {
		await openDemo();
		await withRequestLimitsE2e(async () => {
			const hourly = ['started', 'started', 'started', 'started', 'started', 'busy'];
			for (let hour = 0; hour < 3; hour++) {
				await endRequestWindowsE2e(DEFAULT_WINDOW, SIGN_UP_HOUR_WINDOW);
				expect(await startTimes(6)).toEqual(hourly);
			}
			await endRequestWindowsE2e(DEFAULT_WINDOW, SIGN_UP_HOUR_WINDOW);
			expect(await startTimes(5)).toEqual(hourly.slice(0, 5));
			await endRequestWindowsE2e(DEFAULT_WINDOW, SIGN_UP_HOUR_WINDOW);
			expect(await start()).toBe('busy');
			expect(await demoIds()).toHaveLength(20);

			await endRequestWindowsE2e(DEFAULT_WINDOW, SIGN_UP_HOUR_WINDOW, SIGN_UP_DAY_WINDOW);
			expect(await start()).toBe('started');
		});
	});

	it('answers busy at the limit with one alert for as long as it stays full, and starts again once it is raised or demos are deleted', async () => {
		await openDemo(1);
		const {agent} = await startDemo();
		const signedIn = await signedInOperator(getApp());
		await EmailUtils.clearEmails(MAILPIT_API_URL);

		expect(await Promise.all([start(), start(), start()])).toEqual(['busy', 'busy', 'busy']);
		pass(50);
		await agent.get('/accounts/me').expect(200);
		expect(await start()).toBe('busy');
		pass(50);
		expect(await start()).toBe('busy');
		expect((await alerts(1)).map(({Subject}) => Subject)).toEqual([DEMOS_FULL_ALERT_SUBJECT]);

		await signedIn.agent.patch('/operator/settings').send({demoLimit: 2}).expect(200);
		expect(await start()).toBe('started');
		expect(await start()).toBe('busy');
		expect(await alerts(2)).toHaveLength(2);

		pass(60);
		expect((await signedIn.agent.get('/operator/settings').expect(200)).body.demosAlive).toBe(2);
		await runJob(DELETE_UNUSED_DEMOS);
		expect((await signedIn.agent.get('/operator/settings').expect(200)).body.demosAlive).toBe(0);
		expect(await Promise.all([start(), start(), start()])).toEqual(
			expect.arrayContaining(['started', 'started', 'busy']),
		);
		expect(await alerts(3)).toHaveLength(3);
	});

	it('gives the place back when the data cannot be loaded', async () => {
		await openDemo(1);
		const dataSource = getApp().get(DataSource);
		const takesPlace = dataSource.transaction.bind(dataSource);
		jest.spyOn(dataSource, 'transaction')
			.mockImplementationOnce(takesPlace as DataSource['transaction'])
			.mockRejectedValueOnce(new Error('Synthetic failure'));
		const agent = visitor();
		await agent.post('/demo').send({}).expect(500);
		await agent.get('/accounts/me').expect(401);
		expect(await demoIds()).toEqual([]);
		expect(await start()).toBe('started');
	});
});
