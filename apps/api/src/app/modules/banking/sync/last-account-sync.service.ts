import {Injectable} from '@nestjs/common';
import type {EntityManager} from 'typeorm';

import {APP_TIME_ZONE, dateInTimeZone} from '@core/time/app-time-zone';
import {addDays, earlierDate, laterDate} from '@core/time/days';
import type {Account} from '@modules/account/account.entity';

import {BankAccount} from '../bank-account.entity';
import {BankTransaction} from '../bank-transaction.entity';
import {balanceMoment, countsOnlyBookedPayments, isOfKnownKind, selectPreferredBalance} from '../banking.utils';
import {ownedBankAccountSql} from '../owned-rows-sql';
import {BankAccountBalance} from './bank-account-balance.entity';
import {BankSyncRun} from './bank-sync-run.entity';
import {type RemovedBankPeriod, periodsWithPayments} from './removed-bank-periods';

type PeriodBalance = {amount: string; day: string; type: string; booked: boolean};

export type SyncedPeriod = {from: string; through: string; balances: PeriodBalance[]};

export type ShownBalances = {
	isInOwnCurrency: boolean;
	booked: string | null;
	lastWithPayments: BankAccountBalance | null;
	broughtBy: 'the last sync with payments' | 'a sync without payments' | null;
};

type AccountSync = {through: string; balances: BankAccountBalance[]};

