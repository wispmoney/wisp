import {INestApplication} from '@nestjs/common';
import {getRepositoryToken} from '@nestjs/typeorm';
import type {OperatorSourceCounts, OperatorStats} from '@wisp/contracts';
import {randomUUID} from 'node:crypto';
import {Server} from 'node:net';
import request from 'supertest';
import TestAgent from 'supertest/lib/agent';
import {Repository} from 'typeorm';

import {dateInAppTimeZone} from '@core/time/app-time-zone';
import {Clock} from '@core/time/clock';
import {Account} from '@modules/account/account.entity';
import {BankImport} from '@modules/file-import/bank-import.entity';

import {BankingFixtures} from '../../../scripts/seed-data/banking-fixtures';
import {camt053} from '../../fixtures/statement-file.fixture';
import {enableFileImportE2e, getApp, loginAgent, webOrigin} from '../../setup/e2e.setup';
import {createVerifiedAccount} from '../../utils/auth-utils';
import {MAILPIT_API_URL} from '../../utils/email-utils';
import {authenticatorCode, enableTwoStep} from '../../utils/two-step-utils';

const DAY_MS = 24 * 60 * 60 * 1000;
/** A Monday, 11:00 in Amsterdam: every activation in this spec happens at this instant. */
const ACTIVATION = new Date('2026-03-02T10:00:00.000Z');
const onDay = (day: number) => new Date(ACTIVATION.getTime() + day * DAY_MS);
/** The weeks without a sign-up or an activation, `Mondays` given as `YYYY-MM-DD`. */
const emptyWeeks = (...mondays: string[]) => mondays.map((week) => ({week, signUps: 0, activated: 0}));

enableFileImportE2e();

