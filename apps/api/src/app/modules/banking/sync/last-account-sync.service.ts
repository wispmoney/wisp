import {Injectable} from '@nestjs/common';
import type {EntityManager} from 'typeorm';

import {APP_TIME_ZONE, dateInAppTimeZone} from '@core/time/app-time-zone';
import {addDays, earlierDate, laterDate} from '@core/time/days';
import type {Account} from '@modules/account/account.entity';

import type {BankAccount} from '../bank-account.entity';
import {BankTransaction} from '../bank-transaction.entity';
import {balanceMoment, countsOnlyBookedPayments, selectPreferredBalance} from '../banking.utils';
import {ownedBankAccountSql} from '../owned-rows-sql';
import {BankAccountBalance} from './bank-account-balance.entity';
import type {BankSyncFailure} from './bank-sync-failure';
import {BankSyncRun} from './bank-sync-run.entity';
import {type PeriodBalance, type RemovedBankPeriod, readRemovedBankPeriods} from './removed-bank-periods';

type AccountSync = {through: string; balances: BankAccountBalance[]};

export type SyncedPeriod = {from: string; through: string; balances: PeriodBalance[]};

export type SyncedAccount = Pick<BankAccount, 'id' | 'currency' | 'currentBalanceType'> & {
	coveredFrom: string | null;
	removedBankPeriods: unknown;
};

type AccountBefore = {ownerId: Account['id']; bankAccountId: BankAccount['id']; day: string};

@Injectable()
export class LastAccountSyncService {
	// apps/api/docs/bank-sync-and-alerts.md, "The last sync of an account": the newest one that brought this account's balance and all its payments, whatever happened to other accounts.
	async findBefore(manager: EntityManager, before: AccountBefore): Promise<AccountSync | null> {
		const {ownerId, bankAccountId, day} = before;
		const failedPayments: Array<Pick<BankSyncFailure, 'kind' | 'bankAccountId'>> = [
			{kind: 'transactions', bankAccountId},
		];
		const run = await manager
			.getRepository(BankSyncRun)
			.createQueryBuilder('run')
			.innerJoin(BankAccountBalance, 'brought', 'brought.bankSyncRunId = run.id')
			.select('run.id', 'id')
			.addSelect(`to_char(run.requestedTo, 'YYYY-MM-DD')`, 'through')
			.where('brought.bankAccountId = :bankAccountId', {bankAccountId})
			.andWhere(ownedBankAccountSql(':ownerId', 'brought."bankAccountId"'), {ownerId})
			.andWhere('run.requestedTo < :day', {day})
			.andWhere('brought.observedAt < :latestFinish', {latestFinish: addDays(day, 1)})
			.andWhere(`NOT (COALESCE(run.failures, '[]'::jsonb) @> :failedPayments::jsonb)`, {
				failedPayments: JSON.stringify(failedPayments),
			})
			.orderBy('brought.observedAt', 'DESC')
			.limit(1)
			.getRawOne<{id: string; through: string}>();
		if (!run) return this.findByPayments(manager, before);
		const balances = await manager
			.getRepository(BankAccountBalance)
			.createQueryBuilder('brought')
			.where({bankAccountId, bankSyncRunId: run.id})
			.andWhere(ownedBankAccountSql(':ownerId', 'brought."bankAccountId"'), {ownerId})
			.getMany();
		return {through: run.through, balances};
	}

	// apps/api/docs/totals-and-reports.md, "What a removed bank leaves": periods kept from removed banks, and after them the last sync before the covered days.
	async findEarlierPeriods(
		manager: EntityManager,
		ownerId: Account['id'],
		{id: bankAccountId, currency, currentBalanceType, coveredFrom, removedBankPeriods}: SyncedAccount,
	): Promise<SyncedPeriod[]> {
		const kept = readRemovedBankPeriods(removedBankPeriods).map(({from, through, balance}) => ({
			from,
			through,
			balances: balance ? [balance] : [],
		}));
		if (!coveredFrom) return kept;
		const sync = await this.findBefore(manager, {ownerId, bankAccountId, day: coveredFrom});
		if (!sync) return kept;
		const {through} = sync;
		const keptThrough = kept
			.filter(({from}) => from < coveredFrom)
			.reduce<string | null>((last, period) => laterDate(last ?? period.through, period.through), null);
		if (keptThrough && through <= keptThrough) return kept;
		const firstPayment = await this.findFirstPayment(manager, {ownerId, bankAccountId, after: keptThrough});
		return [
			...kept,
			{
				from: earlierDate(firstPayment ?? through, through),
				through,
				balances: periodBalances(sync, {currency, currentBalanceType}),
			},
		];
	}

