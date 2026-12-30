import {Injectable} from '@nestjs/common';
import type {EntityManager} from 'typeorm';

import {dateInTimeZone} from '@core/time/app-time-zone';
import {earlierDate} from '@core/time/days';
import type {Account} from '@modules/account/account.entity';

import {BankAccount} from '../bank-account.entity';
import {BankTransaction} from '../bank-transaction.entity';
import {BANK_CONNECTION_PROVIDERS} from '../banking-sync.constants';
import {countsOnlyBookedPayments, selectPreferredBalance} from '../banking.utils';
import {formatUnits, toUnits} from '../connections/file-account-balance';
import {ownedBankAccountSql} from '../owned-rows-sql';
import {type AccountSync, LastAccountSyncService, balanceDay} from '../sync/last-account-sync.service';
import {type CoveredPeriod, ImportedRowRecordsRegistry} from '../transactions/imported-row-records';
import {type CoveredBlock, type DayBalance, countBackOverCoveredDays, joinCoveredDays} from './balances-across-gaps';

type BalanceOwner = Pick<Account, 'id' | 'timeZone'>;

export type AccountStretch = {bankAccountId: BankAccount['id']; through: string; amount: string | null};

type ReportedAccount = Pick<
	BankAccount,
	'id' | 'currency' | 'currentBalanceType' | 'statedBalanceAmount' | 'balanceUpdatedAt'
> & {
	currentBalanceAmount: string;
	provider: string;
	statedOn: string | null;
	coveredFrom: string | null;
	coveredThrough: string | null;
	firstSynced: string | null;
};

const NO_LAST_DAY = '9999-12-31';

@Injectable()
export class BalanceStretchService {
	constructor(
		private readonly importedRowRecords: ImportedRowRecordsRegistry,
		private readonly lastAccountSync: LastAccountSyncService,
	) {}

	async find(manager: EntityManager, owner: BalanceOwner): Promise<AccountStretch[]> {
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
			if (blocks.length === 0 || (blocks.length === 1 && blocks[0].through >= day)) continue;
			found.push(...(await this.countBack(manager, owner.id, account, day, blocks)));
		}
		return found;
	}

	private async countBack(
		manager: EntityManager,
		ownerId: Account['id'],
		account: ReportedAccount,
		day: string,
		blocks: readonly CoveredBlock[],
	): Promise<AccountStretch[]> {
		const booked = await this.findBookedDays(manager, ownerId, account.id, blocks[0].from);
		const bookedBetween = (after: string, through: string) =>
			booked.reduce((sum, row) => (row.day > after && row.day <= through ? sum + row.units : sum), 0n);
		const later = isLinked(account) ? await this.findBookedLater(manager, ownerId, account.id, day) : 0n;
		const units = toUnits(account.currentBalanceAmount) - later;
		return countBackOverCoveredDays({day, units}, blocks, bookedBetween).map(({through, units: held}) => ({
			bankAccountId: account.id,
			through,
			amount: held === null ? null : formatUnits(held),
		}));
	}

	private async findAccounts(manager: EntityManager, ownerId: Account['id']): Promise<ReportedAccount[]> {
		return manager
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
			.addSelect(
				`(SELECT to_char(MIN(row."bookingDate"), 'YYYY-MM-DD') FROM "bank_transactions" row
				WHERE row."bankAccountId" = bank_account."id" AND row."importId" IS NULL)`,
				'firstSynced',
			)
			.where(ownedBankAccountSql(':ownerId', 'bank_account."id"'), {ownerId})
			.andWhere('bank_account.currentBalanceAmount IS NOT NULL')
			.getRawMany<ReportedAccount>();
	}

	private async findSyncedDays(
		manager: EntityManager,
		owner: BalanceOwner,
		account: ReportedAccount,
	): Promise<CoveredPeriod[]> {
		const {coveredFrom, coveredThrough, firstSynced, statedOn, statedBalanceAmount} = account;
		if (!coveredFrom || !coveredThrough) return [];
		const keptBalance =
			!isLinked(account) &&
			statedOn !== null &&
			statedBalanceAmount !== null &&
			statedOn >= coveredFrom &&
			statedOn <= coveredThrough
				? await this.withoutBookedLater(manager, owner.id, account.id, {
						day: statedOn,
						amount: statedBalanceAmount,
					})
				: null;
		const synced = [syncedDays(coveredFrom, isLinked(account) ? NO_LAST_DAY : coveredThrough, keptBalance)];
		const lastSync = await this.lastAccountSync.findBefore(manager, {
			ownerId: owner.id,
			bankAccountId: account.id,
			day: coveredFrom,
		});
		if (!lastSync) return synced;
		const {through} = lastSync;
		const from = earlierDate(firstSynced ?? through, through);
		const stated = await this.statedBySync(manager, owner, account, lastSync);
		return [
			...(stated.length > 0 ? stated : [null]).map((balance) => syncedDays(from, through, balance)),
			...synced,
		];
	}

	private async statedBySync(
		manager: EntityManager,
		{id: ownerId}: BalanceOwner,
		{id: bankAccountId, currency, currentBalanceType}: ReportedAccount,
		{through, balances}: AccountSync,
	): Promise<Array<NonNullable<CoveredPeriod['stated']>>> {
		const own = balances.filter((balance) => balance.currency === currency);
		const booked = selectPreferredBalance(own.filter(countsOnlyBookedPayments));
		const shown = selectPreferredBalance(own.filter(({balanceType}) => balanceType === currentBalanceType));
		const stated: Array<NonNullable<CoveredPeriod['stated']>> = [];
		if (booked) stated.push({day: balanceDay(booked, through), amount: booked.amount, byBank: 'restarts'});
		if (shown && !countsOnlyBookedPayments(shown)) {
			const given = {day: balanceDay(shown, through), amount: shown.amount};
			const held = await this.withoutBookedLater(manager, ownerId, bankAccountId, given);
			stated.push({...held, byBank: booked ? 'confirms' : 'restarts'});
		}
		return stated;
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

function reportedDay(account: ReportedAccount, {timeZone}: BalanceOwner): string {
	if (!account.balanceUpdatedAt) return NO_LAST_DAY;
	return isLinked(account)
		? dateInTimeZone(account.balanceUpdatedAt, timeZone)
		: account.balanceUpdatedAt.toISOString().slice(0, 10);
}

function syncedDays(from: string, through: string, stated: CoveredPeriod['stated']): CoveredPeriod {
	return {from, through, firstPayment: from, opening: null, stated: stated && {byBank: 'restarts', ...stated}};
}
