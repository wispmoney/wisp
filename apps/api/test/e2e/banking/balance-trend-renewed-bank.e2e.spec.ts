import type {BankBalanceTrend} from '@wisp/contracts';
import {randomUUID} from 'node:crypto';
import {MoreThan} from 'typeorm';

import {dateInAppTimeZone} from '@core/time/app-time-zone';
import {addDays} from '@core/time/days';
import {BANKING_UNATTENDED_HISTORY_DAYS} from '@modules/banking/banking-sync.constants';
import {type BankSyncFailure, UNPARSEABLE_TRANSACTIONS_CODE} from '@modules/banking/sync/bank-sync-failure';
import {INCREMENTAL_OVERLAP_DAYS} from '@modules/banking/sync/sync-coverage';
import {AccountHistoryWriterService} from '@modules/banking/transactions/account-history-writer.service';

import {getApp} from '../../setup/e2e.setup';
import {storedBankAccount} from '../../utils/account-history';
import {bankingRepositories} from '../../utils/banking-repositories';
import {createOwner} from '../../utils/owner';
import {BALANCE_TREND} from '../../utils/report-utils';

type Balance = {amount: string; from?: string; refersTo?: string; type?: string; currency?: string};

type Sync = {
	on: string;
	at?: string;
	payments?: Array<[day: string, amount: string, madeOn?: string]>;
	available?: string | Balance;
	booked?: string | Balance;
	brings?: 'only balances' | 'an unreadable payment too' | 'all but another account' | 'only another account';
};

const AVAILABLE = 'ITAV';
const BOOKED = 'CLBD';

const toBalance = (balance: string | Balance, balanceType: string) => {
	const {
		amount,
		from,
		refersTo,
		type = balanceType,
		currency = 'EUR',
	} = typeof balance === 'string' ? {amount: balance} : balance;
	return {
		balanceType: type,
		amount,
		currency,
		lastChangeDateTime: from && `${from}T12:00:00Z`,
		referenceDate: refersTo,
	};
};

const failedPayments = (bankAccountId: string, code = 'provider_failed'): BankSyncFailure[] => [
	{kind: 'transactions', bankAccountId, code, httpStatus: null, retryAfter: false},
];

function fetchOptions(fetchedThrough: string | null, today: string) {
	if (!fetchedThrough) return {strategy: 'longest' as const};
	const dateFrom = addDays(fetchedThrough, -INCREMENTAL_OVERLAP_DAYS);
	const isOld = dateFrom < addDays(today, -BANKING_UNATTENDED_HISTORY_DAYS);
	return {strategy: isOld ? ('longest' as const) : ('default' as const), dateFrom};
}

