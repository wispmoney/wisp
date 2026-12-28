import type {BankBalanceTrend, BankConnection, ScopedBankTransactionSummary} from '@wisp/contracts';
import type TestAgent from 'supertest/lib/agent';

import {dateInAppTimeZone} from '@core/time/app-time-zone';
import {addDays} from '@core/time/days';
import type {RemovedBankPeriod} from '@modules/banking/sync/removed-bank-periods';

import {EXAMPLE_IBAN, OTHER_EXAMPLE_IBAN, camt053, statementOf} from '../../fixtures/statement-file.fixture';
import {enableFileImportE2e} from '../../setup/e2e.setup';
import {storedBankAccount} from '../../utils/account-history';
import {joinCandidates, requestJoin} from '../../utils/account-join';
import {daysOf, trendOf} from '../../utils/balance-orders';
import {removeImport, setBalance} from '../../utils/bank-import-data';
import {RABOBANK_CSV} from '../../utils/bank-import-files';
import {type Sync, connectedBank, linkBankTo} from '../../utils/bank-syncs';
import {bankingRepositories} from '../../utils/banking-repositories';
import {importFile} from '../../utils/import-utils';
import {aroundQuery} from '../../utils/query-utils';
import {BALANCE_TREND, SUMMARY, scopeTo} from '../../utils/report-utils';

enableFileImportE2e();

