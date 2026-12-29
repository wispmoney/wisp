import {Injectable} from '@nestjs/common';
import {DATA_COVERAGE_DAYS, type DataCoverage, type DataCoverageSource, type DateRange} from '@wisp/contracts';
import {DataSource, EntityManager} from 'typeorm';

import {addDays} from '@core/time/days';
import {Account} from '@modules/account/account.entity';

import {BankAccount} from '../bank-account.entity';
import {sqlHiddenAccount} from '../bank-transaction-row-rules';
import {BANK_CONNECTION_PROVIDERS, UNFINISHED_AUTHORIZATION_STATUSES} from '../banking-sync.constants';
import {ownedBankAccountSql} from '../owned-rows-sql';
import {LastAccountSyncService} from '../sync/last-account-sync.service';
import {type AccountImportCoverage, ImportedRowRecordsRegistry} from '../transactions/imported-row-records';
import {sqlBalanceDay} from './balance-day-sql';
import {mergeRanges, withoutGaps} from './date-ranges';

export type CoverageOwner = Pick<Account, 'id'>;

export type CoveredDays = {days: DateRange[]; accounts: ReadonlyMap<string, DateRange[]>};

type AccountCoverage = {bankAccountId: string; source: DataCoverageSource; ranges: DateRange[]};

type StoredCoverage = {
	id: string;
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

	async getCoverage(owner: CoverageOwner, asOf: string): Promise<DataCoverage> {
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
			.addSelect('connection.provider', 'provider')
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
		const [accounts, imports, lastDays] = await Promise.all([
			query.getRawMany<StoredCoverage>(),
			this.importedRowRecords.records.findImportCoverage(manager, owner.id),
			this.lastAccountSync.findLastDaysBeforeCoverage(manager, owner.id),
		]);
		return accounts.map((account) => {
			const imported = imports.filter(({bankAccountId}) => bankAccountId === account.id);
			const source: DataCoverageSource = account.provider === BANK_CONNECTION_PROVIDERS.FILE ? 'file' : 'sync';
			const through =
				newest([account.fetchedThrough, ...imported.map((each) => each.through)]) ?? account.lastKnownDay;
			if (!through) return {bankAccountId: account.id, source, ranges: []};
			const from = oldest([account.firstDate, account.syncCoveredFrom]) ?? through;
			const missing = withoutGaps(uncoveredDays(account, imported, lastDays.get(account.id) ?? null), [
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
}

function syncedDays({syncCoveredFrom: from, syncCoveredThrough: to}: StoredCoverage): DateRange[] {
	return from && to ? [{from, to}] : [];
}

function uncoveredDays(
	account: StoredCoverage,
	imported: readonly AccountImportCoverage[],
	lastSyncedBefore: string | null,
): DateRange[] {
	const {syncCoveredFrom} = account;
	const beforeCoverage =
		syncCoveredFrom && lastSyncedBefore
			? [{from: addDays(lastSyncedBefore, 1), to: addDays(syncCoveredFrom, -1)}]
			: [];
	return [...imported.flatMap(({gaps}) => gaps.map((gap) => daysInGap(account, gap))), ...beforeCoverage].filter(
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

function oldest(days: ReadonlyArray<string | null>): string | null {
	return days.reduce<string | null>((first, day) => (day && (!first || day < first) ? day : first), null);
}

function newest(days: ReadonlyArray<string | null>): string | null {
	return days.reduce<string | null>((latest, day) => (day && (!latest || day > latest) ? day : latest), null);
}