	async findRemovedBankPeriods(
		manager: EntityManager,
		ownerId: Account['id'],
		account: SyncedAccount & {coveredThrough: string | null},
	): Promise<RemovedBankPeriod[]> {
		const {coveredFrom: from, coveredThrough: through} = account;
		const earlier = await this.findEarlierPeriods(manager, ownerId, account);
		const periods = [...earlier];
		if (from && through) {
			const last = await this.findBefore(manager, {
				ownerId,
				bankAccountId: account.id,
				day: addDays(through, 1),
			});
			periods.push({from, through, balances: last && last.through >= from ? periodBalances(last, account) : []});
		}
		return periods.map(({balances, ...days}) => ({...days, balance: balances[0] ?? null}));
	}

	private async findFirstPayment(
		manager: EntityManager,
		{ownerId, bankAccountId, after}: Omit<AccountBefore, 'day'> & {after: string | null},
	): Promise<string | null> {
		const query = manager
			.getRepository(BankTransaction)
			.createQueryBuilder('t')
			.select(`to_char(MIN(t.bookingDate), 'YYYY-MM-DD')`, 'day')
			.where('t.bankAccountId = :bankAccountId', {bankAccountId})
			.andWhere(ownedBankAccountSql(':ownerId', 't."bankAccountId"'), {ownerId})
			.andWhere('t.importId IS NULL');
		if (after) query.andWhere('t.bookingDate > :after', {after});
		return (await query.getRawOne<{day: string | null}>())?.day ?? null;
	}

	private async findByPayments(
		manager: EntityManager,
		{ownerId, bankAccountId, day}: AccountBefore,
	): Promise<AccountSync | null> {
		const row = await manager
			.getRepository(BankTransaction)
			.createQueryBuilder('t')
			.select(`to_char(MAX(t.bookingDate), 'YYYY-MM-DD')`, 'through')
			.where('t.bankAccountId = :bankAccountId', {bankAccountId})
			.andWhere(ownedBankAccountSql(':ownerId', 't."bankAccountId"'), {ownerId})
			.andWhere('t.importId IS NULL')
			.andWhere('t.bookingDate < :dayBefore', {dayBefore: addDays(day, -1)})
			.andWhere('(t.createdAt AT TIME ZONE :timeZone)::date < :day', {timeZone: APP_TIME_ZONE, day})
			.getRawOne<{through: string | null}>();
		return row?.through ? {through: row.through, balances: []} : null;
	}
}

function periodBalances(
	{through, balances}: AccountSync,
	{currency, currentBalanceType}: Pick<BankAccount, 'currency' | 'currentBalanceType'>,
): PeriodBalance[] {
	const own = balances.filter((balance) => balance.currency === currency);
	const booked = selectPreferredBalance(own.filter(countsOnlyBookedPayments));
	const shown = selectPreferredBalance(own.filter(({balanceType}) => balanceType === currentBalanceType));
	const available = shown && !countsOnlyBookedPayments(shown) ? shown : undefined;
	return [booked, available].flatMap((balance) =>
		balance
			? [{amount: balance.amount, day: balanceDay(balance, through), booked: countsOnlyBookedPayments(balance)}]
			: [],
	);
}

// apps/api/docs/bank-sync-and-alerts.md, "The last sync of an account": the last day whose bookings the balance holds, never after the sync that brought it.
export function balanceDay(
	{
		balanceType,
		lastChangeDateTime,
		referenceDate,
	}: Pick<BankAccountBalance, 'balanceType' | 'lastChangeDateTime' | 'referenceDate'>,
	syncedThrough: string,
): string {
	const moment = balanceMoment(balanceType);
	if (moment === 'opening') return addDays(earlierDate(referenceDate ?? syncedThrough, syncedThrough), -1);
	const changedOn = lastChangeDateTime && dateInAppTimeZone(lastChangeDateTime);
	const told = moment === 'closing' ? (referenceDate ?? changedOn) : (changedOn ?? referenceDate);
	return earlierDate(told ?? syncedThrough, syncedThrough);
}
