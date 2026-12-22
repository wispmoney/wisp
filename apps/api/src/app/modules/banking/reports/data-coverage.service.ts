import {Injectable} from '@nestjs/common';
import {DATA_COVERAGE_DAYS, type DataCoverage, type DataCoverageSource, type DateRange} from '@wisp/contracts';
import {DataSource, EntityManager} from 'typeorm';

import {Account} from '@modules/account/account.entity';

import {BankAccount} from '../bank-account.entity';
import {sqlHiddenAccount} from '../bank-transaction-row-rules';
import {BANK_CONNECTION_PROVIDERS, UNFINISHED_AUTHORIZATION_STATUSES} from '../banking-sync.constants';
import {addDays} from '../banking.utils';
import {ownedBankAccountSql} from '../owned-rows-sql';
import {ImportedRowRecordsRegistry} from '../transactions/imported-row-records';
import {mergeRanges, withoutGaps} from './date-ranges';

export type CoverageOwner = Pick<Account, 'id'>;

export type CoveredDays = {days: DateRange[]; accounts: ReadonlyMap<string, DateRange[]>};

type AccountCoverage = {bankAccountId: string; source: DataCoverageSource; ranges: DateRange[]};

@Injectable()
export class DataCoverageService {
	constructor(
		private readonly dataSource: DataSource,
		private readonly importedRowRecords: ImportedRowRecordsRegistry,
	) {}

	async getCoverage(owner: CoverageOwner, asOf: string): Promise<DataCoverage> {
		const from = addDays(asOf, 1 - DATA_COVERAGE_DAYS);
		const accounts = (await this.findAccountCoverage(owner, asOf, this.dataSource.manager)).map(
			({bankAccountId, source, ranges}) => ({
				bankAccountId,
				source,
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

	private async findAccountCoverage(
		owner: CoverageOwner,
		asOf: string,
		manager: EntityManager,
	): Promise<AccountCoverage[]> {
		const [accounts, imports] = await Promise.all([
			manager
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
				.addSelect(
					`(SELECT to_char(MAX(row."date"), 'YYYY-MM-DD') FROM "bank_transactions" row
					WHERE row."bankAccountId" = bank_account."id" AND row."importId" IS NULL
						AND row."date" < bank_account."syncCoveredFrom")`,
					'lastSyncedBeforeCoverage',
				)
				.where(ownedBankAccountSql(':ownerId', 'bank_account."id"'), {ownerId: owner.id})
				.andWhere('connection.status <> ALL(:unfinished::varchar[])', {
					unfinished: UNFINISHED_AUTHORIZATION_STATUSES,
				})
				.andWhere(`NOT ${sqlHiddenAccount('bank_account')}`)
				.orderBy('connection.createdAt', 'DESC')
				.addOrderBy('bank_account.createdAt', 'ASC')
				.getRawMany<{
					id: string;
					provider: string;
					syncCoveredFrom: string | null;
					syncCoveredThrough: string | null;
					fetchedThrough: string | null;
					firstDate: string | null;
					lastSyncedBeforeCoverage: string | null;
				}>(),
			this.importedRowRecords.records.findImportCoverage(manager, owner.id),
		]);
		return accounts.map((account) => {
			const imported = imports.find(({bankAccountId}) => bankAccountId === account.id);
			const source: DataCoverageSource = account.provider === BANK_CONNECTION_PROVIDERS.FILE ? 'file' : 'sync';
			const through = newest([account.fetchedThrough, imported?.through ?? null]);
			if (!through) return {bankAccountId: account.id, source, ranges: []};
			const from = oldest([account.firstDate, account.syncCoveredFrom]) ?? through;
			const sync =
				account.syncCoveredFrom && account.syncCoveredThrough
					? {
							from: account.syncCoveredFrom,
							to: account.syncCoveredThrough < through ? account.syncCoveredThrough : through,
						}
					: null;
			const synced = (day: string) => !!sync && sync.from <= day && day <= sync.to;
			const gaps = (imported?.gaps ?? []).map((gap) => ({
				from: synced(addDays(gap.from, -1)) ? gap.from : addDays(gap.from, 1),
				to: synced(addDays(gap.to, 1)) ? gap.to : addDays(gap.to, -1),
			}));
			if (account.lastSyncedBeforeCoverage && account.syncCoveredFrom)
				gaps.push({
					from: addDays(account.lastSyncedBeforeCoverage, 1),
					to: addDays(account.syncCoveredFrom, -1),
				});
			const ranges = withoutGaps(mergeRanges([{from, to: through}], asOf), gaps);
			return {bankAccountId: account.id, source, ranges: mergeRanges(sync ? [...ranges, sync] : ranges, asOf)};
		});
	}
}

function oldest(days: ReadonlyArray<string | null>): string | null {
	return days.reduce<string | null>((first, day) => (day && (!first || day < first) ? day : first), null);
}

function newest(days: ReadonlyArray<string | null>): string | null {
	return days.reduce<string | null>((latest, day) => (day && (!latest || day > latest) ? day : latest), null);
}