describe('What a removed bank leaves on an account that is kept', () => {
	afterEach(() => jest.restoreAllMocks());

	const MARCH = {
		on: '2020-03-01',
		payments: [
			['2020-02-02', '-5.00'],
			['2020-02-10', '-30.00'],
		],
	} satisfies Sync;
	const SEPTEMBER = {on: '2020-09-10', payments: [['2020-09-05', '20.00']]} satisfies Sync;
	const DECEMBER = {on: '2020-12-10', payments: [['2020-12-05', '20.00']]} satisfies Sync;
	const MARCH_PERIOD = {
		from: '2020-02-03',
		through: '2020-03-01',
		shown: '510.00',
		own: {opening: '530.00', closing: '500.00', kind: 'booked'},
		holdsCurrent: false,
	};

	const MARCH_JUST_REMOVED = {...MARCH_PERIOD, holdsCurrent: true};
	const OTHER_BALANCES = {
		shown: '500.00',
		own: {opening: '520.00', closing: '490.00', kind: 'booked'},
	} satisfies Partial<RemovedBankPeriod>;

	async function balancesOn(agent: TestAgent, days: string[], asOf = '2026-10-18') {
		const found: Record<string, string | null> = {};
		for (const day of days) {
			const {body} = await agent
				.get(BALANCE_TREND)
				.query({interval: 'day', from: day, to: day, asOf})
				.expect(200);
			found[day] = (body as BankBalanceTrend).periods[0]?.total ?? null;
		}
		return found;
	}

	async function missingIn2020(agent: TestAgent, asOf: string) {
		const {body} = await agent
			.get(SUMMARY)
			.query({asOf, ...scopeTo(), 'scope[interval]': 'year', 'scope[period]': '2020-01-01'})
			.expect(200);
		return (body as ScopedBankTransactionSummary).scope.missingDays.map(({from, to}) => [from, to]);
	}

	async function periodsOf(bankAccountId: string) {
		const {removedBankPeriods} = await bankingRepositories().accountRows.findOneByOrFail({id: bankAccountId});
		const inCents = (amount: string) => Number(amount).toFixed(2);
		return removedBankPeriods?.map(({removedAt: _removedAt, shown, own, ...period}) => ({
			...period,
			shown: shown && inCents(shown),
			own: own && {...own, opening: inCents(own.opening), closing: inCents(own.closing)},
		}));
	}

	async function currentBalanceOf(bankAccountId: string) {
		return Number((await storedBankAccount(bankAccountId)).currentBalanceAmount).toFixed(2);
	}

	async function joinOffered(agent: TestAgent) {
		const [{importedAccountId, syncedAccountId}] = await joinCandidates(agent);
		return requestJoin(agent, {join: [{importedAccountId, syncedAccountId}]});
	}

	async function undoJoinOf(agent: TestAgent, bankAccountId: string) {
		const {body} = await agent.get('/bank-connections').expect(200);
		const account = (body as BankConnection[])
			.flatMap(({bankAccounts}) => bankAccounts)
			.find(({id}) => id === bankAccountId);
		return `/bank-connections/join/undo/${account!.joinUndo!.undoId}`;
	}

	async function joinedAfterABreak() {
		const {agent, ownerId, ...first} = await connectedBank({iban: EXAMPLE_IBAN});
		await first.sync({...MARCH, booked: '500.00', available: '480.00'});
		await first.remove().expect(204);
		const second = await linkBankTo({id: ownerId, agent}, EXAMPLE_IBAN);
		await second.sync({...SEPTEMBER, booked: '800.00', available: '800.00'});
		return {agent, ownerId, first, second};
	}

	it.each<{name: string; syncs: Sync[]}>([
		{
			name: 'payments are missing in a break',
			syncs: [
				{...MARCH, available: '480.00', booked: '500.00'},
				{...SEPTEMBER, available: '780.00', booked: '800.00'},
			],
		},
		{
			name: 'nothing is missing in a break, and the available balances have an overdraft of 1000.00',
			syncs: [
				{...MARCH, available: '1500.00', booked: '500.00'},
				{...SEPTEMBER, available: '1520.00', booked: '520.00'},
			],
		},
		{
			name: 'the bank sends only available balances, and payments are missing in a break',
			syncs: [
				{...MARCH, available: '500.00'},
				{...SEPTEMBER, available: '800.00'},
			],
		},
		{
			name: 'weeks without a payment were synced before a break',
			syncs: [
				{...MARCH, available: '500.00'},
				{on: '2020-04-20', available: '500.00'},
				{...SEPTEMBER, available: '800.00'},
			],
		},
		{
			name: 'nothing is missing in a break, and the bank sent another kind of available balance after it',
			syncs: [
				{...MARCH, booked: '500.00', available: '480.00'},
				{...SEPTEMBER, booked: '520.00', available: {amount: '500.00', type: 'CLAV'}},
			],
		},
	])('leaves every earlier balance and missing day as it was, when $name', async ({syncs}) => {
		const {agent, sync, remove} = await connectedBank();
		for (const each of syncs) await sync(each);
		const read = async () => ({
			balances: await balancesOn(agent, ['2020-02-05', '2020-03-01', '2020-06-01', '2020-09-06', '2020-09-10']),
			missing: await missingIn2020(agent, '2020-09-12'),
		});
		const before = await read();

		await remove().expect(204);

		expect(before.missing).toHaveLength(1);
		expect(await read()).toEqual(before);
	});

	it('keeps the balances of the days the bank had covered when its last sync brought only a balance, and a later statement leaves days missing', async () => {
		const {agent, sync, remove} = await connectedBank({iban: EXAMPLE_IBAN});
		await sync({...MARCH, booked: '500.00', available: '480.00'});
		await sync({on: '2020-03-04', available: '470.00', brings: 'only balances'});
		await remove().expect(204);
		const statement = statementOf({
			opens: ['2020-06-01', '900.00'],
			closes: ['2020-06-30', '910.00'],
			rows: [['2020-06-10', '10.00']],
		});

		await importFile(agent, Buffer.from(camt053([statement])));

		expect(await balancesOn(agent, ['2020-02-05', '2020-03-01', '2020-03-02', '2020-06-05'])).toEqual({
			'2020-02-05': '530.00',
			'2020-03-01': '500.00',
			'2020-03-02': null,
			'2020-06-05': '900.00',
		});
	});

	const RABOBANK_COLUMNS = RABOBANK_CSV.toString('latin1').split('\r\n')[0].slice(1, -1).split('","');
	const rabobankCsv = (day: string, amount: string, balance: string) => {
		const values: Record<string, string> = {
			'IBAN/BBAN': EXAMPLE_IBAN,
			Munt: 'EUR',
			Volgnr: '000000000000000101',
			Datum: day,
			Rentedatum: day,
			Bedrag: amount,
			'Saldo na trn': balance,
			'Tegenrekening IBAN/BBAN': OTHER_EXAMPLE_IBAN,
			'Omschrijving-1': 'Example Shop',
		};
		const line = (cells: string[]) => `"${cells.join('","')}"\r\n`;
		return Buffer.from(line(RABOBANK_COLUMNS) + line(RABOBANK_COLUMNS.map((name) => values[name] ?? '')));
	};

	const SUMMER = {
		on: '2020-09-30',
		payments: [['2020-06-20', '50.00']],
		booked: '900.00',
		available: '880.00',
	} satisfies Sync;

	async function removedInSeptember(sync: Sync = SUMMER) {
		const {agent, ownerId, ...first} = await connectedBank({iban: EXAMPLE_IBAN});
		await first.sync({
			on: '2020-06-01',
			payments: [['2020-05-20', '-5.00']],
			booked: '850.00',
			available: '830.00',
		});
		await first.sync(sync);
		await first.remove().expect(204);
		const linkAgain = async (again: Sync) => {
			const second = await linkBankTo({id: ownerId, agent}, EXAMPLE_IBAN);
			await second.sync(again);
			expect((await joinOffered(agent)).status).toBe(204);
			return second;
		};
		return {agent, ownerId, bankAccountId: first.bankAccountId, linkAgain};
	}

	it('counts days a new link covers from its balance, with a payment of the last day that only it brings', async () => {
		const {agent, linkAgain} = await removedInSeptember({...SUMMER, available: '870.00'});

		await linkAgain({on: '2020-10-05', payments: [['2020-09-30', '-20.00']], booked: '880.00'});

		expect(await balancesOn(agent, ['2020-06-15', '2020-09-20', '2020-09-30'])).toEqual({
			'2020-06-15': '850.00',
			'2020-09-20': '900.00',
			'2020-09-30': '880.00',
		});
	});

	it('leaves the days of a removed bank to its booked balance when a file brings a later balance, and once that file is taken back to the one shown', async () => {
		const {agent} = await removedInSeptember();
		const days = ['2020-06-15', '2020-09-30'];

		const imported = await importFile(agent, rabobankCsv('2020-11-10', '+50,00', '+1250,00'));

		expect(await balancesOn(agent, [...days, '2020-10-15', '2020-11-10'])).toEqual({
			'2020-06-15': '850.00',
			'2020-09-30': '900.00',
			'2020-10-15': '1200.00',
			'2020-11-10': '1250.00',
		});
		await removeImport(agent, (imported.body as {id: string}).id).expect(204);
		expect(await balancesOn(agent, days)).toEqual({'2020-06-15': '830.00', '2020-09-30': '880.00'});
	});

	it('leaves each of two removed banks to its booked balance when a balance is entered', async () => {
		const {agent, linkAgain} = await removedInSeptember();
		const second = await linkAgain({
			on: '2020-11-30',
			payments: [['2020-11-10', '50.00']],
			booked: '930.00',
			available: '910.00',
		});
		const days = ['2020-06-15', '2020-09-30', '2020-11-05', '2020-11-20'];
		await second.remove().expect(204);
		const before = await balancesOn(agent, days);
		const {bankConnection} = await storedBankAccount(second.bankAccountId);

		await setBalance(agent, bankConnection.id, second.bankAccountId, '700.00').expect(200);

		expect(before).toEqual({
			'2020-06-15': '850.00',
			'2020-09-30': '900.00',
			'2020-11-05': null,
			'2020-11-20': '910.00',
		});
		expect(await balancesOn(agent, days)).toEqual({...before, '2020-11-20': '930.00'});
	});

	it('leaves every day as it was once a balance is entered when a second bank, removed too, sends the same payments again', async () => {
		const {agent, linkAgain} = await removedInSeptember({
			...SUMMER,
			payments: [
				['2020-06-20', '50.00'],
				['2020-09-20', '-10.00'],
			],
		});
		const second = await linkAgain({
			on: '2020-10-20',
			payments: [
				['2020-06-10', '-1.00'],
				['2020-06-20', '50.00'],
				['2020-09-20', '-10.00'],
				['2020-10-05', '-20.00'],
			],
			booked: '880.00',
		});
		const expected = {
			'2020-06-15': '860.00',
			'2020-07-10': '910.00',
			'2020-09-30': '900.00',
			'2020-10-05': '880.00',
		};
		await second.remove().expect(204);
		const {bankConnection} = await storedBankAccount(second.bankAccountId);

		await setBalance(agent, bankConnection.id, second.bankAccountId, '700.00').expect(200);

		expect(await balancesOn(agent, Object.keys(expected))).toEqual(expected);
	});

	it('keeps the balance a bank linked again sent before a break when a statement over its first days arrives', async () => {
		const {agent, linkAgain} = await removedInSeptember();
		const second = await linkAgain({on: '2020-10-05', payments: [['2020-10-05', '-20.00']], booked: '880.00'});
		await second.sync({on: '2021-03-10', payments: [['2021-03-05', '-5.00']], booked: '600.00'});
		const statement = statementOf({opens: ['2020-09-28', '900.00'], closes: ['2020-10-02', '900.00'], rows: []});

		await importFile(agent, Buffer.from(camt053([statement])));

		const expected = {'2020-06-15': '850.00', '2020-10-02': '900.00', '2020-10-05': '880.00', '2020-11-01': null};
		expect(await balancesOn(agent, Object.keys(expected))).toEqual(expected);
	});

	it('leaves the last day of a bank removed twice on one day to the later removal when a balance is entered', async () => {
		const {agent, linkAgain} = await removedInSeptember();
		const second = await linkAgain({
			on: '2020-09-30',
			payments: [
				['2020-09-14', '-5.00'],
				['2020-09-30', '20.00'],
			],
			booked: '920.00',
		});
		const days = ['2020-09-29', '2020-09-30'];
		await second.remove().expect(204);
		const before = await balancesOn(agent, days);
		const {bankConnection} = await storedBankAccount(second.bankAccountId);

		await setBalance(agent, bankConnection.id, second.bankAccountId, '920.00').expect(200);

		expect(before).toEqual({'2020-09-29': '900.00', '2020-09-30': '920.00'});
		expect(await balancesOn(agent, days)).toEqual(before);
	});

	it.each<{name: string; again: Sync; last: [string, string]}>([
		{
			name: 'its payments could not be fetched',
			again: {on: '2020-11-10', available: '1200.00', brings: 'only balances'},
			last: ['2020-11-10', '1200.00'],
		},
		{
			name: 'its balance is from the last day of the first removal',
			again: {on: '2020-11-10', available: {amount: '1900.00', from: '2020-09-30'}},
			last: ['2020-11-10', '1900.00'],
		},
	])(
		'leaves the gap blank and the days before it as they were when the bank linked again is removed and $name',
		async ({again, last: [lastDay, amount]}) => {
			const {agent, ownerId, linkAgain} = await removedInSeptember();
			const second = await linkAgain(again);
			const other = await linkBankTo({id: ownerId, agent}, OTHER_EXAMPLE_IBAN);
			await other.sync({on: '2020-11-12', booked: '0.00'});
			const read = async () => ({
				balances: await balancesOn(agent, ['2020-06-15', '2020-09-30', '2020-10-15', lastDay]),
				missing: await missingIn2020(agent, '2020-11-12'),
			});
			const before = await read();

			await second.remove().expect(204);

			expect(before.balances).toEqual({
				'2020-06-15': '850.00',
				'2020-09-30': '900.00',
				'2020-10-15': null,
				[lastDay]: amount,
			});
			expect(await read()).toEqual(before);
		},
	);

	it('keeps the covered days after the bank’s last balance change when the new bank’s balance is from that day too', async () => {
		const booked = {amount: '900.00', from: '2020-09-10'};
		const {agent, linkAgain} = await removedInSeptember({...SUMMER, booked, available: undefined});

		await linkAgain({on: '2020-11-30', payments: [['2020-11-10', '50.00']], booked: {...booked, amount: '950.00'}});

		expect(await balancesOn(agent, ['2020-06-15', '2020-09-05', '2020-09-20', '2020-09-30'])).toEqual({
			'2020-06-15': '850.00',
			'2020-09-05': '900.00',
			'2020-09-20': '900.00',
			'2020-09-30': '900.00',
		});
	});

	it('leaves the days before a break without a balance when nothing was stored at the removal', async () => {
		const {agent, bankAccountId, sync, remove} = await connectedBank();
		await sync({...MARCH, booked: '500.00'});
		await sync({...SEPTEMBER, booked: '800.00'});
		await remove().expect(204);

		await bankingRepositories().accountRows.update(bankAccountId, {removedBankPeriods: null});

		expect(await balancesOn(agent, ['2020-02-05', '2020-06-01', '2020-09-06', '2020-09-10'])).toEqual({
			'2020-02-05': null,
			'2020-06-01': null,
			'2020-09-06': '800.00',
			'2020-09-10': '800.00',
		});
	});

	it.each([
		{name: 'the bank synced payments', isLinkedAgain: false},
		{name: 'the bank was linked again and brought no payments', isLinkedAgain: true},
	])(
		'keeps a balance entered on the day $name, and the booked one on the days before, also once a statement ends that day',
		async ({isLinkedAgain}) => {
			const today = dateInAppTimeZone(new Date());
			const [first, second, dayBefore] = [-20, -10, -1].map((days) => addDays(today, days));
			const {agent, ownerId, ...bank} = await connectedBank({iban: EXAMPLE_IBAN});
			await bank.sync({
				on: isLinkedAgain ? dayBefore : today,
				payments: [
					[first, '-5.00'],
					[second, '-30.00'],
				],
				booked: '900.00',
				available: '880.00',
			});
			await bank.remove().expect(204);
			let {bankAccountId} = bank;
			if (isLinkedAgain) {
				const again = await linkBankTo({id: ownerId, agent}, EXAMPLE_IBAN);
				await again.sync({on: today, booked: '900.00', available: '880.00'});
				await joinOffered(agent);
				await again.remove().expect(204);
				bankAccountId = again.bankAccountId;
			}
			const {bankConnection} = await storedBankAccount(bankAccountId);
			const expected = {[first]: '930.00', [second]: '900.00', [dayBefore]: '900.00', [today]: '700.00'};

			await setBalance(agent, bankConnection.id, bankAccountId, '700.00').expect(200);
			expect(await balancesOn(agent, Object.keys(expected), today)).toEqual(expected);

			const statement = statementOf({opens: [dayBefore, '900.00'], closes: [today, '900.00'], rows: []});
			await importFile(agent, Buffer.from(camt053([statement])));

			expect(await balancesOn(agent, Object.keys(expected), today)).toEqual(expected);
			expect(await currentBalanceOf(bankAccountId)).toBe('700.00');
		},
	);

	it.each([
		{
			name: 'statement that brings a payment',
			files: [
				camt053([
					statementOf({
						opens: ['2020-09-10', '900.00'],
						closes: ['2020-09-30', '920.00'],
						rows: [['2020-09-30', '20.00']],
					}),
				]),
			],
			expected: {'2020-06-15': '850.00', '2020-09-29': '900.00', '2020-09-30': '920.00'},
		},
		{
			name: 'statement whose last payment is earlier',
			files: [
				camt053([
					statementOf({
						opens: ['2020-09-10', '900.00'],
						closes: ['2020-09-30', '915.00'],
						rows: [['2020-09-20', '15.00']],
					}),
				]),
			],
			expected: {'2020-06-15': '850.00', '2020-09-15': '900.00', '2020-09-30': '915.00'},
		},
		{
			name: 'CSV file with its own balance',
			files: [rabobankCsv('2020-09-30', '+20,00', '+910,00')],
			expected: {'2020-06-15': '850.00', '2020-09-29': '900.00', '2020-09-30': '910.00'},
		},
		{
			name: 'complete statement after a CSV file with only one of that day’s payments',
			files: [
				rabobankCsv('2020-09-30', '-10,00', '+890,00'),
				camt053([
					statementOf({
						opens: ['2020-09-30', '900.00'],
						closes: ['2020-09-30', '870.00'],
						rows: [
							['2020-09-30', '-10.00'],
							['2020-09-30', '-20.00'],
						],
					}),
				]),
			],
			expected: {'2020-06-15': '850.00', '2020-09-29': '900.00', '2020-09-30': '870.00'},
		},
	])(
		'takes the balance of a $name to the bank’s last day that arrives after the removal, in the chart and as the current one',
		async ({files, expected}) => {
			const {agent, bankAccountId} = await removedInSeptember();

			for (const file of files) await importFile(agent, Buffer.from(file));

			expect(await balancesOn(agent, Object.keys(expected))).toEqual(expected);
			expect(await currentBalanceOf(bankAccountId)).toBe(expected['2020-09-30']);
		},
	);

	it('counts the days before a break back from a statement into it that arrives after the removal, and leaves the days after it', async () => {
		const {agent, sync, remove} = await connectedBank({iban: EXAMPLE_IBAN});
		await sync({...MARCH, booked: '500.00'});
		await sync({...SEPTEMBER, booked: '800.00', available: '780.00'});
		await remove().expect(204);
		const statement = statementOf({
			opens: ['2020-02-20', '500.00'],
			closes: ['2020-04-10', '475.00'],
			rows: [['2020-03-01', '-25.00']],
		});

		await importFile(agent, Buffer.from(camt053([statement])));

		const expected = {
			'2020-02-05': '530.00',
			'2020-02-25': '500.00',
			'2020-03-01': '475.00',
			'2020-04-10': '475.00',
			'2020-06-01': null,
			'2020-09-06': '780.00',
		};
		expect(await balancesOn(agent, Object.keys(expected))).toEqual(expected);
	});

	it.each<{on: string; shown: Record<string, string | null>; entered: Record<string, string>}>([
		{
			on: '2020-09-30',
			shown: {'2020-06-15': '850.00', '2020-09-29': '900.00', '2020-09-30': '870.00'},
			entered: {'2020-06-15': '850.00', '2020-09-29': '900.00', '2020-09-30': '900.00'},
		},
		{
			on: '2020-11-10',
			shown: {'2020-06-15': '850.00', '2020-09-30': '900.00', '2020-10-15': null, '2020-11-10': '870.00'},
			entered: {'2020-06-15': '850.00', '2020-09-30': '900.00', '2020-10-15': '900.00', '2020-11-10': '900.00'},
		},
	])(
		'shows a balance fetched without payments on $on alone, before and after the removal, and the booked one once a balance is entered',
		async ({on, shown, entered}) => {
			const {agent, ownerId, linkAgain} = await removedInSeptember();
			const second = await linkAgain({on, booked: '900.00', available: '870.00', brings: 'only balances'});
			const other = await linkBankTo({id: ownerId, agent}, OTHER_EXAMPLE_IBAN);
			await other.sync({on: '2020-11-12', booked: '0.00'});
			const days = Object.keys(shown);

			expect(await balancesOn(agent, days)).toEqual(shown);
			await second.remove().expect(204);
			expect(await balancesOn(agent, days)).toEqual(shown);
			const {bankConnection} = await storedBankAccount(second.bankAccountId);
			await setBalance(agent, bankConnection.id, second.bankAccountId, '700.00').expect(200);
			expect(await balancesOn(agent, days)).toEqual(entered);
		},
	);

	it('keeps the days before a break and the blank ones inside it when only the balance shown after it is different', async () => {
		const {agent, sync, remove} = await connectedBank();
		await sync({...MARCH, booked: '500.00'});
		await sync({...SEPTEMBER, booked: '520.00', available: '500.00'});
		const days = ['2020-02-05', '2020-03-01', '2020-06-01', '2020-09-06', '2020-09-10'];
		const before = await balancesOn(agent, days);

		await remove().expect(204);

		expect(before).toMatchObject({'2020-03-01': '500.00', '2020-06-01': null, '2020-09-06': '500.00'});
		expect(await balancesOn(agent, days)).toEqual(before);
	});

	it('keeps no balance in another currency than the account’s', async () => {
		const {bankAccountId, sync, remove} = await connectedBank();
		await sync({on: '2020-03-01', available: {amount: '500.00', currency: 'USD'}, brings: 'only balances'});
		await sync({on: '2020-03-03', payments: MARCH.payments});

		await remove().expect(204);

		expect(await periodsOf(bankAccountId)).toEqual([
			{from: '2020-02-03', through: '2020-03-03', shown: null, own: null, holdsCurrent: false},
		]);
	});

	it('shows the stored balance from before the new account’s first day when the removed bank had no payments', async () => {
		const {agent, ownerId, ...first} = await connectedBank({iban: EXAMPLE_IBAN});
		await first.sync({on: '2020-03-01', booked: '500.00'});
		await first.remove().expect(204);
		const second = await linkBankTo({id: ownerId, agent}, EXAMPLE_IBAN);
		await second.sync({...SEPTEMBER, booked: '800.00'});
		const createdAt = new Date('2020-09-10T08:00:00Z');
		await bankingRepositories().accountRows.update(second.bankAccountId, {createdAt});

		expect((await joinOffered(agent)).status).toBe(204);

		expect(await balancesOn(agent, ['2020-03-01', '2020-06-01', '2020-09-10'])).toEqual({
			'2020-03-01': '500.00',
			'2020-06-01': null,
			'2020-09-10': '800.00',
		});
	});

	async function joinedNextToAnotherBank(sync: Sync) {
		const {agent, ownerId, ...first} = await connectedBank({iban: EXAMPLE_IBAN});
		await first.sync({...MARCH, booked: '500.00'});
		await first.sync({on: '2020-07-10', payments: [['2020-07-05', '20.00']], booked: '700.00'});
		await first.remove().expect(204);
		const second = await linkBankTo({id: ownerId, agent}, EXAMPLE_IBAN);
		await second.sync(sync);
		expect((await joinOffered(agent)).status).toBe(204);
		const alone = await trendOf(agent, daysOf('2020-03-01', '2020-03-01'));
		const other = await linkBankTo({id: ownerId, agent}, OTHER_EXAMPLE_IBAN);
		await other.sync({...SEPTEMBER, booked: '100.00'});
		return {agent, alone, bankAccountId: second.bankAccountId};
	}

	it('keeps the balances of the removed bank once joined to one whose payments could not be fetched', async () => {
		const {agent, alone} = await joinedNextToAnotherBank({
			on: '2020-09-10',
			available: '800.00',
			brings: 'only balances',
		});

		expect(alone).toMatchObject([{total: '500.00'}]);
		expect(await balancesOn(agent, ['2020-02-05', '2020-03-01', '2020-08-01', '2020-09-10'])).toEqual({
			'2020-02-05': '530.00',
			'2020-03-01': '580.00',
			'2020-08-01': null,
			'2020-09-10': '900.00',
		});
	});

	it('keeps the balances of the removed bank for the account alone, and out of the total, once joined to one that sends none', async () => {
		const {agent, alone, bankAccountId} = await joinedNextToAnotherBank(SEPTEMBER);

		const on = async (day: string) => {
			const [{total, unknownBalances, accounts}] = await trendOf(agent, daysOf(day, day));
			return [total, unknownBalances, accounts.find(({id}) => id === bankAccountId)?.ownBalance];
		};
		expect(alone).toMatchObject([{total: null, unknownBalances: 0, accounts: [{ownBalance: '500.00'}]}]);
		expect(await on('2020-02-05')).toEqual([null, 0, '530.00']);
		expect(await on('2020-03-01')).toEqual(['80.00', 0, '500.00']);
		expect(await on('2020-04-01')).toEqual(['80.00', 0, null]);
		expect(await on('2020-08-01')).toEqual(['80.00', 0, null]);
		expect(await on('2020-09-10')).toEqual(['100.00', 0, null]);
	});

	it('names no day missing that a bank linked again had synced without a payment', async () => {
		const {agent, ownerId, ...first} = await connectedBank({iban: EXAMPLE_IBAN});
		await first.sync({...MARCH, booked: '500.00'});
		await first.remove().expect(204);
		const second = await linkBankTo({id: ownerId, agent}, EXAMPLE_IBAN);
		for (const on of Array.from({length: 30}, (_, index) => addDays('2020-06-01', index)))
			await second.sync({on, booked: '500.00'});
		await second.sync({...DECEMBER, booked: '1500.00'});

		expect((await joinOffered(agent)).status).toBe(204);

		expect(await missingIn2020(agent, '2020-12-12')).toEqual([
			['2020-03-02', '2020-05-31'],
			['2020-07-01', '2020-12-05'],
		]);
	});

	it('carries the periods over each time the bank is removed, linked again and joined, and names the days missing between them', async () => {
		const {agent, ownerId, second} = await joinedAfterABreak();
		await joinOffered(agent);
		expect(await periodsOf(second.bankAccountId)).toEqual([MARCH_JUST_REMOVED]);
		await second.remove().expect(204);
		expect(await periodsOf(second.bankAccountId)).toEqual([
			MARCH_PERIOD,
			{
				from: '2020-09-06',
				through: '2020-09-10',
				shown: '800.00',
				own: {opening: '800.00', closing: '800.00', kind: 'booked'},
				holdsCurrent: true,
			},
		]);
		const third = await linkBankTo({id: ownerId, agent}, EXAMPLE_IBAN);
		await third.sync({...DECEMBER, booked: '1500.00'});

		await joinOffered(agent);

		expect(await missingIn2020(agent, '2020-12-12')).toEqual([
			['2020-03-02', '2020-09-05'],
			['2020-09-11', '2020-12-05'],
		]);
		expect(
			await balancesOn(agent, [
				'2020-02-05',
				'2020-03-01',
				'2020-06-01',
				'2020-09-06',
				'2020-10-01',
				'2020-12-10',
			]),
		).toEqual({
			'2020-02-05': '530.00',
			'2020-03-01': '500.00',
			'2020-06-01': null,
			'2020-09-06': '800.00',
			'2020-10-01': null,
			'2020-12-10': '1500.00',
		});
	});

	it('names only the break missing when the bank linked again sends no balances and was synced every day before its first complete sync', async () => {
		const {agent, ownerId, ...first} = await connectedBank({iban: EXAMPLE_IBAN});
		await first.sync({...MARCH, booked: '500.00'});
		await first.remove().expect(204);
		const second = await linkBankTo({id: ownerId, agent}, EXAMPLE_IBAN);
		for (const on of Array.from({length: 10}, (_, index) => addDays('2020-09-01', index)))
			await second.sync({on, payments: [[on, '-5.00']], brings: 'an unreadable payment too'});
		await second.sync({on: '2020-09-11', payments: [['2020-09-11', '-5.00']]});

		await joinOffered(agent);

		expect(await missingIn2020(agent, '2020-09-12')).toEqual([['2020-03-02', '2020-08-31']]);
	});

	it.each([
		{name: 'the same period', own: {}, onLastDay: '500.00'},
		{
			name: 'one of an earlier removal',
			own: {...OTHER_BALANCES, removedAt: '2020-01-01T00:00:00.000Z'},
			onLastDay: '500.00',
		},
		{
			name: 'one of a later removal',
			own: {...OTHER_BALANCES, removedAt: '2100-01-01T00:00:00.000Z'},
			onLastDay: '490.00',
		},
	])('gives the periods back when the join to an account that had $name is undone', async ({own, onLastDay}) => {
		const {agent, first, second} = await joinedAfterABreak();
		const {accountRows} = bankingRepositories();
		const [stored] = (await accountRows.findOneByOrFail({id: first.bankAccountId})).removedBankPeriods!;
		await accountRows.update(second.bankAccountId, {removedBankPeriods: [{...stored, ...own}]});
		const [had] = (await periodsOf(second.bankAccountId))!;
		await joinOffered(agent);
		expect(await periodsOf(second.bankAccountId)).toEqual([had, MARCH_JUST_REMOVED]);
		expect(await balancesOn(agent, ['2020-03-01'])).toEqual({'2020-03-01': onLastDay});
		const undo = await undoJoinOf(agent, second.bankAccountId);

		await agent.post(undo).expect(204);
		await agent.post(undo).expect(204);

		expect(await periodsOf(first.bankAccountId)).toEqual([MARCH_JUST_REMOVED]);
		expect(await periodsOf(second.bankAccountId)).toEqual([had]);
	});

	it('refuses to undo a join whose bank was removed since, and keeps every period once', async () => {
		const {agent, second} = await joinedAfterABreak();
		await joinOffered(agent);
		const undo = await undoJoinOf(agent, second.bankAccountId);
		await second.remove().expect(204);
		const kept = await periodsOf(second.bankAccountId);

		await agent.post(undo).expect(410);

		expect(kept).toHaveLength(2);
		expect(await periodsOf(second.bankAccountId)).toEqual(kept);
	});

	it.each([
		{step: 'removing the bank', failsAt: 'DELETE FROM "bank_connections"'},
		{step: 'joining the accounts', failsAt: 'DELETE FROM "bank_accounts"'},
	])('stores no period when $step fails halfway', async ({failsAt}) => {
		const {agent, first, second} = await joinedAfterABreak();
		const {accountRows} = bankingRepositories();
		const read = () => accountRows.find({where: {id: second.bankAccountId}, relations: {bankConnection: true}});
		const before = await read();
		const reached = jest.fn(() => Promise.reject(new Error('Example failure')));
		aroundQuery(failsAt, {before: reached});

		await (failsAt.includes('connections') ? second.remove() : joinOffered(agent));

		expect(reached).toHaveBeenCalledTimes(1);
		expect(await read()).toEqual(before);
		expect(await periodsOf(first.bankAccountId)).toEqual([MARCH_JUST_REMOVED]);
	});

	it('shows balances and missing days next to stored entries that can’t be read', async () => {
		const {agent, second} = await joinedAfterABreak();
		await joinOffered(agent);
		const read = async () => ({
			balances: await balancesOn(agent, ['2020-03-01', '2020-09-06']),
			missing: await missingIn2020(agent, '2020-09-12'),
		});
		const before = await read();
		const {accountRows} = bankingRepositories();
		const {removedBankPeriods} = await accountRows.findOneByOrFail({id: second.bankAccountId});
		const unreadable = {from: 'unknown', through: 7} as never;

		await accountRows.update(second.bankAccountId, {removedBankPeriods: [unreadable, ...removedBankPeriods!]});

		expect(await read()).toEqual(before);
	});
});
