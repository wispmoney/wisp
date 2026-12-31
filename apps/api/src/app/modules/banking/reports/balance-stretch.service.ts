import {Injectable} from '@nestjs/common';
import type {EntityManager} from 'typeorm';

import {dateInTimeZone} from '@core/time/app-time-zone';
import {earlierDate} from '@core/time/days';
import {instantSql} from '@core/time/instant-sql';
import type {Account} from '@modules/account/account.entity';

import {BankAccount} from '../bank-account.entity';
import type {BankConnection} from '../bank-connection.entity';
import {sqlPending} from '../bank-transaction-row-rules';
import {BankTransaction} from '../bank-transaction.entity';
import {BANK_CONNECTION_PROVIDERS} from '../banking-sync.constants';
import {formatUnits, toUnits} from '../connections/file-account-balance';
import {FileAccountBalanceService} from '../connections/file-account-balance.service';
import {ownedBankAccountSql} from '../owned-rows-sql';
import {LastAccountSyncService, type SyncedPeriod, firstSyncedDaySql} from '../sync/last-account-sync.service';
import {
	type OwnBalance,
	type RemovedBankPeriod,
	periodWithCurrent,
	readRemovedBankPeriods,
} from '../sync/removed-bank-periods';
import {
	type CoveredPeriod,
	type HeldPending,
	ImportedRowRecordsRegistry,
	type PendingPaymentInFile,
} from '../transactions/imported-row-records';
import type {AccountHistory, OwnPeriod} from './balance-sources';
import {type CurrentBalance, NO_LAST_DAY, joinCoveredDays, linkedDays} from './balances-across-gaps';
import {type Payments, paymentsOf} from './payments-between';
import {accountStretches, ownBalance, periodsOnceRemoved} from './removed-bank-balances';

type SyncedHistory = Omit<AccountHistory, 'linkedPeriods'> & {synced: SyncedPeriod[]};

type BalanceOwner = Pick<Account, 'id' | 'timeZone'>;

export type AccountStretch = {
	bankAccountId: BankAccount['id'];
	through: string;
	amount: string | null;
	holds: HeldPending;
};

