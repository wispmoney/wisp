import type {ScopedBankBalanceTrend} from '@wisp/contracts';
import type TestAgent from 'supertest/lib/agent';

import {dateInTimeZone} from '@core/time/app-time-zone';

import {
	EXAMPLE_IBAN,
	OTHER_EXAMPLE_IBAN,
	type Stated,
	camt053,
	statementOf,
} from '../../fixtures/statement-file.fixture';
import {enableFileImportE2e} from '../../setup/e2e.setup';
import {storedBankAccount} from '../../utils/account-history';
import {joinCandidates, requestJoin} from '../../utils/account-join';
import {balancesOn} from '../../utils/balance-orders';
import {doubtfulRowsOf, removeImport, resolveRow, setBalance} from '../../utils/bank-import-data';
import {fileWithRunningBalance} from '../../utils/bank-import-files';
import {type Sync, connectedBank, linkBankTo} from '../../utils/bank-syncs';
import {bankingRepositories} from '../../utils/banking-repositories';
import {importFile} from '../../utils/import-utils';
import {BALANCE_TREND, scopeTo} from '../../utils/report-utils';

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
		const {agent, ownerId, bankAccountId, sync, remove} = await connectedBank({iban: EXAMPLE_IBAN});
		for (const each of syncs) await sync(each);
		await remove().expect(204);
		return {agent, ownerId, bankAccountId};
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

	it('counts the payments a bank had left pending from the days the files book them, with and without balances', async () => {
		const {agent, bankAccountId} = await removedAfter({
			...SUMMER,
			available: '870.00',
			pending: [
				['2020-09-30', '-20.00'],
				['2020-09-30', '-10.00'],
			],
		});
		const today = async () => Number((await storedBankAccount(bankAccountId)).currentBalanceAmount);

		await importFile(
			agent,
			fileWithRunningBalance(900, [
				['2020-10-01', 5],
				['2020-10-01', -20],
			]),
		);

		expect(await today()).toBe(885);
		const expected = {'2020-06-15': '850.00', '2020-10-01': '885.00'};
		expect(await balancesOn(agent, Object.keys(expected))).toEqual(expected);

		const entries = [{amount: '10.00', bookingDate: '2020-10-03', info: 'Example Shop'}];
		await importFile(agent, Buffer.from(camt053([{iban: EXAMPLE_IBAN, entries}])));

		expect(await today()).toBe(875);
		const withLast = {...expected, '2020-10-02': '885.00', '2020-10-03': '875.00'};
		expect(await balancesOn(agent, Object.keys(withLast))).toEqual(withLast);
	});

	it('keeps the earlier balances of a bank whose newest balance came in another currency', async () => {
		const {agent, bankAccountId} = await removedAfter(
			{...SUMMER, available: '900.00'},
			{on: '2020-10-03', brings: 'only balances', available: {amount: '1000.00', currency: 'USD'}},
		);

		await enterBalance(agent, bankAccountId, '700.00');

		expect(await balancesOn(agent, ['2020-06-15', '2020-09-30'])).toEqual({
			'2020-06-15': '850.00',
			'2020-09-30': '900.00',
		});
	});

	it('keeps the booked balance a sync without payments adds to the available one of that day', async () => {
		const day = {
			...SUMMER,
			booked: undefined,
			available: '880.00',
			pending: [['2020-09-30', '-20.00']],
		} satisfies Sync;
		const {agent, bankAccountId} = await removedAfter(day, {
			on: '2020-09-30',
			at: '2020-09-30T18:00:00Z',
			brings: 'only balances',
			available: '880.00',
			booked: '900.00',
		});

		await enterBalance(agent, bankAccountId, '700.00');

		expect(await balancesOn(agent, ['2020-09-30'])).toEqual({'2020-09-30': '900.00'});
	});

	it.each(['Europe/Amsterdam', 'UTC', 'Pacific/Auckland'])(
		'keeps the booked balance a sync without payments brings near midnight, for an owner in %s',
		async (timeZone) => {
			const {agent, ownerId, bankAccountId, sync, remove} = await connectedBank({iban: EXAMPLE_IBAN, timeZone});
			await sync({...SUMMER, available: '880.00', pending: [['2020-09-30', '-20.00']]});
			await sync({
				on: '2020-10-02',
				at: '2020-10-02T23:30:00Z',
				brings: 'only balances',
				available: '830.00',
				booked: '850.00',
			});
			await remove().expect(204);
			const other = await linkBankTo({id: ownerId, agent}, OTHER_EXAMPLE_IBAN);
			await other.sync({on: '2020-10-10', booked: '0.00'});
			const day = dateInTimeZone(new Date('2020-10-02T23:30:00Z'), timeZone);

			await enterBalance(agent, bankAccountId, '700.00');

			expect(await balancesOn(agent, [day, '2020-09-29'])).toEqual({[day]: '850.00', '2020-09-29': '900.00'});
		},
	);

	it('counts a pending payment from before the bank’s first covered day on the day a file books it', async () => {
		const {agent, bankAccountId} = await removedAfter({
			on: '2020-09-30',
			pending: [['2020-09-29', '-20.00']],
			booked: '900.00',
			available: '880.00',
		});
		await importFile(agent, fileWithRunningBalance(900, [['2020-10-01', 5]]));
		const entries = [{amount: '20.00', bookingDate: '2020-10-02', info: 'Example Shop'}];

		await importFile(agent, Buffer.from(camt053([{iban: EXAMPLE_IBAN, entries}])));

		expect(Number((await storedBankAccount(bankAccountId)).currentBalanceAmount)).toBe(885);
		const expected = {'2020-10-01': '905.00', '2020-10-02': '885.00'};
		expect(await balancesOn(agent, Object.keys(expected))).toEqual(expected);
	});

	it('leaves a pending payment that has only a value date out of today’s balance and the days before, once files book it', async () => {
		const {agent, bankAccountId, sync, remove} = await connectedBank({iban: EXAMPLE_IBAN});
		await sync({
			...SUMMER,
			pending: [
				['2020-09-30', '-20.00'],
				['2020-09-30', '-30.00'],
			],
		});
		await bankingRepositories().transactionRows.update(
			{bankAccountId, amount: '-20.00'},
			{bookingDate: null, valueDate: '2020-09-30'},
		);
		await remove().expect(204);
		await importFile(agent, fileWithRunningBalance(900, [['2020-10-01', 5]]));
		const entries = [
			{amount: '20.00', bookingDate: '2020-10-02', info: 'Example Shop'},
			{amount: '30.00', bookingDate: '2020-10-03', info: 'Example Shop'},
		];

		await importFile(agent, Buffer.from(camt053([{iban: EXAMPLE_IBAN, entries}])));

		expect(Number((await storedBankAccount(bankAccountId)).currentBalanceAmount)).toBe(875);
		const expected = {'2020-10-02': '905.00', '2020-10-03': '875.00'};
		expect(await balancesOn(agent, Object.keys(expected))).toEqual(expected);
	});

	it('leaves a payment that no file has booked out of a file’s balance, today and on the days before', async () => {
		const {agent, bankAccountId} = await removedAfter({
			...SUMMER,
			booked: undefined,
			pending: [['2020-09-30', '-20.00']],
		});

		await importStatement(agent, {opens: ['2020-09-01', '900.00'], closes: ['2020-09-29', '900.00'], rows: []});

		expect(Number((await storedBankAccount(bankAccountId)).currentBalanceAmount)).toBe(900);
		const expected = {'2020-09-29': '900.00', '2020-09-30': '900.00'};
		expect(await balancesOn(agent, Object.keys(expected))).toEqual(expected);
	});

	it('takes a payment off today’s balance once the owner says a sync and a file both brought it', async () => {
		const {agent, bankAccountId, sync, remove} = await connectedBank({iban: EXAMPLE_IBAN});
		const today = async () => Number((await storedBankAccount(bankAccountId)).currentBalanceAmount);
		await importFile(agent, fileWithRunningBalance(890, [['2020-09-28', 10]]));
		const {body: imported} = await importStatement(agent, {
			rows: [
				['2020-09-29', '-20.00'],
				['2020-10-01', '-20.00'],
			],
		});
		await sync({on: '2020-10-01', payments: [['2020-09-30', '-20.00']], brings: 'an unreadable payment too'});
		await remove().expect(204);
		expect(await today()).toBe(840);

		const [question] = await doubtfulRowsOf(agent, imported.id);
		const [synced] = question.candidates;
		await resolveRow(agent, imported.id, question.id, {decision: 'duplicate', transactionId: synced.id}).expect(
			200,
		);

		expect(await today()).toBe(860);
	});

	it('takes the balance after the newest payment a file added when the bank has no stored periods', async () => {
		const {agent, bankAccountId} = await removedAfter({
			...SUMMER,
			available: '880.00',
			pending: [['2020-09-30', '-20.00']],
		});
		await bankingRepositories().accountRows.update(bankAccountId, {removedBankPeriods: null});

		await importFile(
			agent,
			fileWithRunningBalance(900, [
				['2020-10-01', 5],
				['2020-10-03', -20],
			]),
		);

		expect(Number((await storedBankAccount(bankAccountId)).currentBalanceAmount)).toBe(905);
		expect(await balancesOn(agent, ['2020-10-01', '2020-10-02'])).toEqual({
			'2020-10-01': '905.00',
			'2020-10-02': '905.00',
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

	it('keeps a balance that came without payments to its own day, also once a statement of the covered days arrives', async () => {
		const {agent, ownerId} = await removedAfter(SUMMER, {
			on: '2020-10-03',
			brings: 'only balances',
			booked: {amount: '880.00', from: '2020-10-03'},
		});
		const other = await linkBankTo({id: ownerId, agent}, OTHER_EXAMPLE_IBAN);
		await other.sync({on: '2020-10-10', booked: '0.00'});
		const expected = {'2020-06-15': '850.00', '2020-09-30': '900.00', '2020-10-02': null, '2020-10-03': '880.00'};
		expect(await balancesOn(agent, Object.keys(expected))).toEqual(expected);

		await importStatement(agent, {opens: ['2020-09-10', '900.00'], closes: ['2020-09-30', '900.00'], rows: []});

		expect(await balancesOn(agent, Object.keys(expected))).toEqual(expected);
	});

	it('keeps the booked balance of a sync without payments off the earlier day its available balance is from', async () => {
		const {agent, bankAccountId} = await removedAfter(
			{...SUMMER, available: '900.00'},
			{
				on: '2020-10-03',
				brings: 'only balances',
				available: {amount: '880.00', from: '2020-09-30'},
				booked: {amount: '850.00', from: '2020-10-03'},
			},
		);

		await enterBalance(agent, bankAccountId, '700.00');

		expect(await balancesOn(agent, ['2020-06-15', '2020-09-30'])).toEqual({
			'2020-06-15': '850.00',
			'2020-09-30': '900.00',
		});
	});

	it('changes only the days from a payment on when a statement brings one the bank had not sent', async () => {
		const {agent, bankAccountId} = await removedAfter({
			...SUMMER,
			on: '2020-10-01',
			payments: [...SUMMER.payments, ['2020-09-20', '-10.00']],
		});
		await importStatement(agent, {
			opens: ['2020-09-01', '910.00'],
			closes: ['2020-09-30', '869.00'],
			rows: [
				['2020-09-20', '-10.00'],
				['2020-09-30', '-31.00'],
			],
		});

		await enterBalance(agent, bankAccountId, '849.00');

		const expected = {
			'2020-06-15': '860.00',
			'2020-08-31': '910.00',
			'2020-09-29': '900.00',
			'2020-09-30': '869.00',
		};
		expect(await balancesOn(agent, Object.keys(expected))).toEqual(expected);
	});

	it('counts a payment that a file brought before the removal, and the bank never sent, from its own day on', async () => {
		const {agent, bankAccountId, sync, remove} = await connectedBank({iban: EXAMPLE_IBAN});
		await sync(SUMMER);
		await importStatement(agent, {rows: [['2020-09-30', '-31.00']]});
		await remove().expect(204);

		await enterBalance(agent, bankAccountId, '700.00');

		expect(await balancesOn(agent, ['2020-06-15', '2020-09-29', '2020-09-30'])).toEqual({
			'2020-06-15': '850.00',
			'2020-09-29': '900.00',
			'2020-09-30': '869.00',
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
		expect(await balancesOn(agent, days)).toEqual({'2020-06-15': '850.00', '2020-09-30': '1900.00'});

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

	it('counts a pending payment from the day a file with running balances books it', async () => {
		const {agent} = await removedAfter({...SUMMER, available: '880.00', pending: [['2020-09-30', '-20.00']]});

		await importFile(
			agent,
			fileWithRunningBalance(900, [
				['2020-10-01', 5],
				['2020-10-02', -20],
				['2020-10-03', -10],
			]),
		);

		const expected = {
			'2020-06-15': '850.00',
			'2020-09-30': '900.00',
			'2020-10-01': '905.00',
			'2020-10-02': '885.00',
			'2020-10-03': '875.00',
		};
		expect(await balancesOn(agent, Object.keys(expected))).toEqual(expected);
	});

	it('leaves the days before a payment as they were when a file without balances brings one that only the available balance held', async () => {
		const {agent} = await removedAfter({...SUMMER, available: '880.00'});

		await importFile(agent, Buffer.from(camt053([statementOf({rows: [['2020-09-30', '-20.00']]})])));

		const expected = {'2020-06-15': '850.00', '2020-09-29': '900.00', '2020-09-30': '880.00'};
		expect(await balancesOn(agent, Object.keys(expected))).toEqual(expected);
	});

	it('leaves the days before the last one as they were when a second sync that day brought only a balance', async () => {
		const {agent} = await removedAfter(SUMMER, {
			on: '2020-09-30',
			at: '2020-09-30T18:00:00Z',
			brings: 'only balances',
			booked: '850.00',
		});

		const expected = {'2020-06-15': '850.00', '2020-09-29': '900.00', '2020-09-30': '850.00'};
		expect(await balancesOn(agent, Object.keys(expected))).toEqual(expected);
	});

	it('takes the closing balance of a newer statement without an opening one once it books the payment that was pending', async () => {
		const {agent, bankAccountId} = await removedAfter({...SUMMER, pending: [['2020-09-29', '-20.00']]});
		await importFile(agent, fileWithRunningBalance(900, [['2020-10-02', -30]]));
		const {currentBalanceAmount} = await storedBankAccount(bankAccountId);
		expect(currentBalanceAmount).toBe('870.00000000');

		const statement = statementOf(
			{
				closes: ['2020-10-02', '850.00'],
				rows: [
					['2020-10-02', '-30.00'],
					['2020-10-02', '-20.00'],
				],
			},
			{iban: EXAMPLE_IBAN, servicerBic: null},
		);
		await importFile(agent, Buffer.from(camt053([statement])));

		expect(await storedBankAccount(bankAccountId)).toMatchObject({currentBalanceAmount: '850.00000000'});
		expect(await balancesOn(agent, ['2020-09-30', '2020-10-02'])).toEqual({
			'2020-09-30': '900.00',
			'2020-10-02': '850.00',
		});
	});

	it('counts a typed balance back over the days of a bank that never sent one', async () => {
		const {agent, bankAccountId} = await removedAfter({...SUMMER, booked: undefined});

		await enterBalance(agent, bankAccountId, '700.00');

		const expected = {'2020-06-15': '650.00', '2020-09-30': '700.00'};
		expect(await balancesOn(agent, Object.keys(expected))).toEqual(expected);
	});

	it('keeps the removed bank’s days when the account is joined to a bank that sends no balance', async () => {
		const {agent, ownerId} = await removedAfter(SUMMER);
		const linked = await linkBankTo({id: ownerId, agent}, EXAMPLE_IBAN);
		await linked.sync({on: '2020-10-20', payments: [['2020-10-15', '-10.00']]});
		const [{importedAccountId, syncedAccountId}] = await joinCandidates(agent);
		await requestJoin(agent, {join: [{importedAccountId, syncedAccountId}]}).expect(204);

		const {body} = await agent
			.get(BALANCE_TREND)
			.query({
				interval: 'month',
				from: '2020-05-01',
				to: '2020-10-20',
				asOf: '2026-10-18',
				...scopeTo(syncedAccountId),
			})
			.expect(200);
		const {periods, knownDays} = body as ScopedBankBalanceTrend;
		const balances = Object.fromEntries(periods.map(({end, accounts}) => [end, accounts[0].ownBalance]));

		expect(balances).toEqual({
			'2020-05-31': '850.00',
			'2020-06-30': '900.00',
			'2020-07-31': '900.00',
			'2020-08-31': '900.00',
			'2020-09-30': '900.00',
			'2020-10-20': null,
		});
		expect(knownDays).toEqual({from: '2020-03-01', to: '2020-09-30'});
	});

	const MARCH_PAYMENTS = [
		['2020-02-02', '-5.00'],
		['2020-02-10', '-30.00'],
	] satisfies Sync['payments'];
	const MARCH = {on: '2020-03-01', payments: MARCH_PAYMENTS} satisfies Sync;
	const SEPTEMBER = {on: '2020-09-10', payments: [['2020-09-05', '20.00']]} satisfies Sync;

	it.each<{name: string; syncs: Sync[]; expected: Record<string, string | null>}>([
		{
			name: 'a later sync without payments brought another kind of balance',
			syncs: [
				{...SEPTEMBER, available: '900.00'},
				{on: '2020-10-05', available: {amount: '880.00', type: 'CLAV'}, brings: 'only balances'},
			],
			expected: {'2020-09-06': '900.00', '2020-09-10': '900.00', '2020-10-15': null, '2020-11-05': '2000.00'},
		},
		{
			name: 'no sync brought both its balance and its payments',
			syncs: [
				{on: '2020-03-01', available: '500.00', brings: 'only balances'},
				{on: '2020-03-03', payments: MARCH_PAYMENTS},
			],
			expected: {'2020-02-05': '530.00', '2020-03-02': '500.00', '2020-06-01': null, '2020-11-05': '2000.00'},
		},
		{
			name: 'the bank sent another kind of balance after a break',
			syncs: [
				{...MARCH, available: '500.00'},
				{...SEPTEMBER, available: {amount: '800.00', type: 'CLAV'}},
			],
			expected: {'2020-02-05': '530.00', '2020-03-01': '500.00', '2020-06-01': null, '2020-09-10': '800.00'},
		},
	])('keeps a balance for the days before a gap when $name', async ({syncs, expected}) => {
		const {agent} = await removedAfter(...syncs);

		await importStatement(agent, {
			opens: ['2020-11-01', '2000.00'],
			closes: ['2020-11-30', '2010.00'],
			rows: [['2020-11-10', '10.00']],
		});

		expect(await balancesOn(agent, Object.keys(expected))).toEqual(expected);
	});
});
