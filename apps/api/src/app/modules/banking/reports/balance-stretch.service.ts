import {Injectable} from '@nestjs/common';
import type {EntityManager} from 'typeorm';

import {dateInTimeZone} from '@core/time/app-time-zone';
import type {Account} from '@modules/account/account.entity';

import {BankAccount} from '../bank-account.entity';
import {BankTransaction} from '../bank-transaction.entity';
import {BANK_CONNECTION_PROVIDERS} from '../banking-sync.constants';
import {formatUnits, toUnits} from '../connections/file-account-balance';
import {ownedBankAccountSql} from '../owned-rows-sql';
import {LastAccountSyncService, firstSyncedDaySql} from '../sync/last-account-sync.service';
import {type RemovedBankPeriod, readRemovedBankPeriods} from '../sync/removed-bank-periods';
import {type CoveredPeriod, ImportedRowRecordsRegistry} from '../transactions/imported-row-records';
import {
	type CoveredBlock,
	type CurrentBalance,
	type DayBalance,
	countBackOverCoveredDays,
	joinCoveredDays,
} from './balances-across-gaps';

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
			const synced = await this.findSyncedDays(manager, owner, account);
			if (isLinked(account) && synced.length === 0) continue;
			const imported = statements.filter(({bankAccountId}) => bankAccountId === account.id);
			const blocks = joinCoveredDays([...synced, ...imported]);
			const day = reportedDay(account, owner);
			if (blocks.length === 0) continue;
			const source = balanceSource(account, imported);
			if (source !== 'stated' && blocks.length === 1 && blocks[0].through >= day) continue;
			found.push(...(await this.countBack(manager, owner.id, account, {day, source}, blocks)));
		}
		return {stretches: found, firstDays: accounts.flatMap(firstStoredDay)};
	}

	private async countBack(
		manager: EntityManager,
		ownerId: Account['id'],
		account: ReportedAccount,
		{day, source}: Pick<CurrentBalance, 'day' | 'source'>,
		blocks: readonly CoveredBlock[],
	): Promise<AccountStretch[]> {
		const booked = await this.findBookedDays(manager, ownerId, account.id, blocks[0].from);
		const bookedBetween = (after: string, through: string) =>
			booked.reduce((sum, row) => (row.day > after && row.day <= through ? sum + row.units : sum), 0n);
		const later = isLinked(account) ? await this.findBookedLater(manager, ownerId, account.id, day) : 0n;
		const {currentBalanceAmount} = account;
		const current =
			currentBalanceAmount === null ? null : {day, units: toUnits(currentBalanceAmount) - later, source};
		return countBackOverCoveredDays(current, blocks, bookedBetween).map(({through, units: held}) => ({
			bankAccountId: account.id,
			through,
			amount: held === null ? null : formatUnits(held),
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

	private async findSyncedDays(
		manager: EntityManager,
		owner: BalanceOwner,
		account: ReportedAccount,
	): Promise<CoveredPeriod[]> {
		const {coveredFrom, coveredThrough, statedOn, statedBalanceAmount} = account;
		const last = coveredFrom
			? await this.lastAccountSync.findBefore(manager, {
					ownerId: owner.id,
					bankAccountId: account.id,
					day: coveredFrom,
				})
			: null;
		const earlier = await this.lastAccountSync.findEarlierPeriods(manager, owner.id, account, last);
		const periods: CoveredPeriod[] = [];
		for (const period of earlier) periods.push(...(await this.coveredBySync(manager, owner, account, period)));
		if (isLinked(account)) {
			const from = coveredFrom ?? (periods.length > 0 ? reportedDay(account, owner) : null);
			if (!from || account.currentBalanceAmount === null) return periods;
			return [...periods, syncedDays(from, NO_LAST_DAY, null)];
		}
		if (!coveredFrom || !coveredThrough || account.removedBankPeriods.length > 0) return periods;
		const keptBalance =
			statedOn !== null && statedBalanceAmount !== null && statedOn >= coveredFrom && statedOn <= coveredThrough
				? await this.withoutBookedLater(manager, owner.id, account.id, {
						day: statedOn,
						amount: statedBalanceAmount,
					})
				: null;
		return [...periods, syncedDays(coveredFrom, coveredThrough, keptBalance)];
	}

	private async coveredBySync(
		manager: EntityManager,
		{id: ownerId}: BalanceOwner,
		{id: bankAccountId}: ReportedAccount,
		{from, through, balances}: RemovedBankPeriod,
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
	const {statedOn} = account;
	return statedOn !== null && imported.every(({stated}) => !stated || stated.day <= statedOn) ? 'stated' : 'file';
}

function firstStoredDay({id, removedBankPeriods}: ReportedAccount): FirstDay[] {
	const [first] = removedBankPeriods.map(({from}) => from).sort();
	return first ? [{bankAccountId: id, day: first}] : [];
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