export type FirstDay = {bankAccountId: BankAccount['id']; day: string};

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
		const [accounts, statements, pendingInFiles] = await Promise.all([
			this.findAccounts(manager, owner.id),
			this.importedRowRecords.records.findStatementCoverage(manager, owner.id),
			this.importedRowRecords.records.findPendingInFiles(manager, owner.id),
		]);
		const found: AccountStretch[] = [];
		for (const account of accounts) {
			const imported = statements.filter(({bankAccountId}) => bankAccountId === account.id);
			const history = await this.findHistory(manager, owner, account, imported);
			if (countsFromCurrentOnly(history)) continue;
			const {complete, payments} = await this.withPayments(manager, owner.id, account, history, pendingInFiles);
			for (const {through, units, holds} of accountStretches(complete, payments)) {
				const amount = units === null ? null : formatUnits(units);
				found.push({bankAccountId: account.id, through, amount, holds});
			}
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
		const pendingInFiles = await this.importedRowRecords.records.findPendingInFiles(manager, owner.id);
		const found = new Map<BankAccount['id'], RemovedBankPeriod[]>();
		for (const account of accounts) {
			const imported = statements.filter(({bankAccountId}) => bankAccountId === account.id);
			const history = await this.findHistory(manager, owner, account, imported);
			const day = history.current?.day;
			const shown = await this.lastAccountSync.findShownBalances(manager, owner, account, day);
			const synced = await this.lastAccountSync.findPeriodsToKeep(manager, owner.id, account);
			const {complete, payments} = await this.withPayments(
				manager,
				owner.id,
				account,
				history,
				pendingInFiles,
				synced,
			);
			const periods: OwnPeriod[] = [];
			for (const period of synced)
				periods.push(await this.ownPeriod(manager, owner.id, account, period, payments));
			const {booked} = shown;
			const ofCurrentDay: OwnBalance | null =
				booked === null ? null : {opening: booked, closing: booked, kind: 'booked'};
			const current = shown.isInOwnCurrency ? complete.current : null;
			const own = {periods, ofCurrentDay, broughtBy: shown.broughtBy};
			found.set(account.id, periodsOnceRemoved({...complete, current}, own, account.readAt, payments));
		}
		return found;
	}

	private async withPayments(
		manager: EntityManager,
		ownerId: Account['id'],
		account: ReportedAccount,
		{synced, ...history}: SyncedHistory,
		pendingInFiles: readonly PendingPaymentInFile[],
		toKeep: readonly SyncedPeriod[] = [],
	): Promise<{complete: AccountHistory; payments: Payments}> {
		const from = [...synced, ...toKeep].reduce(firstDayOfPeriods, firstDayOf(history));
		const payments = await this.findPayments(manager, ownerId, account.id, from, pendingInFiles);
		const current = await this.withoutLater(manager, ownerId, account.id, history.current);
		const linkedPeriods: OwnPeriod[] = [];
		for (const period of synced)
			linkedPeriods.push(await this.ownPeriod(manager, ownerId, account, period, payments));
		return {complete: {...history, current, linkedPeriods}, payments};
	}

	private async ownPeriod(
		manager: EntityManager,
		ownerId: Account['id'],
		{id, currentBalanceType}: ReportedAccount,
		{from, through, balances}: SyncedPeriod,
		payments: Payments,
	): Promise<OwnPeriod> {
		const days = {from, through};
		const booked = balances.find((balance) => balance.booked);
		const sent = balances.find((balance) => !balance.booked);
		const late = sent ? await this.findBookedLater(manager, ownerId, id, sent.day) : 0n;
		const balance = sent ? {day: sent.day, units: toUnits(sent.amount) - late} : null;
		const available = sent?.type === currentBalanceType ? balance : null;
		const own = booked
			? ownBalance(days, {day: booked.day, units: toUnits(booked.amount)}, 'booked', payments)
			: balance && ownBalance(days, balance, 'available', payments);
		return {...days, available, own};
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
	): Promise<SyncedHistory> {
		const {currentBalanceAmount: amount, removedBankPeriods: removed} = account;
		const current = amount === null ? null : await this.findCurrent(manager, owner, account, amount);
		return {current, ...(await this.findSyncedDays(manager, owner, account)), removed, statements};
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

	private async findCurrent(
		manager: EntityManager,
		owner: BalanceOwner,
		account: ReportedAccount,
		amount: string,
	): Promise<CurrentBalance> {
		const {statedOn, removedBankPeriods: removed} = account;
		const reported = {day: reportedDay(account, owner), units: toUnits(amount)};
		if (isLinked(account)) return {...reported, source: 'bank'};
		if (statedOn === null && removed.length === 0) return {...reported, source: 'file'};
		const stated = {...account, statedBalanceDate: statedOn};
		const anchor = await this.fileAccountBalances.findAnchor(manager, owner.id, stated);
		if (!anchor) return {...reported, source: 'file'};
		if (removed.length === 0 && anchor.source === 'file') return {...reported, source: 'file'};
		const keptSource = periodWithCurrent(removed) ? 'removed' : 'stated';
		const source = anchor.source === 'file' ? 'file' : keptSource;
		return {day: anchor.date, units: toUnits(anchor.amount), source};
	}

	private async findSyncedDays(
		manager: EntityManager,
		owner: BalanceOwner,
		account: ReportedAccount,
	): Promise<Pick<SyncedHistory, 'linked' | 'synced'>> {
		const {id: bankAccountId, coveredFrom, coveredThrough, currentBalanceAmount, removedBankPeriods} = account;
		const hasStored = removedBankPeriods.length > 0;
		if (currentBalanceAmount === null || (hasStored && !isLinked(account))) return {linked: [], synced: []};
		if (!coveredFrom || !coveredThrough) return {linked: [], synced: []};
		if (hasStored)
			return {
				linked: [linkedDays(coveredFrom)],
				synced: await this.lastAccountSync.findPeriodsToKeep(manager, owner.id, account),
			};
		const sync = await this.lastAccountSync.findBefore(manager, {
			ownerId: owner.id,
			bankAccountId,
			day: coveredFrom,
		});
		const before = await this.lastAccountSync.findPeriodBefore(manager, owner.id, account, sync);
		const linked = [
			...(before ? await this.coveredBySync(manager, owner.id, bankAccountId, before) : []),
			isLinked(account)
				? linkedDays(coveredFrom)
				: syncedDays(coveredFrom, coveredThrough, await this.findStatedInside(manager, owner.id, account)),
		];
		return {linked, synced: []};
	}

	private async findStatedInside(
		manager: EntityManager,
		ownerId: Account['id'],
		{id, coveredFrom, coveredThrough, statedOn: day, statedBalanceAmount: amount}: ReportedAccount,
	): Promise<CoveredPeriod['stated']> {
		if (day === null || amount === null || day < coveredFrom! || day > coveredThrough!) return null;
		return {...(await this.withoutBookedLater(manager, ownerId, id, {day, amount})), holds: 'all'};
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
					? {day, amount, use: 'restarts', holds: []}
					: {
							...(await this.withoutBookedLater(manager, ownerId, bankAccountId, {day, amount})),
							use: hasBooked ? 'confirms' : 'restarts',
							holds: 'all',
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

	private async findPayments(
		manager: EntityManager,
		ownerId: Account['id'],
		bankAccountId: BankAccount['id'],
		from: string,
		pendingInFiles: readonly PendingPaymentInFile[],
	): Promise<Payments> {
		const pendingId = `CASE WHEN ${sqlPending('t')} THEN t.id END`;
		const rows = await manager
			.getRepository(BankTransaction)
			.createQueryBuilder('t')
			.select(`to_char(t.bookingDate, 'YYYY-MM-DD')`, 'day')
			.addSelect(pendingId, 'pendingId')
			.addSelect('t.importId IS NOT NULL', 'isFromFile')
			.addSelect('SUM(t.amount)::text', 'amount')
			.where('t.bankAccountId = :bankAccountId', {bankAccountId})
			.andWhere(ownedBankAccountSql(':ownerId', 't."bankAccountId"'), {ownerId})
			.andWhere('(t.bookingDate >= :from OR (t.id = ANY(:listed) AND t.bookingDate IS NOT NULL))', {
				from,
				listed: pendingInFiles.map(({transactionId}) => transactionId),
			})
			.groupBy('t.bookingDate')
			.addGroupBy(pendingId)
			.addGroupBy('t.importId IS NOT NULL')
			.getRawMany<{day: string; isFromFile: boolean; pendingId: string | null; amount: string}>();
		const bookedOn = new Map(pendingInFiles.map((each) => [each.transactionId, each.bookedOn]));
		return paymentsOf(
			rows.map(({day, isFromFile, pendingId: id, amount}) => ({
				day,
				isFromFile,
				units: toUnits(amount),
				pending: id === null ? null : {id, bookedOn: bookedOn.get(id) ?? null},
			})),
		);
	}
}

function isLinked({provider}: ReportedAccount): boolean {
	return provider !== BANK_CONNECTION_PROVIDERS.FILE;
}

function countsFromCurrentOnly({current, linked, removed, statements}: SyncedHistory): boolean {
	if (removed.length > 0) return false;
	const blocks = joinCoveredDays([...linked, ...statements]);
	if (!current || blocks.length === 0 || (current.source === 'bank' && linked.length === 0)) return true;
	return blocks.length === 1 && blocks[0].through >= current.day && current.source !== 'stated';
}

function firstStoredDay({id, removedBankPeriods}: ReportedAccount): FirstDay[] {
	const [first] = removedBankPeriods.map(({from, through}) => from ?? through).sort();
	return first ? [{bankAccountId: id, day: first}] : [];
}

function firstDayOf({current, linked, removed, statements}: Omit<AccountHistory, 'linkedPeriods'>): string {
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
	return {from, through, firstPayment: from, opening: null, stated: stated && {use: 'restarts', ...stated}};
}
