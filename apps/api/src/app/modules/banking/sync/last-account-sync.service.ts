import {Injectable} from '@nestjs/common';
import type {EntityManager} from 'typeorm';

import {APP_TIME_ZONE, dateInAppTimeZone} from '@core/time/app-time-zone';
import {addDays, earlierDate, laterDate} from '@core/time/days';
import type {Account} from '@modules/account/account.entity';

import {BankAccount} from '../bank-account.entity';
import {BankTransaction} from '../bank-transaction.entity';
import {balanceMoment, countsOnlyBookedPayments, selectPreferredBalance} from '../banking.utils';
import {ownedBankAccountSql} from '../owned-rows-sql';
import {BankAccountBalance} from './bank-account-balance.entity';
import {BankSyncRun} from './bank-sync-run.entity';
import {type PeriodBalance, type RemovedBankPeriod, readRemovedBankPeriods} from './removed-bank-periods';

type AccountSync = {through: string; balances: BankAccountBalance[]};

type PeriodDays = {from: string; through: string};

export type SyncedPeriod = PeriodDays & {balances: PeriodBalance[]};

export type SyncedAccount = Pick<BankAccount, 'id' | 'currency' | 'currentBalanceType'> & {
	coveredFrom: string | null;
	removedBankPeriods: unknown;
	firstSynced?: string | null;
};

type AccountBefore = {ownerId: Account['id']; bankAccountId: BankAccount['id']; day: string};

@Injectable()
export class LastAccountSyncService {
	// apps/api/docs/bank-sync-and-alerts.md, "The last sync of an account": the newest one that brought this account's balance and all its payments, whatever happened to other accounts.
	async findBefore(manager: EntityManager, before: AccountBefore): Promise<AccountSync | null> {
		const {ownerId, bankAccountId, day} = before;
		const run = await manager
			.getRepository(BankSyncRun)
			.createQueryBuilder('run')
			.select('run.id', 'id')
			.addSelect(`to_char(run.requestedTo, 'YYYY-MM-DD')`, 'through')
			.where(`run.id = ${lastRunSql(':bankAccountId::uuid', ':day::date')}`, {bankAccountId, day})
			.andWhere(ownedBankAccountSql(':ownerId', ':bankAccountId::uuid'), {ownerId})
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
		{id: bankAccountId, currency, currentBalanceType, coveredFrom, removedBankPeriods, firstSynced}: SyncedAccount,
	): Promise<SyncedPeriod[]> {
		const kept = readRemovedBankPeriods(removedBankPeriods).map(({from, through, balance}) => ({
			from,
			through,
			balances: balance ? [balance] : [],
		}));
		if (!coveredFrom) return kept;
		const sync = await this.findBefore(manager, {ownerId, bankAccountId, day: coveredFrom});
		if (!sync) return kept;
		const days = await this.findDaysAfterKept(manager, ownerId, {
			bankAccountId,
			coveredFrom,
			kept,
			through: sync.through,
			firstSynced,
		});
		return days ? [...kept, {...days, balances: periodBalances(sync, {currency, currentBalanceType})}] : kept;
	}

	// apps/api/docs/totals-and-reports.md, "Data coverage": the same periods, with the last synced day data coverage counts.
	async findEarlierDays(
		manager: EntityManager,
		ownerId: Account['id'],
		{id: bankAccountId, coveredFrom, removedBankPeriods}: Omit<SyncedAccount, 'currency' | 'currentBalanceType'>,
		lastSyncedBefore: string | null,
	): Promise<PeriodDays[]> {
		const kept = readRemovedBankPeriods(removedBankPeriods).map(({from, through}) => ({from, through}));
		if (!coveredFrom || !lastSyncedBefore) return kept;
		const days = await this.findDaysAfterKept(manager, ownerId, {
			bankAccountId,
			coveredFrom,
			kept,
			through: lastSyncedBefore,
		});
		return days ? [...kept, days] : kept;
	}

	private async findDaysAfterKept(
		manager: EntityManager,
		ownerId: Account['id'],
		{
			bankAccountId,
			coveredFrom,
			kept,
			through,
			firstSynced,
		}: {
			bankAccountId: BankAccount['id'];
			coveredFrom: string;
			kept: readonly PeriodDays[];
			through: string;
			firstSynced?: string | null;
		},
	): Promise<PeriodDays | null> {
		const keptThrough = kept
			.filter(({from}) => from < coveredFrom)
			.reduce<string | null>((last, period) => laterDate(last ?? period.through, period.through), null);
		if (keptThrough && through <= keptThrough) return null;
		const firstPayment =
			keptThrough === null && firstSynced !== undefined
				? firstSynced
				: await this.findFirstPayment(manager, {ownerId, bankAccountId, after: keptThrough});
		return {from: earlierDate(firstPayment ?? through, through), through};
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

	async findLastDaysBeforeCoverage(manager: EntityManager, ownerId: Account['id']): Promise<Map<string, string>> {
		const [account, day] = ['bank_account."id"', 'bank_account."syncCoveredFrom"'];
		const rows = await manager
			.getRepository(BankAccount)
			.createQueryBuilder('bank_account')
			.leftJoin(BankSyncRun, 'run', `run.id = ${lastRunSql(account, day)}`)
			.select('bank_account.id', 'id')
			.addSelect(
				`to_char(CASE WHEN run.id IS NOT NULL THEN run.requestedTo ELSE (
					SELECT MAX(row."bookingDate") FROM "bank_transactions" row
					WHERE row."bankAccountId" = ${account} AND row."importId" IS NULL AND row."bookingDate" < ${day}
						AND (row."createdAt" AT TIME ZONE :timeZone)::date < ${day}
				) END, 'YYYY-MM-DD')`,
				'through',
			)
			.where(ownedBankAccountSql(':ownerId', account), {ownerId})
			.andWhere('bank_account.syncCoveredFrom IS NOT NULL')
			.setParameter('timeZone', APP_TIME_ZONE)
			.getRawMany<{id: string; through: string | null}>();
		return new Map(rows.flatMap(({id, through}) => (through ? [[id, through]] : [])));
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

function lastRunSql(bankAccountId: string, day: string): string {
	return `(
		SELECT last_run."id" FROM "bank_account_balances" brought
		JOIN "bank_sync_runs" last_run ON last_run."id" = brought."bankSyncRunId"
		WHERE brought."bankAccountId" = ${bankAccountId} AND last_run."requestedTo" < ${day}
			AND brought."observedAt" < ${day} + 1
			AND NOT (COALESCE(last_run."failures", '[]'::jsonb) @> jsonb_build_array(
				jsonb_build_object('kind', 'transactions', 'bankAccountId', ${bankAccountId}::text)
			))
		ORDER BY brought."observedAt" DESC LIMIT 1
	)`;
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
