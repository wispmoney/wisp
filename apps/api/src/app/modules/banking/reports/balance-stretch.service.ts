import {Injectable} from '@nestjs/common';
import type {EntityManager} from 'typeorm';

import {dateInTimeZone} from '@core/time/app-time-zone';
import {instantSql} from '@core/time/instant-sql';
import type {Account} from '@modules/account/account.entity';

import {BankAccount} from '../bank-account.entity';
import type {BankConnection} from '../bank-connection.entity';
import {sqlPending} from '../bank-transaction-row-rules';
import {BankTransaction} from '../bank-transaction.entity';
import {BANK_CONNECTION_PROVIDERS} from '../banking-sync.constants';
import {countsOnlyBookedPayments} from '../banking.utils';
import {formatUnits, toUnits} from '../connections/file-account-balance';
import {FileAccountBalanceService} from '../connections/file-account-balance.service';
import {ownedBankAccountSql} from '../owned-rows-sql';
import {
	LastAccountSyncService,
	type SyncedPeriod,
	firstSyncedDaySql,
	lastSyncBroughtPaymentsSql,
} from '../sync/last-account-sync.service';
import {type RemovedBankPeriod, periodWithCurrent, readRemovedBankPeriods} from '../sync/removed-bank-periods';
import {
	type CoveredPeriod,
	ImportedRowRecordsRegistry,
	type PendingPaymentInFile,
} from '../transactions/imported-row-records';
import type {AccountHistory, CurrentBalance, LinkedBank, OwnPeriod, ShownBalance} from './balance-sources';
import {type Payments, paymentsOf} from './payments-between';
import {NO_LAST_DAY, accountStretches, ownBalance, periodsOnceRemoved} from './removed-bank-balances';

type BalanceOwner = Pick<Account, 'id' | 'timeZone'>;

