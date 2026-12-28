import {randomUUID} from 'node:crypto';
import type TestAgent from 'supertest/lib/agent';
import {IsNull, MoreThan, Not} from 'typeorm';

import {dateInAppTimeZone} from '@core/time/app-time-zone';
import {addDays} from '@core/time/days';
import {BANKING_UNATTENDED_HISTORY_DAYS} from '@modules/banking/banking-sync.constants';
import {type BankSyncFailure, UNPARSEABLE_TRANSACTIONS_CODE} from '@modules/banking/sync/bank-sync-failure';
import {INCREMENTAL_OVERLAP_DAYS} from '@modules/banking/sync/sync-coverage';
import {AccountHistoryWriterService} from '@modules/banking/transactions/account-history-writer.service';

import {getApp} from '../setup/e2e.setup';
import {storedBankAccount} from './account-history';
import {bankingRepositories} from './banking-repositories';
import {createOwner, storeBankData} from './owner';

type Balance = {amount: string; from?: string; refersTo?: string; type?: string; currency?: string};

export type Sync = {
	on: string;
	at?: string;
	payments?: Array<[day: string, amount: string, madeOn?: string, name?: string]>;
	pending?: Array<[day: string, amount: string]>;
	balanceAfterLast?: string;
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

const toPayment = (bookingDate: string, amount: string, status: 'BOOK' | 'PDNG', name?: string) => ({
	amount: amount.replace('-', ''),
	currency: 'EUR',
	creditDebitIndicator: amount.startsWith('-') ? ('DBIT' as const) : ('CRDT' as const),
	status,
	bookingDate,
	description: name ?? 'Example Shop',
	counterpartyName: name,
});

const failedPayments = (bankAccountId: string, code = 'provider_failed'): BankSyncFailure[] => [
	{kind: 'transactions', bankAccountId, code, httpStatus: null, retryAfter: false},
];

function fetchOptions(fetchedThrough: string | null, today: string) {
	if (!fetchedThrough) return {strategy: 'longest' as const};
	const dateFrom = addDays(fetchedThrough, -INCREMENTAL_OVERLAP_DAYS);
	const isOld = dateFrom < addDays(today, -BANKING_UNATTENDED_HISTORY_DAYS);
	return {strategy: isOld ? ('longest' as const) : ('default' as const), dateFrom};
}

export async function connectedBank({timeZone = 'Europe/Amsterdam', iban}: {timeZone?: string; iban?: string} = {}) {
	const {id, agent} = await createOwner({signup: {timeZone}});
	return {agent, ownerId: id, ...(await linkBankTo({id, agent}, iban))};
}

export async function linkBankTo({id: ownerId, agent}: {id: string; agent: TestAgent}, iban?: string) {
	const {connectionId, bankAccounts} = await storeBankData(agent, {accounts: [{iban}]});
	const [{id: bankAccountId}] = bankAccounts;
	await bankingRepositories().accountRows.update(bankAccountId, {createdAt: new Date('2020-03-01T08:00:00Z')});

	const failures = {
		'only balances': failedPayments(bankAccountId),
		'an unreadable payment too': failedPayments(bankAccountId, UNPARSEABLE_TRANSACTIONS_CODE),
		'all but another account': failedPayments(randomUUID()),
		'only another account': null,
	};

	// apps/api/docs/e2e-and-seeding.md, "Reusing test setup": the route stores one sync per connection, so these go through the writer a sync uses.
	async function sync(options: Sync) {
		const {on, at = `${on}T12:00:00Z`, payments = [], pending = [], balanceAfterLast} = options;
		const {available, booked, brings} = options;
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
					transactions: [
						...payments.map(([bookingDate, amount, madeOn, name], index) => ({
							...toPayment(bookingDate, amount, 'BOOK', name),
							transactionDate: madeOn,
							...(index === payments.length - 1 &&
								balanceAfterLast && {
									balanceAfterAmount: balanceAfterLast,
									balanceAfterCurrency: 'EUR',
								}),
						})),
						...pending.map(([day, amount]) => toPayment(day, amount, 'PDNG')),
					],
					fetchOptions: fetchOptions(bankAccount.transactionsFetchedThrough, on),
					succeeded: true,
					complete: brings !== 'an unreadable payment too',
					fetchedThrough: on,
				});
			await writer.recordBalances(write, {bankAccount, runId: run.id, balances, observedAt});
		});
		const isAfterRemoval = await bankingRepositories().accountRows.existsBy({
			bankConnection: {accountId: ownerId},
			removedBankPeriods: Not(IsNull()),
		});
		if (isAfterRemoval) return;
		await bankingRepositories().transactionRows.update(
			{bankAccountId, createdAt: MoreThan(observedAt)},
			{createdAt: observedAt},
		);
	}
	const remove = () => agent.delete(`/bank-connections/${connectionId}`).send({keepAccounts: true});
	return {bankAccountId, sync, remove};
}
