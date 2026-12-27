import type {BankBalanceTrend} from '@wisp/contracts';

import type {BankSyncRun} from '@modules/banking/sync/bank-sync-run.entity';
import {AccountHistoryWriterService} from '@modules/banking/transactions/account-history-writer.service';

import {getApp} from '../../setup/e2e.setup';
import {storedBankAccount} from '../../utils/account-history';
import {bankRow} from '../../utils/bank-rows';
import {bankingRepositories} from '../../utils/banking-repositories';
import {createOwner} from '../../utils/owner';
import {BALANCE_TREND} from '../../utils/report-utils';

type Sync = {
	at: string;
	status?: BankSyncRun['status'];
	balance?: string;
	fetched?: {from: string; amount: string; on: string};
};

const RENEWED_FROM = '2020-06-01';
const RENEWED = {at: '2020-06-10', fetched: {from: RENEWED_FROM, amount: '20.00', on: '2020-06-05'}};
const DAYS = ['2020-02-05', '2020-02-10', '2020-03-01', '2020-03-02', '2020-05-31', '2020-06-01', '2020-06-05'];

describe('Balances from before a bank connection was renewed', () => {
	async function connectedUntilMarch() {
		const {
			id: ownerId,
			agent,
			bankData,
		} = await createOwner({
			bankData: [
				{
					syncedAt: '2020-03-01T12:00:00Z',
					accounts: [
						{
							balance: '500.00',
							syncCoveredFrom: '2020-01-01',
							syncCoveredThrough: '2020-03-01',
							transactions: [bankRow('2020-02-02', '-5.00'), bankRow('2020-02-10', '-30.00')],
						},
					],
				},
			],
		});
		const [{id: bankAccountId}] = bankData[0].bankAccounts;

		// apps/api/docs/e2e-and-seeding.md, "Reusing test setup": the route stores one sync per connection, so later ones go through the writer a sync uses.
		async function sync({at, status = 'SUCCEEDED', balance, fetched}: Sync) {
			const bankAccount = await storedBankAccount(bankAccountId);
			const {bankConnection: connection} = bankAccount;
			const observedAt = new Date(`${at}T12:00:00Z`);
			const run = await bankingRepositories().syncRuns.save({
				bankConnection: {id: connection.id},
				status,
				startedAt: observedAt,
				finishedAt: observedAt,
			});
			const writer = getApp().get(AccountHistoryWriterService);
			await writer.write(ownerId, {syncedConnectionIds: [connection.id]}, async (write) => {
				if (fetched)
					await writer.recordBankFetch(write, {
						bankAccount,
						connection,
						transactions: [
							{
								amount: fetched.amount,
								currency: 'EUR',
								creditDebitIndicator: 'CRDT',
								status: 'BOOK',
								bookingDate: fetched.on,
								description: 'Example Shop',
							},
						],
						fetchOptions: {strategy: 'default', dateFrom: fetched.from},
						succeeded: true,
						complete: true,
						fetchedThrough: at,
					});
				if (balance)
					await writer.recordBalances(write, {
						bankAccount,
						runId: run.id,
						balances: [{balanceType: 'ITAV', amount: balance, currency: 'EUR'}],
						observedAt,
					});
			});
		}

		async function balances() {
			const periods: BankBalanceTrend['periods'] = [];
			for (const [from, to] of [
				['2020-02-01', '2020-04-30'],
				['2020-05-01', '2020-06-10'],
			]) {
				const {body} = await agent
					.get(BALANCE_TREND)
					.query({interval: 'day', from, to, asOf: '2026-10-18'})
					.expect(200);
				periods.push(...(body as BankBalanceTrend).periods);
			}
			return DAYS.map((day) => periods.find(({end}) => end === day)?.total);
		}
		return {bankAccountId, sync, balances};
	}

	const AGREEING = ['530.00', '500.00', '500.00', '500.00', '500.00', '500.00', '520.00'];
	const FROM_BOOKED = ['530.00', '500.00', '500.00', null, null, '780.00', '800.00'];
	const UNCHECKED = [null, null, null, null, null, '500.00', '520.00'];

	it.each([
		{name: 'agree with the bank’s last balance before it', balance: '520.00', expected: AGREEING},
		{
			name: 'do not agree with it',
			balance: '800.00',
			expected: FROM_BOOKED,
		},
	])('hides only the days nobody covered, and only when the balances $name', async ({balance, expected}) => {
		const {sync, balances} = await connectedUntilMarch();

		await sync({...RENEWED, balance});

		expect(await balances()).toEqual(expected);
	});

	it.each([
		{name: 'nothing missing and a pending payment', available: '480.00', now: '520.00', expected: AGREEING},
		{name: 'payments missing and a pending payment', available: '480.00', now: '800.00', expected: FROM_BOOKED},
		{
			name: 'nothing missing and an overdraft',
			available: '1500.00',
			now: '1520.00',
			expected: AGREEING.map((amount) => `${Number(amount) + 1000}.00`),
		},
	])(
		'starts again only from the booked balance the bank also sent, with $name',
		async ({available, now, expected}) => {
			const {bankAccountId, sync, balances} = await connectedUntilMarch();
			const {balanceRows} = bankingRepositories();
			const {id: _id, ...sent} = await balanceRows.findOneByOrFail({bankAccountId});
			await balanceRows.save({...sent, balanceType: 'CLBD'});
			await balanceRows.update({bankAccountId, balanceType: 'ITAV'}, {amount: available});

			await sync({...RENEWED, balance: now});

			expect(await balances()).toEqual(expected);
		},
	);

	it('checks against the last sync that brought both balance and payments', async () => {
		const {sync, balances} = await connectedUntilMarch();
		await sync({at: '2020-04-01', status: 'PARTIAL', balance: '777.00'});

		await sync({...RENEWED, balance: '520.00'});

		expect(await balances()).toEqual(AGREEING);
	});

	it.each<{name: string; change: (bankAccountId: string) => Promise<unknown>}>([
		{
			name: 'none',
			change: (bankAccountId) => bankingRepositories().balanceRows.delete({bankAccountId, amount: '500.00'}),
		},
		{
			name: 'one of another kind',
			change: (bankAccountId) =>
				bankingRepositories().balanceRows.update({bankAccountId, amount: '500.00'}, {balanceType: 'XPCD'}),
		},
		{
			name: 'one in another currency',
			change: (bankAccountId) =>
				bankingRepositories().balanceRows.update({bankAccountId, amount: '500.00'}, {currency: 'USD'}),
		},
	])('has no balance before the break when the bank’s last sync before it stored $name', async ({change}) => {
		const {bankAccountId, sync, balances} = await connectedUntilMarch();
		await sync({...RENEWED, balance: '520.00'});

		await change(bankAccountId);

		expect(await balances()).toEqual(UNCHECKED);
	});

	it('has no balance before the break when the last successful sync before it brought no balance', async () => {
		const {sync, balances} = await connectedUntilMarch();
		await sync({at: '2020-04-01'});

		await sync({...RENEWED, balance: '520.00'});

		expect(await balances()).toEqual(UNCHECKED);
	});
});
