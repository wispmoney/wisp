import type TestAgent from 'supertest/lib/agent';

import {EXAMPLE_IBAN, type Stated, camt053, statementOf} from '../../fixtures/statement-file.fixture';
import {enableFileImportE2e} from '../../setup/e2e.setup';
import {storedBankAccount} from '../../utils/account-history';
import {daysOf, trendOf} from '../../utils/balance-orders';
import {doubtfulRowsOf, removeImport, resolveRow, setBalance} from '../../utils/bank-import-data';
import {type Sync, connectedBank} from '../../utils/bank-syncs';
import {bankingRepositories} from '../../utils/banking-repositories';
import {importFile} from '../../utils/import-utils';

enableFileImportE2e();

describe('What a removed bank leaves of each kind of balance it sent', () => {
	const SUMMER = {
		on: '2020-09-30',
		payments: [
			['2020-05-20', '-5.00'],
			['2020-06-20', '50.00'],
		],
		booked: '900.00',
	} satisfies Sync;

	async function removedAfter(...syncs: Sync[]) {
		const {agent, bankAccountId, sync, remove} = await connectedBank({iban: EXAMPLE_IBAN});
		for (const each of syncs) await sync(each);
		await remove().expect(204);
		return {agent, bankAccountId};
	}

	async function balancesOn(agent: TestAgent, days: string[]) {
		const found: Record<string, string | null> = {};
		for (const day of days) found[day] = (await trendOf(agent, daysOf(day, day)))[0]?.total ?? null;
		return found;
	}

	async function enterBalance(agent: TestAgent, bankAccountId: string, amount: string, day?: string) {
		const {bankConnection} = await storedBankAccount(bankAccountId);
		await setBalance(agent, bankConnection.id, bankAccountId, amount).expect(200);
		if (day) await bankingRepositories().accountRows.update(bankAccountId, {statedBalanceDate: day});
	}

	const importStatement = (agent: TestAgent, stated: Stated) =>
		importFile(agent, Buffer.from(camt053([statementOf(stated, {iban: EXAMPLE_IBAN})])));

	it('counts back from the booked balance without the payment that was pending', async () => {
		const pending = {...SUMMER, available: '880.00', pending: [['2020-09-30', '-20.00']]} satisfies Sync;
		const {agent, bankAccountId} = await removedAfter(pending);
		const days = ['2020-06-15', '2020-09-29', '2020-09-30'];
		expect(await balancesOn(agent, days)).toEqual({
			'2020-06-15': '850.00',
			'2020-09-29': '900.00',
			'2020-09-30': '880.00',
		});

		await enterBalance(agent, bankAccountId, '700.00');

		expect(await balancesOn(agent, days)).toEqual({
			'2020-06-15': '850.00',
			'2020-09-29': '900.00',
			'2020-09-30': '900.00',
		});
	});

	it('counts back from a later statement that has the payment that was pending and one the bank never sent', async () => {
		const {agent} = await removedAfter({...SUMMER, available: '880.00', pending: [['2020-09-29', '-20.00']]});

		await importStatement(agent, {
			opens: ['2020-09-10', '900.00'],
			closes: ['2020-10-10', '850.00'],
			rows: [
				['2020-09-30', '-20.00'],
				['2020-10-02', '-30.00'],
			],
		});

		expect(await balancesOn(agent, ['2020-06-15', '2020-09-28', '2020-09-30', '2020-10-02'])).toEqual({
			'2020-06-15': '850.00',
			'2020-09-28': '900.00',
			'2020-09-30': '880.00',
			'2020-10-02': '850.00',
		});
	});

	it('keeps the payment that was pending on the day a statement books it when a later one overlaps, and goes back once both are removed', async () => {
		const {agent} = await removedAfter({...SUMMER, available: '880.00', pending: [['2020-09-29', '-20.00']]});
		const days = ['2020-06-15', '2020-09-28', '2020-09-30', '2020-10-02', '2020-10-20'];
		const before = await balancesOn(agent, days);

		const first = await importStatement(agent, {
			opens: ['2020-09-29', '900.00'],
			closes: ['2020-10-10', '850.00'],
			rows: [
				['2020-09-30', '-20.00'],
				['2020-10-02', '-30.00'],
			],
		});
		const second = await importStatement(agent, {
			opens: ['2020-10-01', '880.00'],
			closes: ['2020-10-31', '840.00'],
			rows: [
				['2020-10-02', '-30.00'],
				['2020-10-20', '-10.00'],
			],
		});

		expect(await balancesOn(agent, days)).toEqual({
			'2020-06-15': '850.00',
			'2020-09-28': '900.00',
			'2020-09-30': '880.00',
			'2020-10-02': '850.00',
			'2020-10-20': '840.00',
		});

		for (const {body} of [second, first]) await removeImport(agent, body.id);

		expect(await balancesOn(agent, days)).toEqual(before);
	});

	it('books the pending payment the owner picks when a statement could mean either of two', async () => {
		const {agent} = await removedAfter({
			...SUMMER,
			pending: [
				['2020-09-28', '-20.00'],
				['2020-09-29', '-20.00'],
			],
		});
		const {body: imported} = await importStatement(agent, {
			opens: ['2020-09-30', '900.00'],
			closes: ['2020-10-10', '850.00'],
			rows: [
				['2020-09-30', '-20.00'],
				['2020-10-02', '-30.00'],
			],
		});
		const [question] = await doubtfulRowsOf(agent, imported.id);

		const [picked] = question.candidates;
		await resolveRow(agent, imported.id, question.id, {decision: 'duplicate', transactionId: picked.id}).expect(
			200,
		);

		expect(await balancesOn(agent, ['2020-06-15', '2020-09-27', '2020-09-30', '2020-10-02'])).toEqual({
			'2020-06-15': '850.00',
			'2020-09-27': '900.00',
			'2020-09-30': '880.00',
			'2020-10-02': '850.00',
		});
	});

	it('counts the pending payment in the available balance of a bank without stored periods', async () => {
		const pending = {
			...SUMMER,
			booked: undefined,
			available: '880.00',
			pending: [['2020-09-30', '-20.00']],
		} satisfies Sync;
		const {agent, bankAccountId} = await removedAfter(pending);
		await bankingRepositories().accountRows.update(bankAccountId, {removedBankPeriods: null});

		await importStatement(agent, {opens: ['2020-11-01', '950.00'], closes: ['2020-11-30', '950.00'], rows: []});

		expect(await balancesOn(agent, ['2020-06-15', '2020-09-29', '2020-09-30', '2020-10-15'])).toEqual({
			'2020-06-15': '850.00',
			'2020-09-29': '900.00',
			'2020-09-30': '880.00',
			'2020-10-15': null,
		});
	});

	it('leaves the last covered days to a later statement when a newer sync brought only a balance', async () => {
		const {agent} = await removedAfter(SUMMER, {
			on: '2020-10-03',
			brings: 'only balances',
			booked: '880.00',
		});

		await importStatement(agent, {opens: ['2020-09-10', '900.00'], closes: ['2020-09-30', '900.00'], rows: []});

		expect(await balancesOn(agent, ['2020-06-15', '2020-09-30'])).toEqual({
			'2020-06-15': '850.00',
			'2020-09-30': '900.00',
		});
	});

	it('takes a later statement’s balance for the last day over the one a synced payment came with', async () => {
		const {agent, bankAccountId} = await removedAfter({
			...SUMMER,
			payments: [...SUMMER.payments, ['2020-09-30', '-10.00']],
			available: '880.00',
			balanceAfterLast: '880.00',
		});

		await importStatement(agent, {
			opens: ['2020-09-10', '910.00'],
			closes: ['2020-09-30', '900.00'],
			rows: [['2020-09-30', '-10.00']],
		});

		expect(await balancesOn(agent, ['2020-09-29', '2020-09-30'])).toEqual({
			'2020-09-29': '910.00',
			'2020-09-30': '900.00',
		});
		expect(Number((await storedBankAccount(bankAccountId)).currentBalanceAmount)).toBe(900);
	});

	it('counts back from a statement when the bank sent only an available balance, once a balance is entered', async () => {
		const {agent, bankAccountId} = await removedAfter({...SUMMER, booked: undefined, available: '1900.00'});
		await importStatement(agent, {opens: ['2020-07-01', '900.00'], closes: ['2020-08-31', '900.00'], rows: []});
		const days = ['2020-06-15', '2020-09-30'];
		expect(await balancesOn(agent, days)).toEqual({'2020-06-15': '1850.00', '2020-09-30': '1900.00'});

		await enterBalance(agent, bankAccountId, '700.00');

		expect(await balancesOn(agent, days)).toEqual({'2020-06-15': '850.00', '2020-09-30': '900.00'});
	});

	it('keeps an entered balance from its own day on when a file without balances brings a later payment', async () => {
		const {agent, bankAccountId} = await removedAfter(SUMMER);
		await enterBalance(agent, bankAccountId, '700.00', '2020-09-30');
		const entries = [{amount: '10.00', bookingDate: '2020-10-20', info: 'Example Shop'}];

		await importFile(agent, Buffer.from(camt053([{iban: EXAMPLE_IBAN, entries}])));

		expect(await balancesOn(agent, ['2020-09-29', '2020-09-30', '2020-10-15', '2020-10-20'])).toEqual({
			'2020-09-29': '900.00',
			'2020-09-30': '700.00',
			'2020-10-15': '700.00',
			'2020-10-20': '690.00',
		});
	});

	it('leaves the days between two balances that do not agree blank when the bank’s payments were never fetched', async () => {
		const {agent} = await removedAfter({
			on: '2020-09-30',
			brings: 'only balances',
			booked: '900.00',
			available: '880.00',
		});

		await importStatement(agent, {
			opens: ['2020-12-01', '950.00'],
			closes: ['2020-12-15', '1000.00'],
			rows: [['2020-12-10', '50.00']],
		});

		expect(await balancesOn(agent, ['2020-09-30', '2020-10-15', '2020-12-10'])).toEqual({
			'2020-09-30': '900.00',
			'2020-10-15': null,
			'2020-12-10': '1000.00',
		});
	});
});
