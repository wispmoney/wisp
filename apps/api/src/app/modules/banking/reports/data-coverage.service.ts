import {Injectable} from '@nestjs/common';
import {
	DATA_COVERAGE_DAYS,
	type DataCoverage,
	type DataCoverageAccount,
	type DataCoverageSource,
	type DateRange,
} from '@wisp/contracts';
import {DataSource, EntityManager} from 'typeorm';

import {addDays} from '@core/time/days';
import {Account} from '@modules/account/account.entity';

import {BankAccount} from '../bank-account.entity';
import {sqlHiddenAccount} from '../bank-transaction-row-rules';
import {BANK_CONNECTION_PROVIDERS, UNFINISHED_AUTHORIZATION_STATUSES} from '../banking-sync.constants';
import {ownedBankAccountSql} from '../owned-rows-sql';
import {LastAccountSyncService} from '../sync/last-account-sync.service';
import {type CoveredByRemovedBank, periodsWithPayments, readRemovedBankPeriods} from '../sync/removed-bank-periods';
import {type AccountImportCoverage, ImportedRowRecordsRegistry} from '../transactions/imported-row-records';
import {sqlBalanceDay} from './balance-day-sql';
import {mergeRanges, withoutGaps} from './date-ranges';

export type CoverageOwner = Pick<Account, 'id'>;

export type CoveredDays = {days: DateRange[]; accounts: ReadonlyMap<string, DateRange[]>};

type CoverageWithoutBalances = Omit<DataCoverage, 'accounts'> & {
	accounts: Array<Omit<DataCoverageAccount, 'balance'>>;
};

type AccountCoverage = {bankAccountId: string; source: DataCoverageSource; ranges: DateRange[]};

type StoredCoverage = Pick<BankAccount, 'id' | 'currency' | 'currentBalanceType'> & {
	removedBankPeriods: CoveredByRemovedBank[];
	provider: string;
	syncCoveredFrom: string | null;
	syncCoveredThrough: string | null;
	fetchedThrough: string | null;
	firstDate: string | null;
	lastKnownDay?: string | null;
};

@Injectable()
export class DataCoverageService {
	constructor(
		private readonly dataSource: DataSource,
		private readonly importedRowRecords: ImportedRowRecordsRegistry,
		private readonly lastAccountSync: LastAccountSyncService,
	) {}

	async getCoverage(owner: CoverageOwner, asOf: string): Promise<CoverageWithoutBalances> {
		const from = addDays(asOf, 1 - DATA_COVERAGE_DAYS);
		const accounts = (await this.findAccountCoverage(owner, asOf, this.dataSource.manager)).map(
			({bankAccountId, source, ranges}) => ({
				bankAccountId,
				source,
				coveredFrom: ranges.at(0)?.from ?? null,
				coveredThrough: ranges.at(-1)?.to ?? null,
				ranges: ranges.flatMap((range) =>
					range.to < from ? [] : [{from: range.from < from ? from : range.from, to: range.to}],
				),
			}),
		);
		return {from, to: asOf, lastCoveredDay: newest(accounts.map((account) => account.coveredThrough)), accounts};
	}

	async findCoveredDays(owner: CoverageOwner, asOf: string): Promise<DateRange[]> {
		return (await this.findCovered(owner, asOf)).days;
	}

	async findCovered(
		owner: CoverageOwner,
		asOf: string,
		manager: EntityManager = this.dataSource.manager,
	): Promise<CoveredDays> {
		const accounts = await this.findAccountCoverage(owner, asOf, manager);
		return {
			days: mergeRanges(
				accounts.flatMap(({ranges}) => ranges),
				asOf,
			),
			accounts: new Map(accounts.map(({bankAccountId, ranges}) => [bankAccountId, ranges])),
		};
	}

	// apps/api/docs/totals-and-reports.md, "Data coverage": an account named alone covers its own days, hidden or never fetched.
	async findNamedAccount(
		owner: CoverageOwner,
		bankAccountId: string,
		asOf: string,
	): Promise<AccountCoverage | undefined> {
		return (await this.findAccountCoverage(owner, asOf, this.dataSource.manager, bankAccountId)).at(0);
	}

