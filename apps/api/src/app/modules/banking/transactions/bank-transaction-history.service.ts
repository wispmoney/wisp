import {Injectable} from '@nestjs/common';
import {
	type BankTransactionBreakdown,
	type BankTransactionBreakdownPart,
	type BankTransactionBreakdownPeriod,
	type BankTransactionBreakdownQuery,
	type BankTransactionCategory,
	type DateRange,
	type PeriodScopable,
	type ScopedBankTransactionBreakdown,
} from '@wisp/contracts';
import {DataSource} from 'typeorm';

import {addDays} from '@core/time/days';
import {Account} from '@modules/account/account.entity';

import {type ReportingOwner, totalsCurrency} from '../amount-conversion/reporting-currency';
import {sqlFinancialEvent} from '../bank-transaction-row-rules';
import {BankTransaction} from '../bank-transaction.entity';
import {formatCents, parseCents, periodStarts, periodWindows, windowsFrom} from '../reports/bank-transaction-summary';
import {MerchantSpendingService} from '../reports/merchant-spending.service';
import {type OneReading, fromOneReading} from '../reports/one-reading';
import {type Report, countWindow} from '../reports/report-scope';
import {
	type ReportOwner,
	ReportScopeService,
	chartRange,
	rangeRefusal,
	reportCalendar,
} from '../reports/report-scope.service';
import {
	SQL_BASE_AMOUNT,
	SQL_CATEGORY_KEY,
	SQL_INCOME,
	SQL_INCOME_SOURCE,
	SQL_MERCHANT_GROUP,
	SQL_SPENDING,
	applyBankTransactionFilters,
	createOwnerScopedQuery,
	findFirstTransactionDate,
	selectPeriodStart,
} from './bank-transaction-filters';

type PartRow = {start: string; key: string; amount: string; count: number};
type StoredRow = Omit<PartRow, 'key'> & {key: string | null; missingBaseAmount: number};
type SourceRow = {
	key: string;
	name: string;
	category: BankTransactionCategory | null;
	merchantGroupId: string | null;
};
type SourceDetails = Pick<BankTransactionBreakdownPart, 'label' | 'merchantLogoUrl' | 'category' | 'merchantGroupId'>;

const SQL_SOURCE_KEY = `COALESCE(${SQL_MERCHANT_GROUP}, ${SQL_INCOME_SOURCE})`;

const COUNTED_SQL: Record<BankTransactionBreakdownQuery['by'], string> = {
	category: SQL_SPENDING,
	source: SQL_INCOME,
	allCategories: `("transaction"."category" IS NOT NULL OR NOT ${sqlFinancialEvent('"transaction"')})`,
};

@Injectable()
export class BankTransactionHistoryService {
	constructor(
		private readonly dataSource: DataSource,
		private readonly merchantSpendingService: MerchantSpendingService,
		private readonly reportScopeService: ReportScopeService,
	) {}

	async getBreakdown(
		owner: ReportingOwner & ReportOwner,
		{scope, ...query}: PeriodScopable<BankTransactionBreakdownQuery, 'from' | 'to'>,
	): Promise<BankTransactionBreakdown | ScopedBankTransactionBreakdown> {
		const {interval, by, asOf} = query;
		const calendar = reportCalendar(owner, scope);
		const {from, to, first} = chartRange(query, scope, calendar);
		const starts = periodStarts(interval, from, to, asOf, calendar);
		if (!starts) throw rangeRefusal(scope, {interval, from, to, asOf});
		const range = {interval, by, to, asOf};
		if (!scope && by === 'allCategories') {
			const everyAccount = {bankAccountIds: undefined, calendar};
			const days = {from: starts[0], to};
			return fromOneReading(this.dataSource.manager, async (reading) => {
				const firstDate = await findFirstTransactionDate(reading.getRepository(BankTransaction), owner.id);
				return (await this.buildBreakdown(owner, range, starts, days, everyAccount, firstDate, reading))
					.breakdown;
			});
		}
		const firstDay = first ?? starts[0];
		const {report, description, breakdown, storedPeriods} = await fromOneReading(
			this.dataSource.manager,
			async (reading) => {
				const report = await this.reportScopeService.scoped(owner, scope, asOf, reading);
				const description = report.describe({start: firstDay, end: to});
				const days = {from: firstDay, to: description.through ?? addDays(firstDay, -1)};
				const built = await this.buildBreakdown(owner, range, starts, days, report, starts[0], reading);
				return {report, description, ...built};
			},
		);
		return {
			...breakdown,
			periods: windowsFrom(breakdown.periods, firstDay).map(({from: periodFrom, ...period}) => {
				const excluded = storedPeriods.get(period.start) ?? {missingBaseAmount: 0};
				const {known, ...counted} = countWindow(
					report,
					{...period, from: periodFrom},
					{interval, asOf},
					storedPeriods.has(period.start),
				);
				return {...period, ...counted, start: periodFrom, ...(!known && {total: null}), excluded};
			}),
			scope: description,
		};
	}

