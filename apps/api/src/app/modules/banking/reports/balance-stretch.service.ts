import {Injectable} from '@nestjs/common';
import type {EntityManager} from 'typeorm';

import {dateInTimeZone} from '@core/time/app-time-zone';
import {earlierDate} from '@core/time/days';
import {instantSql} from '@core/time/instant-sql';
import type {Account} from '@modules/account/account.entity';

import {BankAccount} from '../bank-account.entity';
import type {BankConnection} from '../bank-connection.entity';
import {BankTransaction} from '../bank-transaction.entity';
import {BANK_CONNECTION_PROVIDERS} from '../banking-sync.constants';
import {formatUnits, toUnits} from '../connections/file-account-balance';
import {FileAccountBalanceService} from '../connections/file-account-balance.service';
import {ownedBankAccountSql} from '../owned-rows-sql';
import {LastAccountSyncService, type SyncedPeriod, firstSyncedDaySql} from '../sync/last-account-sync.service';
import {type RemovedBankPeriod, periodWithCurrent, readRemovedBankPeriods} from '../sync/removed-bank-periods';
import {type CoveredPeriod, ImportedRowRecordsRegistry} from '../transactions/imported-row-records';
import {
	type BookedBetween,
	type CurrentBalance,
	type DayBalance,
	NO_LAST_DAY,
	balanceAfter,
	joinCoveredDays,
	linkedDays,
} from './balances-across-gaps';
import {type AccountHistory, type OwnPeriod, accountStretches, periodsOnceRemoved} from './removed-bank-balances';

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
	readAt: string;
};

