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
import type {Report} from '../summary/report-scope';
import {periodCoverage, periodEnd} from '../summary/spending-comparison';
import {
	SQL_BASE_AMOUNT,
	SQL_CATEGORY_KEY,
	SQL_INCOME_SOURCE,
	SQL_MERCHANT_GROUP,
	SQL_PERIOD_START,
	applyBankTransactionFilters,
	createOwnerScopedQuery,
	findFirstTransactionDate,
} from './bank-transaction-filters';
import type {CoverageOwner} from './data-coverage.service';
import {MerchantSpendingService} from './merchant-spending.service';
import {ReportScopeService} from './report-scope.service';

type PartRow = {start: string; key: string; amount: string; count: number};
type SourceRow = {
	key: string;
	name: string;
	category: BankTransactionCategory | null;
	merchantGroupId: string | null;
};
type SourceDetails = Pick<BankTransactionBreakdownPart, 'label' | 'merchantLogoUrl' | 'category' | 'merchantGroupId'>;

/** A merchant is one source under all its names; income without a merchant group keeps its own. */
const SQL_SOURCE_KEY = `COALESCE(${SQL_MERCHANT_GROUP}, ${SQL_INCOME_SOURCE})`;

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
		const {interval, by, from, to, asOf} = query;
		const starts = periodStarts(interval, from, to, asOf);
		if (!starts) throw new BadRequestException(BANKING_TRANSACTION_BREAKDOWN_RANGE);
		if (!scope) return this.buildBreakdown(owner, query, starts, {from: starts[0], to});

		const report = await this.reportScopeService.scoped(owner, scope, asOf);
		const {bankAccountIds} = report;
		const description = report.describe({start: starts[0], end: to});
		const days = {from: starts[0], to: description.through ?? addDays(starts[0], -1)};
		const [breakdown, counts, countedPeriods] = await Promise.all([
			this.buildBreakdown(owner, query, starts, days, bankAccountIds),
			this.createBreakdownQuery(owner.id, {interval, by}, days, bankAccountIds)
				.select(SQL_PERIOD_START, 'start')
				.addSelect(`COUNT(*) FILTER (WHERE ${SQL_BASE_AMOUNT} IS NULL)::int`, 'missingBaseAmount')
				.groupBy('1')
				.getRawMany<{start: string; missingBaseAmount: number}>(),
			this.findCountedPeriods(owner.id, interval, days, bankAccountIds),
		]);
		const missingByStart = new Map(counts.map(({start, missingBaseAmount}) => [start, missingBaseAmount]));
		return {
			...breakdown,
			periods: breakdown.periods.map((period) => {
				const {start} = period;
				const end = period.end < days.to ? period.end : days.to;
				// Stored rows count on days no account covers; only a period with neither is unknown.
				const known = start <= days.to && (countedPeriods.has(start) || report.count({start, end}).covered);
				const excluded = {missingBaseAmount: missingByStart.get(start) ?? 0};
				if (!known) return {...period, complete: false, total: null, excluded};
				return {
					...period,
					end,
					complete:
						end === periodEnd(start, interval) &&
						end < asOf &&
						periodCoverage(start, end, report.coveredDays) === 'whole',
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
	): Promise<BankTransactionBreakdown> {
		const {id: accountId} = owner;
		const baseCurrency = totalsCurrency(owner);
		const key = by === 'source' ? SQL_SOURCE_KEY : SQL_CATEGORY_KEY;
		const flowQuery = () => {
			const query = this.createBreakdownQuery(accountId, {interval, by}, days, bankAccountIds);
			return by === 'allCategories' ? query : query.andWhere(`${SQL_BASE_AMOUNT} IS NOT NULL`);
		};

		const [historyStart, parts, sources] = await Promise.all([
			// A scoped report answers for every period asked for.
			bankAccountIds ? starts[0] : findFirstTransactionDate(this.bankTransactionRepository, accountId),
			flowQuery()
				.select(SQL_PERIOD_START, 'start')
				.addSelect(key, 'key')
				.addSelect(`ROUND(COALESCE(SUM(${SQL_BASE_AMOUNT}), 0), 2)::text`, 'amount')
				.addSelect('COUNT(*)::int', 'count')
				.groupBy('1')
				.addGroupBy('2')
				.getRawMany<PartRow>(),
			by === 'source'
				? flowQuery()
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
		for (const row of parts) {
			partsByStart.set(row.start, [...(partsByStart.get(row.start) ?? []), row]);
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
		return {baseCurrency, interval, by, periods};
	}

	/** The periods storing spending or income, whichever the breakdown is of, so its months are as known as the summary's. */
	private async findCountedPeriods(
		accountId: Account['id'],
		interval: BankTransactionBreakdownQueryDto['interval'],
		date: DateRange,
		bankAccountIds: Report['bankAccountIds'],
	): Promise<Set<string>> {
		const query = createOwnerScopedQuery(this.bankTransactionRepository, accountId, bankAccountIds);
		applyBankTransactionFilters(query, {date, cashFlows: ['SPENDING', 'INCOME']});
		const rows = await query
			.select(SQL_PERIOD_START, 'start')
			.distinct()
			.setParameter('interval', interval)
			.getRawMany<{start: string}>();
		return new Set(rows.map(({start}) => start));
	}

	/** Rows without a base-currency amount are among them. */
	private createBreakdownQuery(
		accountId: Account['id'],
		{interval, by}: Pick<BankTransactionBreakdownQueryDto, 'interval' | 'by'>,
		date: DateRange,
		bankAccountIds: Report['bankAccountIds'],
	) {
		const query = createOwnerScopedQuery(this.bankTransactionRepository, accountId, bankAccountIds);
		applyBankTransactionFilters(query, {
			date,
			...(by !== 'allCategories' && {cashFlows: [by === 'category' ? 'SPENDING' : 'INCOME']}),
		});
		if (by === 'allCategories') {
			// Every row the list's category filter matches: a category, else uncategorized unless a financial event.
			query.andWhere(`("transaction"."category" IS NOT NULL OR "transaction"."financialEventType" IS NULL)`);
		}
		return query.setParameter('interval', interval);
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