	private async buildBreakdown(
		owner: ReportingOwner,
		{interval, by, to, asOf}: Omit<BankTransactionBreakdownQuery, 'from'>,
		starts: readonly string[],
		days: DateRange,
		{bankAccountIds, calendar}: Pick<Report, 'bankAccountIds' | 'calendar'>,
		firstDate: string | null,
		reading: OneReading,
	): Promise<{breakdown: BankTransactionBreakdown; storedPeriods: ReadonlyMap<string, {missingBaseAmount: number}>}> {
		const {id: accountId} = owner;
		const baseCurrency = totalsCurrency(owner);
		const key = by === 'source' ? SQL_SOURCE_KEY : SQL_CATEGORY_KEY;
		const counted = COUNTED_SQL[by];
		const inParts = by === 'allCategories' ? counted : `(${counted} AND ${SQL_BASE_AMOUNT} IS NOT NULL)`;
		const storedQuery = () => {
			const query = createOwnerScopedQuery(reading.getRepository(BankTransaction), accountId, bankAccountIds);
			applyBankTransactionFilters(query, {date: days});
			return query;
		};
		const partsQuery = () => storedQuery().andWhere(inParts);

		const rows = await selectPeriodStart(storedQuery(), interval, calendar)
			.addSelect(`CASE WHEN ${inParts} THEN ${key} END`, 'key')
			.addSelect(`ROUND(COALESCE(SUM(${SQL_BASE_AMOUNT}), 0), 2)::text`, 'amount')
			.addSelect('COUNT(*)::int', 'count')
			.addSelect(`COUNT(*) FILTER (WHERE ${counted} AND ${SQL_BASE_AMOUNT} IS NULL)::int`, 'missingBaseAmount')
			.groupBy('1')
			.addGroupBy('2')
			.getRawMany<StoredRow>();
		const sources =
			by === 'source'
				? await partsQuery()
						.select(key, 'key')
						.addSelect(`mode() WITHIN GROUP (ORDER BY "transaction"."displayDescription")`, 'name')
						.addSelect(
							`(array_agg("transaction"."category" ORDER BY "transaction"."date" DESC, "transaction"."id" DESC))[1]`,
							'category',
						)
						.addSelect(`MIN(${SQL_MERCHANT_GROUP})`, 'merchantGroupId')
						.groupBy('1')
						.getRawMany<SourceRow>()
				: [];
		const details = await this.sourceDetails(accountId, sources, reading);
		const sign = by === 'category' ? -1n : 1n;
		const totalByStart = new Map<string, bigint>();
		const partsByStart = new Map<string, PartRow[]>();
		const storedPeriods = new Map<string, {missingBaseAmount: number}>();
		for (const {key: part, ...row} of rows) {
			const missing = storedPeriods.get(row.start)?.missingBaseAmount ?? 0;
			storedPeriods.set(row.start, {missingBaseAmount: missing + row.missingBaseAmount});
			if (part === null) continue;
			partsByStart.set(row.start, [...(partsByStart.get(row.start) ?? []), {...row, key: part}]);
			totalByStart.set(row.start, (totalByStart.get(row.start) ?? 0n) + sign * parseCents(row.amount));
		}

		const periods = periodWindows(interval, starts, to, asOf, firstDate, calendar).map(
			(window): BankTransactionBreakdownPeriod => {
				const periodParts = (partsByStart.get(window.start) ?? [])
					.map((row) => ({key: row.key, cents: sign * parseCents(row.amount), count: row.count}))
					.filter((part) => part.cents !== 0n || by === 'allCategories')
					.sort((left, right) => {
						if (left.cents !== right.cents) return left.cents > right.cents ? -1 : 1;
						return left.key < right.key ? -1 : 1;
					});
				return {
					...window,
					total: formatCents(totalByStart.get(window.start) ?? 0n),
					parts: periodParts.map((part) => ({
						key: part.key,
						label: part.key,
						amount: formatCents(part.cents),
						count: part.count,
						...details.get(part.key),
					})),
				};
			},
		);
		return {breakdown: {baseCurrency, interval, by, periods}, storedPeriods};
	}

	private async sourceDetails(
		accountId: Account['id'],
		sources: readonly SourceRow[],
		reading: OneReading,
	): Promise<Map<string, SourceDetails>> {
		const merchants = await this.merchantSpendingService.findNamesAndLogos(
			accountId,
			sources.flatMap(({merchantGroupId}) => merchantGroupId ?? []),
			reading,
		);
		return new Map(
			sources.map(({key, name, category, merchantGroupId}) => {
				const merchant = merchantGroupId ? merchants.get(merchantGroupId) : undefined;
				return [
					key,
					{
						label: merchant?.name ?? name,
						merchantLogoUrl: merchant?.logoUrl ?? null,
						category,
						merchantGroupId,
					},
				];
			}),
		);
	}
}
