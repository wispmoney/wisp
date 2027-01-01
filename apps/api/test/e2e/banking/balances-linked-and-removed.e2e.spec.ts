import type {ScopedBankBalanceTrend} from '@wisp/contracts';
import type TestAgent from 'supertest/lib/agent';

import {EXAMPLE_IBAN, type Stated, camt053, statementOf} from '../../fixtures/statement-file.fixture';
import {enableFileImportE2e} from '../../setup/e2e.setup';
import {storedBankAccount} from '../../utils/account-history';
import {balancesOn} from '../../utils/balance-orders';
import {type Sync, connectedBank} from '../../utils/bank-syncs';
import {importFile} from '../../utils/import-utils';
import {BALANCE_TREND} from '../../utils/report-utils';

enableFileImportE2e();

const fileOf = (stated: Stated) => Buffer.from(camt053([statementOf(stated, {iban: EXAMPLE_IBAN})]));

async function accountsPageBalancesOn(agent: TestAgent, days: string[], asOf: string) {
	const found: Record<string, string | null> = {};
	for (const day of days) {
		const query = {interval: 'day', from: day, to: day, asOf, afterCoveredDays: 'carryOn'};
		const {body} = await agent.get(BALANCE_TREND).query(query).expect(200);
		found[day] = (body as ScopedBankBalanceTrend).periods.at(-1)?.total ?? null;
	}
	return found;
}

describe('Balances of earlier days while a bank is linked and once it is removed', () => {
	jest.setTimeout(120_000);

	const AUGUST: Stated = {
		opens: ['2020-08-01', '900.00'],
		closes: ['2020-08-31', '910.00'],
		rows: [['2020-08-10', '10.00']],
	};
	const SEPTEMBER: Stated = {
		opens: ['2020-09-05', '910.00'],
		closes: ['2020-09-30', '905.00'],
		rows: [
			['2020-09-10', '-10.00'],
			['2020-09-20', '5.00'],
		],
	};

	it.each([
		['an overdraft in the available balance', '1905.00'],
		['a payment the bank never sent', '925.00'],
	])('follow each statement before the days of a bank with %s', async (_name, available) => {
		const {agent, sync, remove} = await connectedBank({iban: EXAMPLE_IBAN});
		await sync({on: '2020-10-20', payments: [['2020-09-20', '5.00']], available});
		await importFile(agent, fileOf(AUGUST));
		await importFile(agent, fileOf(SEPTEMBER));
		const expected = {
			'2020-08-31': '910.00',
			'2020-09-10': '900.00',
			'2020-09-20': '905.00',
			'2020-09-21': available,
		};

		const linked = await balancesOn(agent, Object.keys(expected));
		await remove().expect(204);
		const removed = await balancesOn(agent, Object.keys(expected));

		expect({linked, removed}).toEqual({linked: expected, removed: expected});
	});

	it('stay as the last full sync left them when a sync brings only a balance, until the payments arrive', async () => {
		const {agent, bankAccountId, sync, remove} = await connectedBank({iban: EXAMPLE_IBAN});
		const full = {
			on: '2020-09-30',
			payments: [
				['2020-05-20', '5.00'],
				['2020-06-20', '50.00'],
				['2020-09-20', '-10.00'],
			],
			booked: '900.00',
		} satisfies Sync;
		const withoutPayments = {
			'2020-06-15': '860.00',
			'2020-09-30': '900.00',
			'2020-10-01': '900.00',
			'2020-10-02': '900.00',
			'2020-10-03': '900.00',
		};
		const shown = (asOf: string) => accountsPageBalancesOn(agent, Object.keys(withoutPayments), asOf);

		await sync(full);
		const afterFull = await shown('2020-10-03');
		await sync({on: '2020-10-03', brings: 'only balances', booked: '880.00'});
		const afterBalance = await shown('2020-10-03');
		const {currentBalanceAmount: today} = await storedBankAccount(bankAccountId);
		await sync({on: '2020-10-04', payments: [['2020-10-02', '-20.00']], booked: '880.00'});
		const afterPayments = await shown('2020-10-04');
		await remove().expect(204);

		expect({afterFull, afterBalance, today: Number(today), afterPayments}).toEqual({
			afterFull: withoutPayments,
			afterBalance: withoutPayments,
			today: 880,
			afterPayments: {...withoutPayments, '2020-10-02': '880.00', '2020-10-03': '880.00'},
		});
		expect(await shown('2020-10-04')).toEqual(afterPayments);
	});

	it.each([
		['a later day', '2020-10-03', '2020-10-03T12:00:00Z', {'2020-09-30': '900.00'}],
		['the last covered day', '2020-09-30', '2020-09-30T18:00:00Z', {'2020-09-30': '830.00'}],
	])(
		'are the same once a bank is removed whose last sync brought only a balance, of %s',
		async (_name, on, at, lastDay) => {
			const {agent, sync, remove} = await connectedBank({iban: EXAMPLE_IBAN});
			await sync({on: '2020-09-30', payments: [['2020-06-20', '50.00']], booked: '900.00', available: '880.00'});
			await sync({on, at, brings: 'only balances', booked: '850.00', available: '830.00'});
			const expected = {'2020-06-25': '900.00', '2020-09-29': '900.00', ...lastDay};

			const linked = await balancesOn(agent, Object.keys(expected));
			await remove().expect(204);

			expect({linked, removed: await balancesOn(agent, Object.keys(expected))}).toEqual({
				linked: expected,
				removed: expected,
			});
		},
	);

	describe('beside a bank that sends only a booked balance', () => {
		const PENDING = {
			on: '2020-09-30',
			payments: [
				['2020-09-10', '10.00'],
				['2020-09-20', '50.00'],
			],
			pending: [['2020-09-30', '-20.00']],
			booked: '900.00',
		} satisfies Sync;
		const expected = {'2020-09-15': '850.00', '2020-09-29': '900.00', '2020-09-30': '900.00'};

		it('leave a pending payment out until a file books it after the removal, today’s balance too', async () => {
			const {agent, bankAccountId, sync, remove} = await connectedBank({iban: EXAMPLE_IBAN});
			await sync(PENDING);
			const linked = await balancesOn(agent, Object.keys(expected));
			await remove().expect(204);
			const removed = await balancesOn(agent, Object.keys(expected));
			expect({linked, removed}).toEqual({linked: expected, removed: expected});

			const entries = [{amount: '20.00', bookingDate: '2020-10-02', info: 'Example Shop'}];
			await importFile(agent, Buffer.from(camt053([{iban: EXAMPLE_IBAN, entries}])));

			expect(Number((await storedBankAccount(bankAccountId)).currentBalanceAmount)).toBe(880);
			const booked = {...expected, '2020-10-01': '900.00', '2020-10-02': '880.00'};
			expect(await balancesOn(agent, Object.keys(booked))).toEqual(booked);
		});

		it('count the payment from the day the next sync books it', async () => {
			const {agent, sync} = await connectedBank({iban: EXAMPLE_IBAN});
			await sync(PENDING);
			await sync({on: '2020-10-04', payments: [['2020-10-02', '-20.00', '2020-09-30']], booked: '880.00'});

			const booked = {...expected, '2020-10-01': '900.00', '2020-10-02': '880.00'};
			expect(await balancesOn(agent, Object.keys(booked))).toEqual(booked);
		});
	});
});
