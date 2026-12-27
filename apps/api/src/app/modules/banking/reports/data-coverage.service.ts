import {Injectable} from '@nestjs/common';
import {DATA_COVERAGE_DAYS, type DataCoverage, type DataCoverageSource, type DateRange} from '@wisp/contracts';
import {DataSource, EntityManager} from 'typeorm';

import {addDays} from '@core/time/days';
import {Account} from '@modules/account/account.entity';

import {BankAccount} from '../bank-account.entity';
import {sqlHiddenAccount} from '../bank-transaction-row-rules';
import {BANK_CONNECTION_PROVIDERS, UNFINISHED_AUTHORIZATION_STATUSES} from '../banking-sync.constants';
import {ownedBankAccountSql} from '../owned-rows-sql';
import {LastAccountSyncService, type SyncedPeriod} from '../sync/last-account-sync.service';
import {readRemovedBankPeriods} from '../sync/removed-bank-periods';
import {ImportedRowRecordsRegistry} from '../transactions/imported-row-records';
import {mergeRanges, withoutGaps} from './date-ranges';

export type CoverageOwner = Pick<Account, 'id'>;

export type CoveredDays = {days: DateRange[]; accounts: ReadonlyMap<string, DateRange[]>};

type AccountCoverage = {bankAccountId: string; source: DataCoverageSource; ranges: DateRange[]};

type StoredCoverage = {
	id: string;
	currency: string;
	currentBalanceType: string | null;
	removedBankPeriods: unknown;
	provider: string;
	syncCoveredFrom: string | null;
	syncCoveredThrough: string | null;
	fetchedThrough: string | null;
	firstDate: string | null;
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
				.addSelect('bank_account.currency', 'currency')
				.addSelect('bank_account.currentBalanceType', 'currentBalanceType')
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
				.andWhere(`NOT ${sqlHiddenAccount('bank_account')}`)
				.orderBy('connection.createdAt', 'DESC')
				.addOrderBy('bank_account.createdAt', 'ASC')
				.getRawMany<StoredCoverage>(),
			this.importedRowRecords.records.findImportCoverage(manager, owner.id),
		]);
		const breaks = await this.findBreaks(manager, owner.id, accounts);
		return accounts.map((account) => {
			const imported = imports.find(({bankAccountId}) => bankAccountId === account.id);
			const source: DataCoverageSource = account.provider === BANK_CONNECTION_PROVIDERS.FILE ? 'file' : 'sync';
			const through = newest([account.fetchedThrough, imported?.through ?? null]);
			if (!through) return {bankAccountId: account.id, source, ranges: []};
			const kept = readRemovedBankPeriods(account.removedBankPeriods);
			const from =
				oldest([account.firstDate, account.syncCoveredFrom, ...kept.map((period) => period.from)]) ?? through;
			const sync =
				account.syncCoveredFrom && account.syncCoveredThrough
					? {
							from: account.syncCoveredFrom,
							to: account.syncCoveredThrough < through ? account.syncCoveredThrough : through,
						}
					: null;
			const synced: DateRange[] = [
				...(sync ? [sync] : []),
				...kept.map((period) => ({from: period.from, to: period.through})),
			];
			const isSynced = (day: string) => synced.some(({from: first, to}) => first <= day && day <= to);
			const gaps = (imported?.gaps ?? []).map((gap) => ({
				from: isSynced(addDays(gap.from, -1)) ? gap.from : addDays(gap.from, 1),
				to: isSynced(addDays(gap.to, 1)) ? gap.to : addDays(gap.to, -1),
			}));
			gaps.push(...withoutGaps(breaks.get(account.id) ?? [], imported?.imports ?? []));
			const ranges = withoutGaps(mergeRanges([{from, to: through}], asOf), gaps);
			return {bankAccountId: account.id, source, ranges: mergeRanges([...ranges, ...synced], asOf)};
		});
	}

	private async findBreaks(
		manager: EntityManager,
		ownerId: Account['id'],
		accounts: readonly StoredCoverage[],
	): Promise<Map<BankAccount['id'], DateRange[]>> {
		const breaks = new Map<BankAccount['id'], DateRange[]>();
		for (const account of accounts) {
			const {id, syncCoveredFrom: coveredFrom, removedBankPeriods} = account;
			if (readRemovedBankPeriods(removedBankPeriods).length > 0) {
				const periods = await this.lastAccountSync.findEarlierPeriods(manager, ownerId, {
					...account,
					coveredFrom,
				});
				breaks.set(id, daysBetweenPeriods(periods, coveredFrom));
				continue;
			}
			if (!coveredFrom) continue;
			const lastSync = await this.lastAccountSync.findBefore(manager, {
				ownerId,
				bankAccountId: id,
				day: coveredFrom,
			});
			if (lastSync) breaks.set(id, [{from: addDays(lastSync.through, 1), to: addDays(coveredFrom, -1)}]);
		}
		return breaks;
	}
}

function daysBetweenPeriods(periods: readonly SyncedPeriod[], coveredFrom: string | null): DateRange[] {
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