describe('Operator stats', () => {
	jest.setTimeout(60_000);

	let app: INestApplication;
	let httpServer: Server;
	let accounts: Repository<Account>;
	let imports: Repository<BankImport>;
	let fixtures: BankingFixtures;
	let now: jest.SpyInstance<Date, []>;
	let operator: TestAgent;

	beforeAll(async () => {
		app = getApp();
		httpServer = app.getHttpServer();
		accounts = app.get(getRepositoryToken(Account));
		imports = app.get(getRepositoryToken(BankImport));
		fixtures = new BankingFixtures(app);
		now = jest.spyOn(app.get(Clock), 'now').mockImplementation(() => new Date());
		operator = await signedInOperator();
	});

	afterEach(() => {
		now.mockImplementation(() => new Date());
	});

	afterAll(() => {
		now.mockRestore();
	});

	async function signedInOperator(): Promise<TestAgent> {
		const {id, credentials, agent} = await createVerifiedAccount(httpServer, MAILPIT_API_URL);
		await accounts.update({id}, {isOperator: true, notCounted: true});
		const {secret} = await enableTwoStep(agent, credentials.password);
		const signedIn = request.agent(httpServer).set('Origin', webOrigin());
		await signedIn
			.post('/auth/login')
			.send({...credentials, twoStepCode: authenticatorCode(secret, 1)})
			.expect(200);
		return signedIn;
	}

	/** A verified account tagged `ref`, signed up the week before `ACTIVATION`. */
	async function signUp(ref: string) {
		const created = await createVerifiedAccount(httpServer, MAILPIT_API_URL, {ref});
		await accounts.update({id: created.id}, {createdAt: onDay(-3)});
		return created;
	}

	/** What a first completed import stores on the account, for accounts whose imports this spec records directly. */
	async function activate(accountId: string, day: number) {
		await recordImport(accountId, day);
		await accounts.update({id: accountId}, {firstImportOn: dateInAppTimeZone(onDay(day))});
	}

	async function recordImport(accountId: string, day: number, values: Partial<BankImport> = {}) {
		const connection =
			(await fixtures.connections.findOneBy({accountId, provider: 'file'})) ??
			(await fixtures.createConnection({id: accountId}, {provider: 'file', aspspName: 'Imported files'}));
		await imports.save({
			accountId,
			bankConnectionId: connection.id,
			fileHash: randomUUID().replaceAll('-', '').padEnd(64, '0'),
			format: 'camt053',
			filesCount: 1,
			rowsParsed: 2,
			rowsAdded: 2,
			rowsAlreadyPresent: 0,
			bankAccountIds: [],
			createdBankAccountIds: [],
			createdAt: onDay(day),
			...values,
		});
	}

	async function visit(agent: TestAgent, day: number) {
		now.mockReturnValue(onDay(day));
		await agent.get('/accounts/me').expect(200);
	}

	async function countsFor(ref: string, day: number): Promise<OperatorSourceCounts | undefined> {
		now.mockReturnValue(onDay(day));
		const {body} = await operator.get('/operator/stats').expect(200);
		return (body as OperatorStats).sources.find(({source}) => source === ref);
	}

	it('gives the stats only to an operator whose session passed two-factor authentication', async () => {
		const {id, credentials, agent} = await createVerifiedAccount(httpServer, MAILPIT_API_URL);
		const notOperator = await agent.get('/operator/stats').expect(403);
		expect(notOperator.body.code).toBe('not_operator');
		expect((await agent.get('/accounts/me').expect(200)).body.isOperator).toBe(false);

		await accounts.update({id}, {isOperator: true});
		expect((await agent.get('/accounts/me').expect(200)).body.isOperator).toBe(true);
		const twoStepOff = await agent.get('/operator/stats').expect(403);
		expect(twoStepOff.body.code).toBe('operator_two_step_off');

		const earlierSession = await loginAgent(httpServer, credentials.email, credentials.password);
		const {secret} = await enableTwoStep(agent, credentials.password);
		const {body: stats} = await agent.get('/operator/stats').expect(200);
		expect(stats.bars).toEqual({activated: 50, returning: 10});

		const notPassed = await earlierSession.get('/operator/stats').expect(403);
		expect(notPassed.body.code).toBe('operator_two_step_session');

		const withCode = request.agent(httpServer).set('Origin', webOrigin());
		await withCode
			.post('/auth/login')
			.send({...credentials, twoStepCode: authenticatorCode(secret, 1)})
			.expect(200);
		await withCode.get('/operator/stats').expect(200);
	});

	it('activates an account on its first completed import and keeps that day after the import is undone and its account removed', async () => {
		const ref = `activation-${randomUUID().slice(0, 8)}`;
		const {id, agent} = await signUp(ref);
		const drop = (day: number, amount: string) => {
			now.mockReturnValue(onDay(day));
			const file = camt053([{entries: [{amount, indicator: 'DBIT', bookingDate: '2026-02-20'}]}]);
			return agent.post('/bank-imports').attach('files', Buffer.from(file), 'statement.xml').expect(201);
		};
		const first = await drop(0, '5.00');
		const second = await drop(3, '6.00');
		await agent.delete(`/bank-imports/${second.body.id}`).expect(204);
		await agent.delete(`/bank-imports/${first.body.id}`).expect(204);
		const files = await fixtures.connections.findOneByOrFail({accountId: id, provider: 'file'});
		await agent.delete(`/bank-connections/${files.id}`).send({confirmation: 'DELETE'}).expect(204);
		expect(await imports.countBy({accountId: id})).toBe(0);
		await visit(agent, 21);

		expect(await countsFor(ref, 25)).toMatchObject({
			signUps: 1,
			activated: 1,
			returning: 1,
			weeks: [
				{week: '2026-02-23', signUps: 1, activated: 0},
				{week: '2026-03-02', signUps: 0, activated: 1},
				...emptyWeeks('2026-03-09', '2026-03-16', '2026-03-23'),
			],
		});
	});

	it('counts returning accounts by a later kept import or a recent visit, each at least 21 days after activation', async () => {
		const ref = `returning-${randomUUID().slice(0, 8)}`;
		const keptImportDay21 = await signUp(ref);
		await activate(keptImportDay21.id, 0);
		await recordImport(keptImportDay21.id, 21);
		const keptImportDay20 = await signUp(ref);
		await activate(keptImportDay20.id, 0);
		await recordImport(keptImportDay20.id, 20);
		const undoneImport = await signUp(ref);
		await activate(undoneImport.id, 0);
		await recordImport(undoneImport.id, 25, {undoneAt: onDay(26)});
		const nothingAdded = await signUp(ref);
		await activate(nothingAdded.id, 0);
		await recordImport(nothingAdded.id, 25, {rowsAdded: 0, rowsAlreadyPresent: 2});
		const visitDay21 = await signUp(ref);
		await activate(visitDay21.id, 0);
		await visit(visitDay21.agent, 21);
		const visitDay20 = await signUp(ref);
		await activate(visitDay20.id, 0);
		await visit(visitDay20.agent, 20);

		expect(await countsFor(ref, 45)).toMatchObject({activated: 6, returning: 2});
		expect(await countsFor(ref, 52)).toMatchObject({activated: 6, returning: 1});
	});

	it('leaves not-counted accounts out and keeps deleted accounts through the anonymous tally', async () => {
		const ref = `tally-${randomUUID().slice(0, 8)}`;
		const notCounted = await signUp(ref);
		await activate(notCounted.id, 0);
		await visit(notCounted.agent, 25);
		await accounts.update({id: notCounted.id}, {notCounted: true});

		const deleted = await signUp(ref);
		await activate(deleted.id, 0);
		await visit(deleted.agent, 25);
		now.mockReturnValue(onDay(30));
		await deleted.agent.delete('/accounts/me').send({password: deleted.credentials.password}).expect(200);
		expect(await accounts.existsBy({id: deleted.id})).toBe(false);

		const neverActivated = await signUp(ref);
		now.mockReturnValue(onDay(1));
		await neverActivated.agent
			.delete('/accounts/me')
			.send({password: neverActivated.credentials.password})
			.expect(200);

		expect(await countsFor(ref, 45)).toMatchObject({
			signUps: 2,
			activated: 1,
			returning: 1,
			weeks: [
				{week: '2026-02-23', signUps: 2, activated: 0},
				{week: '2026-03-02', signUps: 0, activated: 1},
				...emptyWeeks('2026-03-09', '2026-03-16', '2026-03-23', '2026-03-30', '2026-04-06', '2026-04-13'),
			],
		});
	});

	it('splits every count by the sign-up source, with untagged accounts as direct', async () => {
		const referred = `site-${randomUUID().slice(0, 8)}.example`;
		const viaSite = await createVerifiedAccount(httpServer, MAILPIT_API_URL, {
			referrer: `https://${referred}/a-post`,
		});
		await activate(viaSite.id, 0);
		const direct = await createVerifiedAccount(httpServer, MAILPIT_API_URL);

		now.mockReturnValue(new Date());
		const {body} = await operator.get('/operator/stats').expect(200);
		const stats = body as OperatorStats;
		expect(stats.sources.find(({source}) => source === referred)).toMatchObject({signUps: 1, activated: 1});
		const directCounts = stats.sources.find(({source}) => source === 'direct');
		expect(directCounts?.signUps).toBeGreaterThanOrEqual(1);
		expect(stats.total.signUps).toBe(stats.sources.reduce((sum, {signUps}) => sum + signUps, 0));
		expect(JSON.stringify(stats)).not.toContain(direct.credentials.email);
		expect(JSON.stringify(stats)).not.toContain(viaSite.id);
	});
});
