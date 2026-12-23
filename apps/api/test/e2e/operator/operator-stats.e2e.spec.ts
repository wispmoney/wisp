import {INestApplication} from '@nestjs/common';
import {getRepositoryToken} from '@nestjs/typeorm';
import type {OperatorSourceCounts, OperatorStats} from '@wisp/contracts';
import {randomUUID} from 'node:crypto';
import {Server} from 'node:net';
import request from 'supertest';
import TestAgent from 'supertest/lib/agent';
import {Repository} from 'typeorm';

import {Clock} from '@core/time/clock';
import {Account} from '@modules/account/account.entity';
import {BankImport} from '@modules/file-import/importing/bank-import.entity';

import {camt053} from '../../fixtures/statement-file.fixture';
import {enableFileImportE2e, getApp, loginAgent, webOrigin} from '../../setup/e2e.setup';
import {importFile} from '../../utils/import-utils';
import {signedInOperator} from '../../utils/operator-utils';
import {createOwner} from '../../utils/owner';
import {authenticatorCode, enableTwoFactor} from '../../utils/two-factor-utils';

const DAY_MS = 24 * 60 * 60 * 1000;
const ACTIVATION = new Date('2026-03-02T10:00:00.000Z');
const onDay = (day: number) => new Date(ACTIVATION.getTime() + day * DAY_MS);
const emptyWeeks = (...mondays: string[]) => mondays.map((week) => ({week, signUps: 0, activated: 0}));

enableFileImportE2e();

describe('Operator stats', () => {
	jest.setTimeout(60_000);

	let app: INestApplication;
	let httpServer: Server;
	let accounts: Repository<Account>;
	let imports: Repository<BankImport>;
	let now: jest.SpyInstance<Date, []>;
	let operator: TestAgent;

	beforeAll(() => {
		app = getApp();
		httpServer = app.getHttpServer();
		accounts = app.get(getRepositoryToken(Account));
		imports = app.get(getRepositoryToken(BankImport));
		now = jest.spyOn(app.get(Clock), 'now').mockImplementation(() => new Date());
	});

	beforeEach(async () => {
		operator = (await signedInOperator(app)).agent;
	});

	afterEach(() => {
		now.mockImplementation(() => new Date());
	});

	afterAll(() => {
		now.mockRestore();
	});

	async function signUp(ref: string) {
		const created = await createOwner({signup: {ref}});
		await accounts.update({id: created.id}, {createdAt: onDay(-3)});
		return created;
	}

	async function importRow(
		agent: TestAgent,
		day: number,
		amount: string,
		{file = camt053, visitDay = day}: {file?: typeof camt053; visitDay?: number} = {},
	) {
		now.mockReturnValue(onDay(visitDay));
		const {body} = await importFile(
			agent,
			Buffer.from(file([{entries: [{amount, indicator: 'DBIT', bookingDate: '2026-02-20'}]}])),
		);
		await imports.update({id: body.id}, {createdAt: onDay(day)});
		return body as {id: string; rowsAdded: number};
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
		const {id, credentials, agent} = await createOwner();
		const notOperator = await agent.get('/operator/stats').expect(403);
		expect(notOperator.body.code).toBe('not_operator');
		expect((await agent.get('/accounts/me').expect(200)).body.isOperator).toBe(false);

		await accounts.update({id}, {isOperator: true});
		expect((await agent.get('/accounts/me').expect(200)).body.isOperator).toBe(true);
		const twoFactorOff = await agent.get('/operator/stats').expect(403);
		expect(twoFactorOff.body.code).toBe('operator_two_factor_off');

		const earlierSession = await loginAgent(httpServer, credentials.email, credentials.password);
		const {secret} = await enableTwoFactor(agent, credentials.password);
		await agent.get('/operator/stats').expect(200);

		const notPassed = await earlierSession.get('/operator/stats').expect(403);
		expect(notPassed.body.code).toBe('operator_two_factor_session');

		const withCode = request.agent(httpServer).set('Origin', webOrigin());
		await withCode
			.post('/auth/login')
			.send({...credentials, twoFactorCode: authenticatorCode(secret, 1)})
			.expect(200);
		await withCode.get('/operator/stats').expect(200);
	});

	it('activates an account on its first completed import and keeps that day after the import and its account are removed', async () => {
		const ref = `activation-${randomUUID().slice(0, 8)}`;
		const {id, agent} = await signUp(ref);
		const first = await importRow(agent, 0, '5.00');
		const second = await importRow(agent, 3, '6.00');
		await agent.delete(`/bank-imports/${second.id}`).expect(204);
		await agent.delete(`/bank-imports/${first.id}`).expect(204);
		const {body: connections} = await agent.get('/bank-connections').expect(200);
		expect(connections).toHaveLength(1);
		await agent.delete(`/bank-connections/${connections[0].id}`).send({confirmation: 'DELETE'}).expect(204);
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
		await importRow(keptImportDay21.agent, 0, '5.00');
		await importRow(keptImportDay21.agent, 21, '6.00', {visitDay: 0});
		const keptImportDay20 = await signUp(ref);
		await importRow(keptImportDay20.agent, 0, '5.00');
		await importRow(keptImportDay20.agent, 20, '6.00', {visitDay: 0});
		const nothingAdded = await signUp(ref);
		await importRow(nothingAdded.agent, 0, '5.00');
		const repeated = await importRow(nothingAdded.agent, 25, '5.00', {
			file: (statements) => `${camt053(statements)}\n`,
			visitDay: 0,
		});
		expect(repeated.rowsAdded).toBe(0);
		const visitDay21 = await signUp(ref);
		await importRow(visitDay21.agent, 0, '5.00');
		await visit(visitDay21.agent, 21);
		const visitDay20 = await signUp(ref);
		await importRow(visitDay20.agent, 0, '5.00');
		await visit(visitDay20.agent, 20);

		expect(await countsFor(ref, 45)).toMatchObject({activated: 5, returning: 2});
		expect(await countsFor(ref, 52)).toMatchObject({activated: 5, returning: 1});
	});

	it('leaves not-counted accounts out and keeps deleted accounts through the anonymous tally', async () => {
		const ref = `tally-${randomUUID().slice(0, 8)}`;
		const notCounted = await signUp(ref);
		await importRow(notCounted.agent, 0, '5.00');
		await visit(notCounted.agent, 25);
		await accounts.update({id: notCounted.id}, {notCounted: true});

		const deleted = await signUp(ref);
		await importRow(deleted.agent, 0, '5.00');
		await visit(deleted.agent, 25);
		now.mockReturnValue(onDay(30));
		await deleted.agent.delete('/accounts/me').send({password: deleted.credentials.password}).expect(204);
		expect(await accounts.existsBy({id: deleted.id})).toBe(false);

		const neverActivated = await signUp(ref);
		now.mockReturnValue(onDay(1));
		await neverActivated.agent
			.delete('/accounts/me')
			.send({password: neverActivated.credentials.password})
			.expect(204);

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
		const viaSite = await createOwner({signup: {referrer: `https://${referred}/a-post`}});
		await importRow(viaSite.agent, 0, '5.00');
		const direct = await createOwner();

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
