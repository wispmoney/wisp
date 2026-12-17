import {BadRequestException, Injectable} from '@nestjs/common';
import {InjectRepository} from '@nestjs/typeorm';
import {
	type BankTransactionBreakdown,
	type BankTransactionBreakdownPart,
	type BankTransactionBreakdownPeriod,
	type BankTransactionCategory,
	type DateRange,
	type Scopable,
	type ScopedBankTransactionBreakdown,
} from '@wisp/contracts';
import {Repository} from 'typeorm';

import {Account} from '@modules/account/account.entity';

import {BANKING_TRANSACTION_BREAKDOWN_RANGE} from '../api/constants/banking-messages.constants';
import type {BankTransactionBreakdownQueryDto} from '../api/dtos/bank-transaction-breakdown-query.dto';
import {BankTransaction} from '../bank-transaction.entity';
import {addDays} from '../banking.utils';
import {type ReportingOwner, totalsCurrency} from '../reporting-currency';
import {formatCents, parseCents, periodStarts, periodWindows} from '../summary/bank-transaction-summary';
import {type Report, isKnown} from '../summary/report-scope';
import {periodCoverage, periodEnd} from '../summary/spending-comparison';
import {
	SQL_BASE_AMOUNT,
	SQL_CATEGORY_KEY,
	SQL_INCOME,
	SQL_INCOME_SOURCE,
	SQL_MERCHANT_GROUP,
	SQL_PERIOD_START,
	SQL_SPENDING,
	applyBankTransactionFilters,
	createOwnerScopedQuery,
	findFirstTransactionDate,
} from './bank-transaction-filters';
import type {CoverageOwner} from './data-coverage.service';
import {MerchantSpendingService} from './merchant-spending.service';
import {ReportScopeService} from './report-scope.service';

type PartRow = {start: string; key: string; amount: string; count: number};
/** Without a key, the rows the breakdown doesn't count. */
type StoredRow = Omit<PartRow, 'key'> & {key: string | null; missingBaseAmount: number};
type SourceRow = {
	key: string;
	name: string;
	category: BankTransactionCategory | null;
	merchantGroupId: string | null;
};
type SourceDetails = Pick<BankTransactionBreakdownPart, 'label' | 'merchantLogoUrl' | 'category' | 'merchantGroupId'>;

/** A merchant is one source under all its names; income without a merchant group keeps its own. */
const SQL_SOURCE_KEY = `COALESCE(${SQL_MERCHANT_GROUP}, ${SQL_INCOME_SOURCE})`;

/** The rows each breakdown is of, whether or not their amount is converted. */
const COUNTED_SQL: Record<BankTransactionBreakdownQueryDto['by'], string> = {
	category: SQL_SPENDING,
	source: SQL_INCOME,
	// Every row the list's category filter matches: a category, else uncategorized unless a financial event.
	allCategories: `("transaction"."category" IS NOT NULL OR "transaction"."financialEventType" IS NULL)`,
};

@Injectable()
export class BankTransactionHistoryService {
	constructor(
		@InjectRepository(BankTransaction)
		private readonly bankTransactionRepository: Repository<BankTransaction>,
		private readonly merchantSpendingService: MerchantSpendingService,
		private readonly reportScopeService: ReportScopeService,
	) {}

	async getBreakdown(
		owner: ReportingOwner & CoverageOwner,
		query: BankTransactionBreakdownQueryDto & {scope?: undefined},
	): Promise<BankTransactionBreakdown>;
	async getBreakdown(
		owner: ReportingOwner & CoverageOwner,
		query: Scopable<BankTransactionBreakdownQueryDto>,
	): Promise<BankTransactionBreakdown | ScopedBankTransactionBreakdown>;
	async getBreakdown(
		owner: ReportingOwner & CoverageOwner,
		{scope, ...query}: Scopable<BankTransactionBreakdownQueryDto>,
	): Promise<BankTransactionBreakdown | ScopedBankTransactionBreakdown> {
		const {interval, from, to, asOf} = query;
		const starts = periodStarts(interval, from, to, asOf);
		if (!starts) throw new BadRequestException(BANKING_TRANSACTION_BREAKDOWN_RANGE);
		if (!scope) return (await this.buildBreakdown(owner, query, starts, {from: starts[0], to})).breakdown;

		const report = await this.reportScopeService.scoped(owner, scope, asOf);
		const description = report.describe({start: starts[0], end: to});
		const days = {from: starts[0], to: description.through ?? addDays(starts[0], -1)};
		const {breakdown, missingByStart} = await this.buildBreakdown(
			owner,
			query,
			starts,
			days,
			report.bankAccountIds,
		);
		return {
			...breakdown,
			periods: breakdown.periods.map((period) => {
				const {start} = period;
				const end = period.end < days.to ? period.end : days.to;
				const excluded = {missingBaseAmount: missingByStart.get(start) ?? 0};
				if (!isKnown(report.count({start, end: period.end}), missingByStart.has(start)))
					return {...period, complete: false, total: null, excluded};
				return {
					...period,
					end,
					complete:
						end === periodEnd(start, interval) &&
						end < asOf &&
						periodCoverage(start, end, report.completeDays) === 'whole',
					excluded,
				};
			}),
			scope: description,
		};
	}

