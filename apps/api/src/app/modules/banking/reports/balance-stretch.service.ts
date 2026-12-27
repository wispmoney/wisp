import {Injectable} from '@nestjs/common';
import type {EntityManager} from 'typeorm';

import {dateInTimeZone} from '@core/time/app-time-zone';
import {earlierDate} from '@core/time/days';
import type {Account} from '@modules/account/account.entity';

import {BankAccount} from '../bank-account.entity';
import {BankTransaction} from '../bank-transaction.entity';
import {BANK_CONNECTION_PROVIDERS} from '../banking-sync.constants';
import {formatUnits, toUnits} from '../connections/file-account-balance';
import {ownedBankAccountSql} from '../owned-rows-sql';
import {LastAccountSyncService, firstSyncedDaySql} from '../sync/last-account-sync.service';
import {
	type PeriodBalance,
	type RemovedBankPeriod,
	type SyncedPeriod,
	readRemovedBankPeriods,
	syncedPeriodsOf,
} from '../sync/removed-bank-periods';
import {type CoveredPeriod, ImportedRowRecordsRegistry} from '../transactions/imported-row-records';
import {type CurrentBalance, type DayBalance, joinCoveredDays} from './balances-across-gaps';
import {type AccountHistory, type RemovedBank, accountStretches} from './removed-bank-balances';

type BalanceOwner = Pick<Account, 'id' | 'timeZone'>;

type AccountStretch = {bankAccountId: BankAccount['id']; through: string; amount: string | null};

type FirstDay = {bankAccountId: BankAccount['id']; day: string};

type ReportedAccount = Pick<
	BankAccount,
	'id' | 'currency' | 'currentBalanceAmount' | 'currentBalanceType' | 'statedBalanceAmount' | 'balanceUpdatedAt'
> & {
	provider: string;
	statedOn: string | null;
	coveredFrom: string | null;
	coveredThrough: string | null;
	removedBankPeriods: RemovedBankPeriod[];
	firstSynced: string | null;
};

const NO_LAST_DAY = '9999-12-31';

@Injectable()
export class BalanceStretchService {
	constructor(
		private readonly importedRowRecords: ImportedRowRecordsRegistry,
		private readonly lastAccountSync: LastAccountSyncService,
	) {}

	async find(
		manager: EntityManager,
		owner: BalanceOwner,
	): Promise<{stretches: AccountStretch[]; firstDays: FirstDay[]}> {
		const [accounts, statements] = await Promise.all([
			this.findAccounts(manager, owner.id),
			this.importedRowRecords.records.findStatementCoverage(manager, owner.id),
		]);
		const found: AccountStretch[] = [];
		for (const account of accounts) {
			const imported = statements.filter(({bankAccountId}) => bankAccountId === account.id);
			const history = await this.findHistory(manager, owner, account, imported);
			if (history) found.push(...(await this.countBack(manager, owner.id, account.id, history)));
		}
		return {stretches: found, firstDays: accounts.flatMap(firstStoredDay)};
	}

	private async countBack(
		manager: EntityManager,
		ownerId: Account['id'],
		bankAccountId: BankAccount['id'],
		history: AccountHistory,
	): Promise<AccountStretch[]> {
		const booked = await this.findBookedDays(manager, ownerId, bankAccountId, firstDayOf(history));
		const bookedBetween = (after: string, through: string) =>
			booked.reduce((sum, row) => (row.day > after && row.day <= through ? sum + row.units : sum), 0n);
		return accountStretches(history, bookedBetween).map(({through, units}) => ({
			bankAccountId,
			through,
			amount: units === null ? null : formatUnits(units),
		}));
	}

	private async findAccounts(manager: EntityManager, ownerId: Account['id']): Promise<ReportedAccount[]> {
		const rows = await manager
			.getRepository(BankAccount)
			.createQueryBuilder('bank_account')
			.innerJoin('bank_account.bankConnection', 'connection')
			.select('bank_account.id', 'id')
			.addSelect('connection.provider', 'provider')
			.addSelect('bank_account.currency', 'currency')
			.addSelect('bank_account.currentBalanceAmount', 'currentBalanceAmount')
			.addSelect('bank_account.currentBalanceType', 'currentBalanceType')
			.addSelect('bank_account.balanceUpdatedAt', 'balanceUpdatedAt')
			.addSelect('bank_account.statedBalanceAmount', 'statedBalanceAmount')
			.addSelect(`to_char(bank_account.statedBalanceDate, 'YYYY-MM-DD')`, 'statedOn')
			.addSelect(`to_char(bank_account.syncCoveredFrom, 'YYYY-MM-DD')`, 'coveredFrom')
			.addSelect(`to_char(bank_account.syncCoveredThrough, 'YYYY-MM-DD')`, 'coveredThrough')
			.addSelect('bank_account.removedBankPeriods', 'removedBankPeriods')
			.addSelect(firstSyncedDaySql('bank_account."id"', `'-infinity'::date`), 'firstSynced')
			.where(ownedBankAccountSql(':ownerId', 'bank_account."id"'), {ownerId})
			.andWhere('(bank_account.currentBalanceAmount IS NOT NULL OR bank_account.removedBankPeriods IS NOT NULL)')
			.getRawMany<Omit<ReportedAccount, 'removedBankPeriods'> & {removedBankPeriods: unknown}>();
		return rows.map((row) => ({...row, removedBankPeriods: readRemovedBankPeriods(row.removedBankPeriods)}));
	}