	private async findAccountCoverage(
		owner: CoverageOwner,
		asOf: string,
		manager: EntityManager,
		named?: string,
	): Promise<AccountCoverage[]> {
		const query = manager
			.getRepository(BankAccount)
			.createQueryBuilder('bank_account')
			.innerJoin('bank_account.bankConnection', 'connection')
			.select('bank_account.id', 'id')
			.addSelect('bank_account.currency', 'currency')
			.addSelect('bank_account.currentBalanceType', 'currentBalanceType')
			.addSelect('connection.provider', 'provider')
			.addSelect('bank_account.removedBankPeriods', 'removedBankPeriods')
			.addSelect(`to_char(bank_account.syncCoveredFrom, 'YYYY-MM-DD')`, 'syncCoveredFrom')
			.addSelect(`to_char(bank_account.syncCoveredThrough, 'YYYY-MM-DD')`, 'syncCoveredThrough')
			.addSelect(`to_char(bank_account.transactionsFetchedThrough, 'YYYY-MM-DD')`, 'fetchedThrough')
			.addSelect(
				`(SELECT to_char(MIN(row."date"), 'YYYY-MM-DD') FROM "bank_transactions" row
					WHERE row."bankAccountId" = bank_account."id")`,
				'firstDate',
			)
			.where(ownedBankAccountSql(':ownerId', 'bank_account."id"'), {ownerId: owner.id})
			.andWhere('connection.status <> ALL(:unfinished::varchar[])', {
				unfinished: UNFINISHED_AUTHORIZATION_STATUSES,
			})
			.orderBy('connection.createdAt', 'DESC')
			.addOrderBy('bank_account.createdAt', 'ASC');
		if (named)
			query.andWhere('bank_account.id = :named', {named}).addSelect(
				`to_char(GREATEST(
						(SELECT MAX(row."date") FROM "bank_transactions" row WHERE row."bankAccountId" = bank_account."id"),
						${sqlBalanceDay({
							bankAccount: 'bank_account',
							connection: 'connection',
							timeZone: '(SELECT owner."timeZone" FROM "accounts" owner WHERE owner."id" = :ownerId)',
						})}
					), 'YYYY-MM-DD')`,
				'lastKnownDay',
			);
		else query.andWhere(`NOT ${sqlHiddenAccount('bank_account')}`);
		const [stored, imports, lastDays] = await Promise.all([
			query.getRawMany<Omit<StoredCoverage, 'removedBankPeriods'> & {removedBankPeriods: unknown}>(),
			this.importedRowRecords.records.findImportCoverage(manager, owner.id),
			this.lastAccountSync.findLastDaysBeforeCoverage(manager, owner.id),
		]);
		const accounts = stored.map((row) => ({
			...row,
			removedBankPeriods: periodsWithPayments(readRemovedBankPeriods(row.removedBankPeriods)),
		}));
		const breaks = await this.findBreaks(manager, owner.id, accounts, lastDays);
		return accounts.map((account) => {
			const imported = imports.filter(({bankAccountId}) => bankAccountId === account.id);
			const source: DataCoverageSource = account.provider === BANK_CONNECTION_PROVIDERS.FILE ? 'file' : 'sync';
			const through =
				newest([
					account.fetchedThrough,
					...imported.map((each) => each.through),
					...account.removedBankPeriods.map((period) => period.through),
				]) ?? account.lastKnownDay;
			if (!through) return {bankAccountId: account.id, source, ranges: []};
			const from = oldest([account.firstDate, ...syncedDays(account).map((days) => days.from)]) ?? through;
			const missing = withoutGaps(uncoveredDays(account, imported, breaks.get(account.id) ?? []), [
				...syncedDays(account),
				...imported.flatMap((each) => daysOfFiles(account, each)),
			]);
			return {
				bankAccountId: account.id,
				source,
				ranges: withoutGaps(mergeRanges([{from, to: through}], asOf), missing),
			};
		});
	}

	private async findBreaks(
		manager: EntityManager,
		ownerId: Account['id'],
		accounts: readonly StoredCoverage[],
		lastDays: ReadonlyMap<string, string>,
	): Promise<Map<BankAccount['id'], DateRange[]>> {
		const breaks = new Map<BankAccount['id'], DateRange[]>();
		for (const account of accounts) {
			const {id, syncCoveredFrom: coveredFrom} = account;
			const lastDay = lastDays.get(id) ?? null;
			if (account.removedBankPeriods.length > 0) {
				const before = await this.lastAccountSync.findPeriodBefore(
					manager,
					ownerId,
					{...account, coveredFrom},
					lastDay ? {through: lastDay, balances: []} : null,
				);
				const periods = [...account.removedBankPeriods, ...(before ? [before] : [])];
				breaks.set(id, daysBetweenPeriods(periods, coveredFrom));
			} else if (coveredFrom && lastDay)
				breaks.set(id, [{from: addDays(lastDay, 1), to: addDays(coveredFrom, -1)}]);
		}
		return breaks;
	}
}

function syncedDays({syncCoveredFrom, syncCoveredThrough, removedBankPeriods}: StoredCoverage): DateRange[] {
	return [
		...(syncCoveredFrom && syncCoveredThrough ? [{from: syncCoveredFrom, to: syncCoveredThrough}] : []),
		...removedBankPeriods.map(({from, through}) => ({from, to: through})),
	];
}

function uncoveredDays(
	account: StoredCoverage,
	imported: readonly AccountImportCoverage[],
	breaks: readonly DateRange[],
): DateRange[] {
	return [...imported.flatMap(({gaps}) => gaps.map((gap) => daysInGap(account, gap))), ...breaks].filter(
		({from, to}) => from <= to,
	);
}

function daysInGap(account: StoredCoverage, gap: DateRange): DateRange {
	const isSynced = (day: string) => syncedDays(account).some(({from, to}) => from <= day && day <= to);
	return {
		from: isSynced(addDays(gap.from, -1)) ? gap.from : addDays(gap.from, 1),
		to: isSynced(addDays(gap.to, 1)) ? gap.to : addDays(gap.to, -1),
	};
}

// apps/api/docs/file-import.md, "Final days and writing": each file covers its own first to last day; an older import counts as one file.
function daysOfFiles(account: StoredCoverage, {files, gaps, olderFrom, through}: AccountImportCoverage): DateRange[] {
	if (!olderFrom || !through || olderFrom > through) return files;
	const older = withoutGaps(
		[{from: olderFrom, to: through}],
		gaps.map((gap) => daysInGap(account, gap)),
	);
	return [...files, ...older];
}

function daysBetweenPeriods(
	periods: ReadonlyArray<{from: string; through: string}>,
	coveredFrom: string | null,
): DateRange[] {
	const days = periods.map(({from, through}) => ({from, to: through}));
	const from = oldest(days.map((range) => range.from))!;
	const to = coveredFrom ? addDays(coveredFrom, -1) : newest(days.map((range) => range.to))!;
	return withoutGaps([{from, to}], days);
}

function oldest(days: ReadonlyArray<string | null>): string | null {
	return days.reduce<string | null>((first, day) => (day && (!first || day < first) ? day : first), null);
}

function newest(days: ReadonlyArray<string | null>): string | null {
	return days.reduce<string | null>((latest, day) => (day && (!latest || day > latest) ? day : latest), null);
}