export type AccountStretch = {
	bankAccountId: BankAccount['id'];
	through: string;
	amount: string | null;
	holdsPending: boolean;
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
	lastSyncBroughtPayments: boolean | null;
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
			const isOnItsOwn = imported.length === 0 && account.removedBankPeriods.length === 0;
			if (isOnItsOwn && !isLinked(account) && !hadBank(account)) continue;
			if (isOnItsOwn && (await this.countsBackFromShown(manager, owner.id, account))) continue;
			const payments = await this.findPayments(manager, owner.id, account.id, pendingInFiles);
			const history = await this.findHistory(manager, owner, account, payments, imported);
			for (const {through, units, holdsPending} of accountStretches(history, payments)) {
				const amount = units === null ? null : formatUnits(units);
				found.push({bankAccountId: account.id, through, amount, holdsPending});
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
		const pendingInFiles = await this.importedRowRecords.records.findPendingInFiles(manager, owner.id);
		const found = new Map<BankAccount['id'], RemovedBankPeriod[]>();
		for (const account of accounts) {
			const payments = await this.findPayments(manager, owner.id, account.id, pendingInFiles);
			const {linked, isInOwnCurrency} = await this.findLinked(manager, owner, account, payments);
			const shown = isInOwnCurrency ? await this.findCurrent(manager, owner, account) : null;
			const history = {current: shown, removed: account.removedBankPeriods, linked};
			found.set(account.id, periodsOnceRemoved(history, payments));
		}
		return found;
	}

	private async countsBackFromShown(
		manager: EntityManager,
		ownerId: Account['id'],
		account: ReportedAccount,
	): Promise<boolean> {
		const {id: bankAccountId, coveredFrom: day, lastSyncBroughtPayments} = account;
		if (!isLinked(account) || !reportedHoldsPending(account) || !lastSyncBroughtPayments || day === null)
			return false;
		return (await this.lastAccountSync.findBefore(manager, {ownerId, bankAccountId, day})) === null;
	}

	private async findHistory(
		manager: EntityManager,
		owner: BalanceOwner,
		account: ReportedAccount,
		payments: Payments,
		statements: readonly CoveredPeriod[],
	): Promise<AccountHistory> {
		const current = await this.findCurrent(manager, owner, account);
		if (isLinked(account)) {
			const {linked} = await this.findLinked(manager, owner, account, payments);
			return {current, linked, removed: account.removedBankPeriods, statements};
		}
		const removed = await this.findRemoved(manager, owner.id, account, payments);
		return {current, linked: null, removed, statements};
	}

	private async findRemoved(
		manager: EntityManager,
		ownerId: Account['id'],
		account: ReportedAccount,
		payments: Payments,
	): Promise<RemovedBankPeriod[]> {
		const {removedBankPeriods: removed, statedOn: day, statedBalanceAmount: amount} = account;
		if (removed.length > 0) return removed;
		const found: RemovedBankPeriod[] = [];
		for (const {from, through} of await this.lastAccountSync.findPeriodsToKeep(manager, ownerId, account)) {
			const isInside = day !== null && amount !== null && from <= day && day <= through;
			const balances = isInside ? [{day, amount, type: '', booked: false}] : [];
			const {own} = await this.ownPeriod(manager, ownerId, account, {from, through, balances}, payments);
			found.push({from, through, own, shown: null, removedAt: '', holdsCurrent: false});
		}
		return found;
	}

	private async findLinked(
		manager: EntityManager,
		owner: BalanceOwner,
		account: ReportedAccount,
		payments: Payments,
	): Promise<{linked: LinkedBank; isInOwnCurrency: boolean}> {
		const shownOn = reportedDay(account, owner);
		const {booked, broughtBy, lastWithPayments, isInOwnCurrency} = await this.lastAccountSync.findShownBalances(
			manager,
			owner,
			account,
			shownOn,
		);
		const isOlder = lastWithPayments !== null && broughtBy === 'a sync without payments';
		const ofLastFullSync = isOlder ? {...account, currentBalanceType: lastWithPayments.balanceType} : account;
		const periods: OwnPeriod[] = [];
		for (const period of await this.lastAccountSync.findPeriodsToKeep(manager, owner.id, ofLastFullSync))
			periods.push(await this.ownPeriod(manager, owner.id, ofLastFullSync, period, payments));
		const shownBefore = isOlder
			? await this.ofBank(manager, owner.id, account.id, {
					day: dateInTimeZone(
						lastWithPayments.lastChangeDateTime ?? lastWithPayments.observedAt,
						owner.timeZone,
					),
					units: toUnits(lastWithPayments.amount),
					holdsPending: !countsOnlyBookedPayments(lastWithPayments),
				})
			: null;
		const ofCurrentDay = booked === null ? null : {opening: booked, closing: booked, kind: 'booked' as const};
		return {
			linked: {periods, ofCurrentDay, lastWithPayments: shownBefore, broughtBy, readAt: account.readAt},
			isInOwnCurrency,
		};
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
			.addSelect(
				lastSyncBroughtPaymentsSql('bank_account."id"', 'bank_account."syncCoveredThrough"'),
				'lastSyncBroughtPayments',
			)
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

	private async findCurrent(
		manager: EntityManager,
		owner: BalanceOwner,
		account: ReportedAccount,
	): Promise<CurrentBalance | null> {
		const {currentBalanceAmount: amount, statedOn, removedBankPeriods: removed} = account;
		if (amount === null) return null;
		const reported = {day: reportedDay(account, owner), units: toUnits(amount)};
		if (isLinked(account)) {
			const holdsPending = reportedHoldsPending(account);
			return this.ofBank(manager, owner.id, account.id, {...reported, holdsPending});
		}
		const ofFile = {...reported, source: 'file' as const, holdsPending: false};
		if (statedOn === null && removed.length === 0) return ofFile;
		const stated = {...account, statedBalanceDate: statedOn};
		const anchor = await this.fileAccountBalances.findAnchor(manager, owner.id, stated);
		if (!anchor || (anchor.source === 'file' && removed.length === 0)) return ofFile;
		const balance = {day: anchor.date, units: toUnits(anchor.amount)};
		const ofCurrent = periodWithCurrent(removed);
		if (anchor.source === 'stated' && ofCurrent)
			return this.ofBank(manager, owner.id, account.id, {...balance, holdsPending: !ofCurrent.isBookedOnly});
		return {...balance, source: anchor.source, holdsPending: false};
	}

	private async ofBank(
		manager: EntityManager,
		ownerId: Account['id'],
		bankAccountId: BankAccount['id'],
		{day, units, holdsPending}: ShownBalance,
	): Promise<CurrentBalance> {
		const late = holdsPending ? await this.findBookedLater(manager, ownerId, bankAccountId, day) : 0n;
		return {day, units: units - late, source: 'bank', holdsPending};
	}

	// apps/api/docs/totals-and-reports.md, "What a removed bank leaves": an available balance counts payments by the day made, however late it books them.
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
			.andWhere('t.bookingDate IS NOT NULL')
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
				pending: id === null ? null : {bookedOn: bookedOn.get(id) ?? null},
			})),
		);
	}
}

function isLinked({provider}: ReportedAccount): boolean {
	return provider !== BANK_CONNECTION_PROVIDERS.FILE;
}

function reportedHoldsPending({currentBalanceType}: ReportedAccount): boolean {
	return !countsOnlyBookedPayments({balanceType: currentBalanceType ?? ''});
}

function hadBank({removedBankPeriods, coveredFrom}: ReportedAccount): boolean {
	return removedBankPeriods.length > 0 || coveredFrom !== null;
}

function firstStoredDay({id, removedBankPeriods}: ReportedAccount): FirstDay[] {
	const [first] = removedBankPeriods.map(({from, through}) => from ?? through).sort();
	return first ? [{bankAccountId: id, day: first}] : [];
}

function reportedDay(account: ReportedAccount, {timeZone}: BalanceOwner): string {
	if (!account.balanceUpdatedAt) return NO_LAST_DAY;
	return isLinked(account)
		? dateInTimeZone(account.balanceUpdatedAt, timeZone)
		: account.balanceUpdatedAt.toISOString().slice(0, 10);
}