	private async findHistory(
		manager: EntityManager,
		owner: BalanceOwner,
		account: ReportedAccount,
		imported: readonly CoveredPeriod[],
	): Promise<AccountHistory | null> {
		const {currentBalanceAmount: amount, removedBankPeriods} = account;
		const synced = isLinked(account)
			? await this.findLinkedDays(manager, owner, account)
			: await this.findDaysOfOlderRemoval(manager, owner, account);
		const parts = [...synced, ...imported];
		const day = reportedDay(account, owner);
		const source = balanceSource(account, imported);
		if (removedBankPeriods.length === 0) {
			const blocks = joinCoveredDays(parts);
			const coversAll = blocks.length === 1 && blocks[0].through >= day && source !== 'stated';
			if (blocks.length === 0 || coversAll || (isLinked(account) && synced.length === 0)) return null;
		}
		const removed: RemovedBank[] = [];
		for (const period of removedBankPeriods)
			removed.push(await this.toRemovedBank(manager, owner.id, account.id, period));
		if (amount === null) return {current: null, removed, parts};
		const later = isLinked(account) ? await this.findBookedLater(manager, owner.id, account.id, day) : 0n;
		return {current: {day, units: toUnits(amount) - later, source}, removed, parts};
	}

	private async findLinkedDays(
		manager: EntityManager,
		owner: BalanceOwner,
		account: ReportedAccount,
	): Promise<CoveredPeriod[]> {
		const {id: bankAccountId, coveredFrom, currentBalanceAmount, removedBankPeriods} = account;
		if (currentBalanceAmount === null) return [];
		if (!coveredFrom)
			return removedBankPeriods.length > 0 ? [syncedDays(reportedDay(account, owner), NO_LAST_DAY, null)] : [];
		const sync = await this.lastAccountSync.findBefore(manager, {
			ownerId: owner.id,
			bankAccountId,
			day: coveredFrom,
		});
		const before = await this.lastAccountSync.findPeriodBefore(manager, owner.id, account, sync);
		return [
			...(before ? await this.coveredBySync(manager, owner.id, bankAccountId, before) : []),
			syncedDays(coveredFrom, NO_LAST_DAY, null),
		];
	}

	private async findDaysOfOlderRemoval(
		manager: EntityManager,
		{id: ownerId}: BalanceOwner,
		{id, coveredFrom, coveredThrough, statedOn, statedBalanceAmount: amount, removedBankPeriods}: ReportedAccount,
	): Promise<CoveredPeriod[]> {
		if (!coveredFrom || !coveredThrough || removedBankPeriods.length > 0) return [];
		const isInside = statedOn !== null && amount !== null && statedOn >= coveredFrom && statedOn <= coveredThrough;
		const kept = isInside ? await this.withoutBookedLater(manager, ownerId, id, {day: statedOn, amount}) : null;
		return [syncedDays(coveredFrom, coveredThrough, kept)];
	}

	private async toRemovedBank(
		manager: EntityManager,
		ownerId: Account['id'],
		bankAccountId: BankAccount['id'],
		{from, through, balances, shown, before}: RemovedBankPeriod,
	): Promise<RemovedBank> {
		const heldOn = async (balance: PeriodBalance) => {
			const {day, amount} = await this.withoutBookedLater(manager, ownerId, bankAccountId, balance);
			return {day, units: toUnits(amount)};
		};
		const [last] = balances;
		const lastHeld = last && (last.booked ? {day: last.day, units: toUnits(last.amount)} : await heldOn(last));
		return {
			from,
			through,
			last: last ? {...lastHeld, isBooked: last.booked} : null,
			shown: shown && (await heldOn(shown)),
			before: before ? await this.coveredBySync(manager, ownerId, bankAccountId, before) : [],
		};
	}