	/**
	 * Spending by category or income by source per month or year. Each period's total equals cash flow's for it:
	 * spending is net of refunds (a refund-only `REFUND` part is negative), own transfers and currency exchanges are
	 * left out, and rows without a base-currency amount are not counted. `allCategories` instead counts every row the
	 * list's category filter matches, in either direction, with its net base-currency amount.
	 */
	private async buildBreakdown(
		owner: ReportingOwner,
		{interval, by, to, asOf}: BankTransactionBreakdownQueryDto,
		starts: readonly string[],
		days: DateRange,
		bankAccountIds?: Report['bankAccountIds'],
	): Promise<{breakdown: BankTransactionBreakdown; missingByStart: ReadonlyMap<string, number>}> {
		const {id: accountId} = owner;
		const baseCurrency = totalsCurrency(owner);
		const key = by === 'source' ? SQL_SOURCE_KEY : SQL_CATEGORY_KEY;
		const counted = COUNTED_SQL[by];
		const inParts = by === 'allCategories' ? counted : `(${counted} AND ${SQL_BASE_AMOUNT} IS NOT NULL)`;
		const storedQuery = () => {
			const query = createOwnerScopedQuery(this.bankTransactionRepository, accountId, bankAccountIds);
			applyBankTransactionFilters(query, {date: days});
			return query.setParameter('interval', interval);
		};
		const partsQuery = () => storedQuery().andWhere(inParts);

		const [historyStart, rows, sources] = await Promise.all([
			// A scoped report answers for every period asked for.
			bankAccountIds ? starts[0] : findFirstTransactionDate(this.bankTransactionRepository, accountId),
			// One statement, so a total and what it leaves out agree while amounts are being converted.
			(bankAccountIds ? storedQuery() : partsQuery())
				.select(SQL_PERIOD_START, 'start')
				.addSelect(`CASE WHEN ${inParts} THEN ${key} END`, 'key')
				.addSelect(`ROUND(COALESCE(SUM(${SQL_BASE_AMOUNT}), 0), 2)::text`, 'amount')
				.addSelect('COUNT(*)::int', 'count')
				.addSelect(
					`COUNT(*) FILTER (WHERE ${counted} AND ${SQL_BASE_AMOUNT} IS NULL)::int`,
					'missingBaseAmount',
				)
				.groupBy('1')
				.addGroupBy('2')
				.getRawMany<StoredRow>(),
			by === 'source'
				? partsQuery()
						.select(key, 'key')
						.addSelect(`mode() WITHIN GROUP (ORDER BY "transaction"."displayDescription")`, 'name')
						.addSelect(
							`(array_agg("transaction"."category" ORDER BY "transaction"."date" DESC, "transaction"."id" DESC))[1]`,
							'category',
						)
						// A source's rows are all of one group or all of none.
						.addSelect(`MIN(${SQL_MERCHANT_GROUP})`, 'merchantGroupId')
						.groupBy('1')
						.getRawMany<SourceRow>()
				: Promise.resolve([]),
		]);
		const details = await this.sourceDetails(accountId, sources);
		// Spending sums are negative in the ledger; the breakdown reports them as positive amounts.
		const sign = by === 'category' ? -1n : 1n;
		// Base amounts have two decimals, so a period's total is exactly the sum of its parts.
		const totalByStart = new Map<string, bigint>();
		const partsByStart = new Map<string, PartRow[]>();
		const missingByStart = new Map<string, number>();
		for (const {key: part, ...row} of rows) {
			missingByStart.set(row.start, (missingByStart.get(row.start) ?? 0) + row.missingBaseAmount);
			if (part === null) continue;
			partsByStart.set(row.start, [...(partsByStart.get(row.start) ?? []), {...row, key: part}]);
			totalByStart.set(row.start, (totalByStart.get(row.start) ?? 0n) + sign * parseCents(row.amount));
		}

		const periods = periodWindows(interval, starts, to, asOf, historyStart).map(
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
		return {breakdown: {baseCurrency, interval, by, periods}, missingByStart};
	}

	/** A merchant has the name and logo its details panel shows; a source without one has its most common name. */
	private async sourceDetails(
		accountId: Account['id'],
		sources: readonly SourceRow[],
	): Promise<Map<string, SourceDetails>> {
		const merchants = await this.merchantSpendingService.findNamesAndLogos(
			accountId,
			sources.flatMap(({merchantGroupId}) => merchantGroupId ?? []),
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