@Injectable()
export class BalanceStretchService {
	constructor(
		private readonly importedRowRecords: ImportedRowRecordsRegistry,
		private readonly lastAccountSync: LastAccountSyncService,
		private readonly fileAccountBalances: FileAccountBalanceService,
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
			if (countsFromCurrentOnly(history)) continue;
			const current = await this.withoutLater(manager, owner.id, account.id, history.current);
			const bookedBetween = await this.findBookedBetween(manager, owner.id, account.id, firstDayOf(history));
			for (const {through, units} of accountStretches({...history, current}, bookedBetween))
				found.push({bankAccountId: account.id, through, amount: units === null ? null : formatUnits(units)});
		}
		return {stretches: found, firstDays: accounts.flatMap(firstStoredDay)};
	}

	async findPeriodsOnceRemoved(
		manager: EntityManager,
		owner: BalanceOwner,
		connectionId: BankConnection['id'],
	): Promise<Map<BankAccount['id'], RemovedBankPeriod[]>> {
		const accounts = await this.findAccounts(manager, owner.id, connectionId);
		const statements = await this.importedRowRecords.records.findStatementCoverage(manager, owner.id);
		const periods = new Map<BankAccount['id'], RemovedBankPeriod[]>();
		for (const account of accounts) {
			const imported = statements.filter(({bankAccountId}) => bankAccountId === account.id);
			const history = await this.findHistory(manager, owner, account, imported);
			const day = history.current?.day;
			const shown = await this.lastAccountSync.findShownBalances(manager, owner.id, account, day);
			const synced = await this.lastAccountSync.findPeriodsToKeep(manager, owner.id, account);
			const from = synced.reduce(firstDayOfPeriods, firstDayOf(history));
			const bookedBetween = await this.findBookedBetween(manager, owner.id, account.id, from);
			const own: OwnPeriod[] = [];
			for (const period of synced)
				own.push(await this.ownPeriod(manager, owner.id, account.id, period, bookedBetween));
			if (day && synced.length === 0 && history.removed.length > 0)
				own.push({from: null, through: day, settled: shown.booked});
			const current = shown.isInOwnCurrency
				? await this.withoutLater(manager, owner.id, account.id, history.current)
				: null;
			periods.set(account.id, periodsOnceRemoved({...history, current}, own, account.readAt, bookedBetween));
		}
		return periods;
	}

	private async ownPeriod(
		manager: EntityManager,
		ownerId: Account['id'],
		bankAccountId: BankAccount['id'],
		{from, through, balances}: SyncedPeriod,
		bookedBetween: BookedBetween,
	): Promise<OwnPeriod> {
		const [last] = balances;
		if (!last) return {from, through, settled: null};
		const {day, amount} = last.booked ? last : await this.withoutBookedLater(manager, ownerId, bankAccountId, last);
		const settled = formatUnits(balanceAfter({day, units: toUnits(amount)}, through, bookedBetween));
		return {from, through, settled};
	}

	private async findAccounts(
		manager: EntityManager,
		ownerId: Account['id'],
		connectionId?: BankConnection['id'],
	): Promise<ReportedAccount[]> {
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
			.addSelect(instantSql('clock_timestamp()'), 'readAt')
			.where(ownedBankAccountSql(':ownerId', 'bank_account."id"'), {ownerId})
			.andWhere(
				connectionId
					? 'connection.id = :connectionId'
					: '(bank_account.currentBalanceAmount IS NOT NULL OR bank_account.removedBankPeriods IS NOT NULL)',
				{connectionId},
			)
			.getRawMany<Omit<ReportedAccount, 'removedBankPeriods'> & {removedBankPeriods: unknown}>();
		return rows.map((row) => ({...row, removedBankPeriods: readRemovedBankPeriods(row.removedBankPeriods)}));
	}

	private async findHistory(
		manager: EntityManager,
		owner: BalanceOwner,
		account: ReportedAccount,
		statements: readonly CoveredPeriod[],
	): Promise<AccountHistory> {
		const {currentBalanceAmount: amount, removedBankPeriods: removed} = account;
		const linked = await this.findSyncedDays(manager, owner, account);
		if (amount === null) return {current: null, linked, removed, statements};
		const day = reportedDay(account, owner);
		const source = await this.findBalanceSource(manager, owner.id, account);
		return {current: {day, units: toUnits(amount), source}, linked, removed, statements};
	}

	private async withoutLater(
		manager: EntityManager,
		ownerId: Account['id'],
		bankAccountId: BankAccount['id'],
		current: CurrentBalance | null,
	): Promise<CurrentBalance | null> {
		if (current?.source !== 'bank' && current?.source !== 'removed') return current;
		const later = await this.findBookedLater(manager, ownerId, bankAccountId, current.day);
		return {...current, units: current.units - later};
	}

	private async findBalanceSource(
		manager: EntityManager,
		ownerId: Account['id'],
		account: ReportedAccount,
	): Promise<CurrentBalance['source']> {
		if (isLinked(account)) return 'bank';
		if (account.statedOn === null) return 'file';
		const sources = await this.fileAccountBalances.findBalanceSources(manager, ownerId, [
			{...account, statedBalanceDate: account.statedOn},
		]);
		if (sources.get(account.id)?.source === 'file') return 'file';
		return periodWithCurrent(account.removedBankPeriods) ? 'removed' : 'stated';
	}

	private async findSyncedDays(
		manager: EntityManager,
		owner: BalanceOwner,
		account: ReportedAccount,
	): Promise<CoveredPeriod[]> {
		const {id: bankAccountId, coveredFrom, coveredThrough, currentBalanceAmount, removedBankPeriods} = account;
		const hasStored = removedBankPeriods.length > 0;
		if (currentBalanceAmount === null || (hasStored && !isLinked(account))) return [];
		if (!coveredFrom || !coveredThrough) return [];
		const sync = await this.lastAccountSync.findBefore(manager, {
			ownerId: owner.id,
			bankAccountId,
			day: coveredFrom,
		});
		const before = await this.lastAccountSync.findPeriodBefore(manager, owner.id, account, sync);
		return [
			...(before ? await this.coveredBySync(manager, owner.id, bankAccountId, before) : []),
			isLinked(account)
				? linkedDays(coveredFrom)
				: syncedDays(coveredFrom, coveredThrough, await this.findStatedInside(manager, owner.id, account)),
		];
	}

	private async findStatedInside(
		manager: EntityManager,
		ownerId: Account['id'],
		{id, coveredFrom, coveredThrough, statedOn: day, statedBalanceAmount: amount}: ReportedAccount,
	): Promise<CoveredPeriod['stated']> {
		if (day === null || amount === null || day < coveredFrom! || day > coveredThrough!) return null;
		return this.withoutBookedLater(manager, ownerId, id, {day, amount});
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

	private async findBookedBetween(
		manager: EntityManager,
		ownerId: Account['id'],
		bankAccountId: BankAccount['id'],
		from: string,
	): Promise<BookedBetween> {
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
		const booked: DayBalance[] = rows.map(({day, amount}) => ({day, units: toUnits(amount)}));
		return (after, through) =>
			booked.reduce((sum, row) => (row.day > after && row.day <= through ? sum + row.units : sum), 0n);
	}
}

function isLinked({provider}: ReportedAccount): boolean {
	return provider !== BANK_CONNECTION_PROVIDERS.FILE;
}

function countsFromCurrentOnly({current, linked, removed, statements}: AccountHistory): boolean {
	if (removed.length > 0) return false;
	const blocks = joinCoveredDays([...linked, ...statements]);
	if (!current || blocks.length === 0 || (current.source === 'bank' && linked.length === 0)) return true;
	return blocks.length === 1 && blocks[0].through >= current.day && current.source !== 'stated';
}

function firstStoredDay({id, removedBankPeriods}: ReportedAccount): FirstDay[] {
	const [first] = removedBankPeriods.map(({from, through}) => from ?? through).sort();
	return first ? [{bankAccountId: id, day: first}] : [];
}

function firstDayOf({current, linked, removed, statements}: AccountHistory): string {
	return [...linked, ...removed, ...statements].reduce<string>(firstDayOfPeriods, current?.day ?? NO_LAST_DAY);
}

function firstDayOfPeriods(day: string, {from, through}: {from: string | null; through: string}): string {
	return earlierDate(day, from ?? through);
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
