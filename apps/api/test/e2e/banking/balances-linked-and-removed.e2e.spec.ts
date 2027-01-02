import type {ScopedBankBalanceTrend} from '@wisp/contracts';
import type TestAgent from 'supertest/lib/agent';

import {EXAMPLE_IBAN, type Stated, camt053, statementOf} from '../../fixtures/statement-file.fixture';
import {enableFileImportE2e} from '../../setup/e2e.setup';
import {storedBankAccount} from '../../utils/account-history';
import {type Expected, balancesOn, expectSameOnceRemoved} from '../../utils/balance-orders';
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
		const bank = await connectedBank({iban: EXAMPLE_IBAN});
		await bank.sync({on: '2020-10-20', payments: [['2020-09-20', '5.00']], available});
		await importFile(bank.agent, fileOf(AUGUST));
		await importFile(bank.agent, fileOf(SEPTEMBER));
		const expected = {
			'2020-08-31': '910.00',
			'2020-09-10': '900.00',
			'2020-09-20': '905.00',
			'2020-09-21': available,
		};

		await expectSameOnceRemoved(bank, expected);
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
		['a later day', '2020-10-03', '2020-10-03T12:00:00Z', '880.00'],
		['the last covered day', '2020-09-30', '2020-09-30T18:00:00Z', '830.00'],
	])(
		'keep the available balance of the last full sync when the next brings only balances, of %s',
		async (_name, on, at, lastDay) => {
			const bank = await connectedBank({iban: EXAMPLE_IBAN});
			const payments: Sync['payments'] = [['2020-06-20', '50.00']];
			const expected = {'2020-06-15': '830.00', '2020-06-25': '880.00', '2020-09-29': '880.00'};
			await bank.sync({on: '2020-09-30', payments, booked: '900.00', available: '880.00'});
			expect(await balancesOn(bank.agent, Object.keys(expected))).toEqual(expected);

			await bank.sync({on, at, brings: 'only balances', booked: '850.00', available: '830.00'});

			await expectSameOnceRemoved(bank, {...expected, '2020-09-30': lastDay});
		},
	);

	it('keep a balance that changed last before a payment of the last day when the next sync brings only a balance', async () => {
		const bank = await connectedBank({iban: EXAMPLE_IBAN});
		const payments: Sync['payments'] = [
			['2020-09-10', '10.00'],
			['2020-09-30', '-20.00'],
		];
		const expected = {'2020-09-15': '900.00', '2020-09-29': '900.00', '2020-09-30': '900.00'};
		await bank.sync({on: '2020-09-30', payments, booked: {amount: '900.00', from: '2020-09-29'}});
		expect(await balancesOn(bank.agent, Object.keys(expected))).toEqual(expected);

		await bank.sync({on: '2020-10-03', brings: 'only balances', booked: '880.00'});

		await expectSameOnceRemoved(bank, expected);
	});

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

		const FROM_PENDING = {on: '2020-09-30', pending: [['2020-09-29', '-20.00']], booked: '900.00'} satisfies Sync;

		it.each<[name: string, full: Sync, bookingDate: string, before: Expected, sinceThen: Expected]>([
			['a later day', PENDING, '2020-10-02', expected, {'2020-10-01': '900.00', '2020-10-02': '880.00'}],
			['the first covered day', FROM_PENDING, '2020-09-30', {'2020-09-30': '900.00'}, {'2020-09-30': '880.00'}],
			['the day of the balance', PENDING, '2020-09-30', expected, {'2020-09-30': '880.00'}],
		])(
			'leave a pending payment out until a file books it after the removal, on %s, today’s balance too',
			async (_name, full, bookingDate, before, sinceThen) => {
				const bank = await connectedBank({iban: EXAMPLE_IBAN});
				await bank.sync(full);
				await expectSameOnceRemoved(bank, before);

				const entries = [{amount: '20.00', bookingDate, info: 'Example Shop'}];
				await importFile(bank.agent, Buffer.from(camt053([{iban: EXAMPLE_IBAN, entries}])));

				expect(Number((await storedBankAccount(bank.bankAccountId)).currentBalanceAmount)).toBe(880);
				const booked = {...before, ...sinceThen};
				expect(await balancesOn(bank.agent, Object.keys(booked))).toEqual(booked);
			},
		);

		it('count the payment from the day the next sync books it', async () => {
			const {agent, sync} = await connectedBank({iban: EXAMPLE_IBAN});
			await sync(PENDING);
			await sync({on: '2020-10-04', payments: [['2020-10-02', '-20.00', '2020-09-30']], booked: '880.00'});

			const booked = {...expected, '2020-10-01': '900.00', '2020-10-02': '880.00'};
			expect(await balancesOn(agent, Object.keys(booked))).toEqual(booked);
		});
	});
});