	private async coveredBySync(
		manager: EntityManager,
		ownerId: Account['id'],
		bankAccountId: BankAccount['id'],
		{from, through, balances}: SyncedPeriod,
	): Promise<CoveredPeriod[]> {
		const hasBooked = balances.some(({booked}) => booked);
		const stated: Array<CoveredPeriod['stated']> = [];
		for (const {booked, day, amount} of balances)
			stated.push(
				booked
					? {day, amount, byBank: 'restarts'}
					: {
							...(await this.withoutBookedLater(manager, ownerId, bankAccountId, {day, amount})),
							byBank: hasBooked ? 'confirms' : 'restarts',
						},
			);
		return (stated.length > 0 ? stated : [null]).map((balance) => syncedDays(from, through, balance));
	}

	private async withoutBookedLater(
		manager: EntityManager,
		ownerId: Account['id'],
		bankAccountId: BankAccount['id'],
		{day, amount}: {day: string; amount: string},
	): Promise<{day: string; amount: string}> {
		const later = await this.findBookedLater(manager, ownerId, bankAccountId, day);
		return {day, amount: formatUnits(toUnits(amount) - later)};
	}

	// apps/api/docs/totals-and-reports.md, "Balances over time": a bank counts payments by the day made, however late it books them.
	private async findBookedLater(
		manager: EntityManager,
		ownerId: Account['id'],
		bankAccountId: BankAccount['id'],
		day: string,
	): Promise<bigint> {
		const row = await manager
			.getRepository(BankTransaction)
			.createQueryBuilder('t')
			.select('COALESCE(SUM(t.amount), 0)::text', 'amount')
			.where('t.bankAccountId = :bankAccountId', {bankAccountId})
			.andWhere(ownedBankAccountSql(':ownerId', 't."bankAccountId"'), {ownerId})
			.andWhere('t.bookingDate > :day AND t.date <= :day', {day})
			.andWhere(`t.transactionStatus = 'BOOK'`)
			.getRawOne<{amount: string}>();
		return toUnits(row!.amount);
	}

	private async findBookedDays(
		manager: EntityManager,
		ownerId: Account['id'],
		bankAccountId: BankAccount['id'],
		from: string,
	): Promise<DayBalance[]> {
		const rows = await manager
			.getRepository(BankTransaction)
			.createQueryBuilder('t')
			.select(`to_char(t.bookingDate, 'YYYY-MM-DD')`, 'day')
			.addSelect('SUM(t.amount)::text', 'amount')
			.where('t.bankAccountId = :bankAccountId', {bankAccountId})
			.andWhere(ownedBankAccountSql(':ownerId', 't."bankAccountId"'), {ownerId})
			.andWhere('t.bookingDate >= :from', {from})
			.groupBy('t.bookingDate')
			.getRawMany<{day: string; amount: string}>();
		return rows.map(({day, amount}) => ({day, units: toUnits(amount)}));
	}
}

function isLinked({provider}: ReportedAccount): boolean {
	return provider !== BANK_CONNECTION_PROVIDERS.FILE;
}

function balanceSource(account: ReportedAccount, imported: readonly CoveredPeriod[]): CurrentBalance['source'] {
	if (isLinked(account)) return 'bank';
	const {statedOn, statedBalanceAmount, removedBankPeriods} = account;
	if (statedOn === null || imported.some(({stated}) => stated && stated.day > statedOn)) return 'file';
	const [newest] = [...removedBankPeriods].sort((one, other) => other.through.localeCompare(one.through));
	const isUntouched =
		newest?.shown?.day === statedOn && toUnits(newest.shown.amount) === toUnits(statedBalanceAmount!);
	return isUntouched ? 'removed' : 'stated';
}

function firstStoredDay({id, removedBankPeriods}: ReportedAccount): FirstDay[] {
	const [first] = syncedPeriodsOf(removedBankPeriods)
		.map(({from}) => from)
		.sort();
	return first ? [{bankAccountId: id, day: first}] : [];
}

function firstDayOf({parts, removed}: AccountHistory): string {
	const days = [
		...parts.map(({from}) => from),
		...removed.flatMap(({from, last, before}) => [from, last?.day ?? from, ...before.map((part) => part.from)]),
	];
	return days.reduce(earlierDate, NO_LAST_DAY);
}

function reportedDay(account: ReportedAccount, {timeZone}: BalanceOwner): string {
	if (!account.balanceUpdatedAt) return NO_LAST_DAY;
	return isLinked(account)
		? dateInTimeZone(account.balanceUpdatedAt, timeZone)
		: account.balanceUpdatedAt.toISOString().slice(0, 10);
}

function syncedDays(from: string, through: string, stated: CoveredPeriod['stated']): CoveredPeriod {
	return {from, through, firstPayment: from, opening: null, stated: stated && {byBank: 'restarts', ...stated}};
}