describe('Balances from before a bank connection was renewed', () => {
	async function connectedBank(timeZone: string) {
		const {
			id: ownerId,
			agent,
			bankData,
		} = await createOwner({
			bankData: [{accounts: [{}]}],
			signup: {timeZone},
		});
		const [{id: bankAccountId}] = bankData[0].bankAccounts;
		await bankingRepositories().accountRows.update(bankAccountId, {createdAt: new Date('2020-03-01T08:00:00Z')});

		const failures = {
			'only balances': failedPayments(bankAccountId),
			'an unreadable payment too': failedPayments(bankAccountId, UNPARSEABLE_TRANSACTIONS_CODE),
			'all but another account': failedPayments(randomUUID()),
			'only another account': null,
		};

		// apps/api/docs/e2e-and-seeding.md, "Reusing test setup": the route stores one sync per connection, so these go through the writer a sync uses.
		async function sync({on, at = `${on}T12:00:00Z`, payments = [], available, booked, brings}: Sync) {
			const bankAccount = await storedBankAccount(bankAccountId);
			const {bankConnection: connection} = bankAccount;
			const observedAt = new Date(at);
			const run = await bankingRepositories().syncRuns.save({
				bankConnection: {id: connection.id},
				status: brings && failures[brings] ? 'PARTIAL' : 'SUCCEEDED',
				failures: brings ? failures[brings] : null,
				requestedTo: dateInAppTimeZone(observedAt),
				startedAt: observedAt,
				finishedAt: observedAt,
			});
			if (brings === 'only another account') return;
			const writer = getApp().get(AccountHistoryWriterService);
			const balances = [
				...(available ? [toBalance(available, AVAILABLE)] : []),
				...(booked ? [toBalance(booked, BOOKED)] : []),
			];
			await writer.write(ownerId, {syncedConnectionIds: [connection.id]}, async (write) => {
				if (brings !== 'only balances')
					await writer.recordBankFetch(write, {
						bankAccount,
						connection,
						transactions: payments.map(([bookingDate, amount, madeOn]) => ({
							amount: amount.replace('-', ''),
							currency: 'EUR',
							creditDebitIndicator: amount.startsWith('-') ? 'DBIT' : 'CRDT',
							status: 'BOOK',
							bookingDate,
							transactionDate: madeOn,
							description: 'Example Shop',
						})),
						fetchOptions: fetchOptions(bankAccount.transactionsFetchedThrough, on),
						succeeded: true,
						complete: brings !== 'an unreadable payment too',
						fetchedThrough: on,
					});
				await writer.recordBalances(write, {bankAccount, runId: run.id, balances, observedAt});
			});
			await bankingRepositories().transactionRows.update(
				{bankAccountId, createdAt: MoreThan(observedAt)},
				{createdAt: observedAt},
			);
		}

		async function balanceOn(day: string) {
			const {body} = await agent
				.get(BALANCE_TREND)
				.query({interval: 'day', from: day, to: day, asOf: '2026-10-18'})
				.expect(200);
			return (body as BankBalanceTrend).periods[0].total;
		}
		return {sync, balanceOn};
	}

	const MARCH = {
		on: '2020-03-01',
		payments: [
			['2020-02-02', '-5.00'],
			['2020-02-10', '-30.00'],
		],
	} satisfies Sync;
	const SEPTEMBER = {on: '2020-09-10', payments: [['2020-09-05', '20.00']]} satisfies Sync;

	const UNTIL_MARCH = {'2020-02-05': '530.00', '2020-02-10': '500.00', '2020-03-01': '500.00'};
	const NOTHING_UNTIL_MARCH = {'2020-02-05': null, '2020-02-10': null, '2020-03-01': null};
	const DURING_THE_BREAK = {'2020-03-02': null, '2020-06-01': null, '2020-09-04': null, '2020-09-05': null};
	const NO_BREAK = {...UNTIL_MARCH, '2020-03-02': '500.00', '2020-09-04': '500.00', '2020-09-05': '520.00'};

	it.each<{name: string; timeZone?: string; syncs: Sync[]; expected: Record<string, string | null>}>([
		{
			name: 'nothing is missing',
			syncs: [
				{...MARCH, available: '500.00'},
				{...SEPTEMBER, available: '520.00'},
			],
			expected: {...NO_BREAK, '2020-09-06': '520.00'},
		},
		{
			name: 'payments are missing, and the first new one is from the day before the first covered day',
			syncs: [
				{...MARCH, available: '500.00'},
				{...SEPTEMBER, available: '800.00'},
			],
			expected: {...UNTIL_MARCH, ...DURING_THE_BREAK, '2020-09-06': '800.00'},
		},
		{
			name: 'payments are missing, and there is a new one on the first covered day too',
			syncs: [
				{...MARCH, available: '500.00'},
				{...SEPTEMBER, payments: [...SEPTEMBER.payments, ['2020-09-06', '10.00']], available: '800.00'},
			],
			expected: {...UNTIL_MARCH, ...DURING_THE_BREAK, '2020-09-06': '800.00'},
		},
		{
			name: 'payments are missing, and there is a new one after the first covered day too',
			syncs: [
				{...MARCH, available: '500.00'},
				{...SEPTEMBER, payments: [...SEPTEMBER.payments, ['2020-09-08', '10.00']], available: '800.00'},
			],
			expected: {...UNTIL_MARCH, ...DURING_THE_BREAK, '2020-09-06': '790.00', '2020-09-08': '800.00'},
		},
		{
			name: 'nothing is missing, and the new sync brought no payment',
			syncs: [
				{...MARCH, available: '500.00'},
				{on: '2020-09-10', available: '500.00'},
			],
			expected: {...UNTIL_MARCH, '2020-03-02': '500.00', '2020-09-09': '500.00', '2020-09-10': '500.00'},
		},
		{
			name: 'payments are missing, and the new sync brought no payment',
			syncs: [
				{...MARCH, available: '500.00'},
				{on: '2020-09-10', available: '800.00'},
			],
			expected: {...UNTIL_MARCH, ...DURING_THE_BREAK, '2020-09-09': null, '2020-09-10': '800.00'},
		},
		{
			name: 'payments are missing, and the account had none before the break',
			syncs: [
				{on: '2020-03-01', available: '500.00'},
				{...SEPTEMBER, available: '800.00'},
			],
			expected: {'2020-03-01': '500.00', ...DURING_THE_BREAK, '2020-09-06': '800.00'},
		},
		{
			name: 'payments are missing, and a day later the next sync asked for a week',
			syncs: [
				{...MARCH, available: '500.00'},
				{...SEPTEMBER, available: '800.00'},
				{on: '2020-09-11', payments: SEPTEMBER.payments, available: '800.00'},
			],
			expected: {...UNTIL_MARCH, '2020-09-02': null, '2020-09-03': '780.00', '2020-09-05': '800.00'},
		},
		{
			name: 'payments are missing, and the new sync dropped an unreadable payment, so the next one covers a week',
			syncs: [
				{...MARCH, available: '500.00'},
				{
					on: '2020-09-10',
					payments: [['2020-08-20', '30.00'], ...SEPTEMBER.payments],
					available: '800.00',
					brings: 'an unreadable payment too',
				},
				{on: '2020-09-11', payments: SEPTEMBER.payments, available: '800.00'},
			],
			expected: {
				...UNTIL_MARCH,
				'2020-03-02': null,
				'2020-08-20': null,
				'2020-09-02': null,
				'2020-09-03': '780.00',
			},
		},
		{
			name: 'a sync dropped an unreadable payment, and the next one asked for a week',
			syncs: [
				{...MARCH, available: '500.00'},
				{
					on: '2020-04-20',
					payments: [['2020-04-12', '-7.00']],
					available: '493.00',
					brings: 'an unreadable payment too',
				},
				{on: '2020-04-21', payments: [['2020-04-13', '20.00']], available: '800.00'},
			],
			expected: {...UNTIL_MARCH, '2020-03-02': null, '2020-04-12': null, '2020-04-13': '800.00'},
		},
		{
			name: 'the last sync before it brought only balances',
			syncs: [
				{...MARCH, available: '500.00'},
				{on: '2020-04-01', available: '777.00', brings: 'only balances'},
				{...SEPTEMBER, available: '520.00'},
			],
			expected: {...NO_BREAK, '2020-09-06': '520.00'},
		},
		{
			name: 'the last sync before it brought no balance, and nothing is missing since the last balance',
			syncs: [
				{...MARCH, available: '500.00'},
				{on: '2020-04-01', payments: [['2020-03-30', '-10.00']]},
				{...SEPTEMBER, available: '510.00'},
			],
			expected: {...UNTIL_MARCH, '2020-03-02': '500.00', '2020-03-30': '490.00', '2020-09-05': '510.00'},
		},
		{
			name: 'no sync before it brought a balance',
			syncs: [MARCH, {...SEPTEMBER, available: '800.00'}],
			expected: {...NOTHING_UNTIL_MARCH, ...DURING_THE_BREAK, '2020-09-06': '800.00'},
		},
		{
			name: 'payments are missing, and the owner in London renewed when the covered days had a new date already',
			timeZone: 'Europe/London',
			syncs: [
				{...MARCH, available: '500.00'},
				{on: '2020-09-10', at: '2020-09-09T22:30:00Z', available: '800.00'},
			],
			expected: {...UNTIL_MARCH, ...DURING_THE_BREAK, '2020-09-08': null, '2020-09-10': '800.00'},
		},
		{
			name: 'payments are missing, and another account of the bank kept syncing',
			syncs: [
				{...MARCH, available: '500.00'},
				{on: '2020-09-05', brings: 'only another account'},
				{...SEPTEMBER, available: '800.00'},
			],
			expected: {...UNTIL_MARCH, ...DURING_THE_BREAK, '2020-09-06': '800.00'},
		},
		{
			name: 'payments are missing, and another account of the bank failed in the last sync before',
			syncs: [
				{...MARCH, available: '500.00', brings: 'all but another account'},
				{...SEPTEMBER, available: '800.00'},
			],
			expected: {...UNTIL_MARCH, ...DURING_THE_BREAK, '2020-09-06': '800.00'},
		},
		{
			name: 'a new account has no break, and its first sync dropped an unreadable payment',
			syncs: [
				{
					on: '2020-09-01',
					payments: [
						['2020-08-10', '-30.00'],
						['2020-08-28', '20.00'],
					],
					available: '520.00',
					brings: 'an unreadable payment too',
				},
				{on: '2020-09-02', payments: [['2020-08-28', '20.00']], available: '520.00'},
			],
			expected: {'2020-08-09': '530.00', '2020-08-10': '500.00', '2020-08-24': '500.00', '2020-08-28': '520.00'},
		},
		...[
			{told: 'only by its reference date', booked: {amount: '500.00', refersTo: '2020-03-01'}},
			{
				told: 'by its reference date, and the bank worked it out a day later',
				booked: {amount: '500.00', refersTo: '2020-03-01', from: '2020-03-02'},
			},
		].map(({told, booked}) => ({
			name: `payments are missing, and the day of the closing booked balance is told ${told}`,
			syncs: [
				{on: '2020-03-02', payments: [...MARCH.payments, ['2020-03-02', '-20.00']], booked} satisfies Sync,
				{...SEPTEMBER, available: '800.00'},
			],
			expected: {...UNTIL_MARCH, '2020-03-02': '480.00', '2020-03-03': null, '2020-09-06': '800.00'},
		})),
		...[
			{kind: 'interim', march: {amount: '500.00', from: '2020-03-01', type: 'ITBD'}},
			{kind: 'opening', march: {amount: '500.00', refersTo: '2020-03-02', type: 'OPBD'}},
			{kind: 'previous closing', march: {amount: '500.00', refersTo: '2020-03-01', type: 'PRCD'}},
		].map(({kind, march}) => ({
			name: `payments are missing, and a payment was made on the day of the ${kind} booked balance but booked after it`,
			syncs: [
				{
					on: '2020-03-02',
					payments: [...MARCH.payments, ['2020-03-02', '-20.00', '2020-03-01']],
					booked: march,
				} satisfies Sync,
				{...SEPTEMBER, booked: {amount: '800.00', type: march.type}},
			],
			expected: {...UNTIL_MARCH, '2020-03-02': '480.00', '2020-03-03': null, '2020-09-06': '800.00'},
		})),
		{
			name: 'the last balance before it is of another kind',
			syncs: [
				{...MARCH, available: {amount: '500.00', type: 'XPCD'}},
				{...SEPTEMBER, available: '520.00'},
			],
			expected: {...NOTHING_UNTIL_MARCH, ...DURING_THE_BREAK, '2020-09-06': '520.00'},
		},
		{
			name: 'the last balance before it is in another currency',
			syncs: [
				{...MARCH, available: {amount: '500.00', currency: 'USD'}},
				{...SEPTEMBER, available: '520.00'},
			],
			expected: {...NOTHING_UNTIL_MARCH, ...DURING_THE_BREAK, '2020-09-06': '520.00'},
		},
		{
			name: 'nothing is missing, and the available balance had a pending payment',
			syncs: [
				{...MARCH, available: '480.00', booked: '500.00'},
				{...SEPTEMBER, available: '520.00'},
			],
			expected: {...NO_BREAK, '2020-09-06': '520.00'},
		},
		{
			name: 'payments are missing, and the available balance had a pending payment',
			syncs: [
				{...MARCH, available: '480.00', booked: '500.00'},
				{...SEPTEMBER, available: '800.00'},
			],
			expected: {...UNTIL_MARCH, ...DURING_THE_BREAK, '2020-09-06': '800.00'},
		},
		{
			name: 'nothing is missing, and the available balances have an overdraft of 1000.00',
			syncs: [
				{...MARCH, available: '1500.00', booked: '500.00'},
				{...SEPTEMBER, available: '1520.00'},
			],
			expected: {
				'2020-02-05': '1530.00',
				'2020-03-01': '1500.00',
				'2020-06-01': '1500.00',
				'2020-09-05': '1520.00',
			},
		},
		{
			name: 'payments are missing, and the available balance is a day newer than the booked one',
			syncs: [
				{
					on: '2020-03-02',
					payments: [...MARCH.payments, ['2020-03-02', '-20.00']],
					available: {amount: '480.00', from: '2020-03-02'},
					booked: {amount: '500.00', from: '2020-03-01'},
				},
				{...SEPTEMBER, available: '800.00'},
			],
			expected: {...UNTIL_MARCH, '2020-03-02': '480.00', '2020-03-03': null, '2020-09-06': '800.00'},
		},
		{
			name: 'nothing is missing, and the booked balance is a day newer than the available one with its overdraft',
			syncs: [
				{
					on: '2020-03-02',
					payments: [...MARCH.payments, ['2020-03-02', '-20.00']],
					available: {amount: '1500.00', from: '2020-03-01'},
					booked: {amount: '480.00', from: '2020-03-02'},
				},
				{...SEPTEMBER, available: '1500.00'},
			],
			expected: {
				'2020-03-01': '1500.00',
				'2020-03-02': '1480.00',
				'2020-06-01': '1480.00',
				'2020-09-05': '1500.00',
			},
		},
	])(
		'shows on each day what the syncs prove, when $name',
		async ({timeZone = 'Europe/Amsterdam', syncs, expected}) => {
			const {sync, balanceOn} = await connectedBank(timeZone);
			for (const each of syncs) await sync(each);

			const found: Record<string, string | null> = {};
			for (const day of Object.keys(expected)) found[day] = await balanceOn(day);

			expect(found).toEqual(expected);
		},
	);
});