type SyncedAccount = Pick<BankAccount, 'id' | 'currency' | 'currentBalanceType'> & {
	coveredFrom: string | null;
	removedBankPeriods: RemovedBankPeriod[];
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

	// apps/api/docs/totals-and-reports.md, "What a removed bank leaves": the days synced before the latest break, which start after the periods kept from removed banks.
	async findPeriodBefore(
		manager: EntityManager,
		ownerId: Account['id'],
		{id, currency, currentBalanceType, coveredFrom, removedBankPeriods, firstSynced}: SyncedAccount,
		last: AccountSync | null,
	): Promise<SyncedPeriod | null> {
		if (!coveredFrom || !last) return null;
		const {through} = last;
		const keptThrough = periodsWithPayments(removedBankPeriods)
			.filter(({from}) => from < coveredFrom)
			.reduce<string | null>((day, period) => laterDate(day ?? period.through, period.through), null);
		if (keptThrough && through <= keptThrough) return null;
		const first =
			keptThrough === null && firstSynced !== undefined
				? firstSynced
				: await this.findFirstSyncedDay(manager, {ownerId, bankAccountId: id, after: keptThrough});
		const from = earlierDate(first ?? through, through);
		return {from, through, balances: periodBalances(last, {currency, currentBalanceType})};
	}

	async findPeriodsToKeep(
		manager: EntityManager,
		ownerId: Account['id'],
		account: SyncedAccount & {coveredThrough: string | null},
	): Promise<SyncedPeriod[]> {
		const {id: bankAccountId, coveredFrom: from, coveredThrough: through} = account;
		if (!from || !through) return [];
		const beforeFrom = await this.findBefore(manager, {ownerId, bankAccountId, day: from});
		const last = await this.findBefore(manager, {ownerId, bankAccountId, day: addDays(through, 1)});
		const ofKnownKind = beforeFrom && {
			...beforeFrom,
			balances: beforeFrom.balances.filter(
				(balance) => isOfKnownKind(balance) || balance.balanceType === account.currentBalanceType,
			),
		};
		const before = await this.findPeriodBefore(manager, ownerId, withKindOf(ofKnownKind, account), ofKnownKind);
		const balances = last && last.through >= from ? periodBalances(last, withKindOf(last, account)) : [];
		return [...(before ? [before] : []), {from, through, balances}];
	}

	async findShownBalances(
		manager: EntityManager,
		{id: ownerId, timeZone}: Pick<Account, 'id' | 'timeZone'>,
		account: SyncedAccount & {coveredThrough: string | null},
		shownOn: string | undefined,
	): Promise<ShownBalances> {
		const balances = await this.findNewestBalances(manager, ownerId, account.id);
		const complete = account.coveredThrough
			? await this.findBefore(manager, {
					ownerId,
					bankAccountId: account.id,
					day: addDays(account.coveredThrough, 1),
				})
			: null;
		const sent = complete?.balances ?? [];
		const [last] = sent;
		const [newest] = balances;
		const observedOn = balances.map(({observedAt}) => dateInTimeZone(observedAt, timeZone)).at(0);
		const own = observedOn ? periodBalances({through: observedOn, balances}, account, timeZone) : [];
		return {
			isInOwnCurrency: selectPreferredBalance(balances)?.currency === account.currency,
			booked: own.find(({booked, day}) => booked && day === shownOn)?.amount ?? null,
			lastWithPayments:
				selectPreferredBalance(sent.filter(({currency}) => currency === account.currency)) ?? null,
			broughtBy: last && newest ? broughtBy(newest, last) : null,
		};
	}

	private async findNewestBalances(
		manager: EntityManager,
		ownerId: Account['id'],
		bankAccountId: BankAccount['id'],
	): Promise<BankAccountBalance[]> {
		return manager
			.getRepository(BankAccountBalance)
			.createQueryBuilder('brought')
			.where({bankAccountId})
			.andWhere(ownedBankAccountSql(':ownerId', 'brought."bankAccountId"'), {ownerId})
			.andWhere(
				`brought."observedAt" = (
					SELECT MAX(other."observedAt") FROM "bank_account_balances" other WHERE other."bankAccountId" = :bankAccountId
				)`,
				{bankAccountId},
			)
			.getMany();
	}

	private async findFirstSyncedDay(
		manager: EntityManager,
		{ownerId, bankAccountId, after}: Omit<AccountBefore, 'day'> & {after: string | null},
	): Promise<string | null> {
		const row = await manager
			.getRepository(BankAccount)
			.createQueryBuilder('bank_account')
			.select(firstSyncedDaySql('bank_account."id"', ':after::date'), 'day')
			.where('bank_account.id = :bankAccountId', {bankAccountId})
			.andWhere(ownedBankAccountSql(':ownerId', 'bank_account."id"'), {ownerId})
			.setParameter('after', after ?? '-infinity')
			.getRawOne<{day: string | null}>();
		return row?.day ?? null;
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

function broughtBy(newest: BankAccountBalance, last: BankAccountBalance): ShownBalances['broughtBy'] {
	return newest.bankSyncRunId === last.bankSyncRunId ? 'the last sync with payments' : 'a sync without payments';
}

function withKindOf<T extends Pick<BankAccount, 'currency' | 'currentBalanceType'>>(
	sync: AccountSync | null,
	account: T,
): T {
	const own = sync?.balances.filter(({currency}) => currency === account.currency) ?? [];
	return {...account, currentBalanceType: selectPreferredBalance(own)?.balanceType ?? account.currentBalanceType};
}

function periodBalances(
	{through, balances}: AccountSync,
	{currency, currentBalanceType}: Pick<BankAccount, 'currency' | 'currentBalanceType'>,
	timeZone: string = APP_TIME_ZONE,
): PeriodBalance[] {
	const own = balances.filter((balance) => balance.currency === currency);
	const booked = selectPreferredBalance(own.filter(countsOnlyBookedPayments));
	const shown = selectPreferredBalance(own.filter(({balanceType}) => balanceType === currentBalanceType));
	const available = shown && !countsOnlyBookedPayments(shown) ? shown : undefined;
	return [booked, available].flatMap((balance) =>
		balance
			? {
					amount: balance.amount,
					day: balanceDay(balance, through, timeZone),
					type: balance.balanceType,
					booked: countsOnlyBookedPayments(balance),
				}
			: [],
	);
}

// apps/api/docs/totals-and-reports.md, "What a removed bank leaves": a bank synced from its first payment or its first complete sync, whichever is earlier.
export function firstSyncedDaySql(bankAccountId: string, after: string): string {
	return `to_char(LEAST(
		(SELECT MIN(row."bookingDate") FROM "bank_transactions" row
			WHERE row."bankAccountId" = ${bankAccountId} AND row."importId" IS NULL AND row."bookingDate" > ${after}),
		(SELECT first_run."requestedTo" FROM "bank_account_balances" brought
			JOIN "bank_sync_runs" first_run ON first_run."id" = brought."bankSyncRunId"
			WHERE brought."bankAccountId" = ${bankAccountId} AND first_run."requestedTo" > ${after}
				AND ${broughtPaymentsSql('first_run', bankAccountId)}
			ORDER BY brought."observedAt" LIMIT 1)
	), 'YYYY-MM-DD')`;
}

export function lastSyncBroughtPaymentsSql(bankAccountId: string, coveredThrough: string): string {
	return `${lastRunSql(bankAccountId, `(${coveredThrough} + 1)`)} = (
		SELECT newest."bankSyncRunId" FROM "bank_account_balances" newest
		WHERE newest."bankAccountId" = ${bankAccountId} ORDER BY newest."observedAt" DESC LIMIT 1
	)`;
}

function broughtPaymentsSql(run: string, bankAccountId: string): string {
	return `NOT (COALESCE(${run}."failures", '[]'::jsonb) @> jsonb_build_array(
		jsonb_build_object('kind', 'transactions', 'bankAccountId', ${bankAccountId}::text)
	))`;
}

function lastRunSql(bankAccountId: string, day: string): string {
	return `(
		SELECT last_run."id" FROM "bank_account_balances" brought
		JOIN "bank_sync_runs" last_run ON last_run."id" = brought."bankSyncRunId"
		WHERE brought."bankAccountId" = ${bankAccountId} AND last_run."requestedTo" < ${day}
			AND brought."observedAt" < ${day} + 1
			AND ${broughtPaymentsSql('last_run', bankAccountId)}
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
	timeZone: string = APP_TIME_ZONE,
): string {
	const moment = balanceMoment(balanceType);
	if (moment === 'opening') return addDays(earlierDate(referenceDate ?? syncedThrough, syncedThrough), -1);
	const changedOn = lastChangeDateTime && dateInTimeZone(lastChangeDateTime, timeZone);
	const told = moment === 'closing' ? (referenceDate ?? changedOn) : (changedOn ?? referenceDate);
	return earlierDate(told ?? syncedThrough, syncedThrough);
}
