import {BadRequestException, Injectable} from '@nestjs/common';
import {InjectRepository} from '@nestjs/typeorm';
import {
	BANK_TRANSACTION_UNCATEGORIZED,
	type BankBalanceTrend,
	type BankBalanceTrendPeriod,
	type BankTransactionCashFlow,
	type BankTransactionCashFlowPeriod,
	type BankTransactionCategoryFilterValue,
	type BankTransactionDayTotals,
	type BankTransactionReviewCounts,
	type BankTransactionSummary,
	type BankTransactionSummaryCategory,
	type BankTransactionTotals,
	type CashFlowInterval,
	type HomeReadQuery,
	MIN_USUAL_PACE_MONTHS,
	type PeriodSpending,
	type PeriodSpendingCategory,
	type PeriodSpendingQuery,
	type Scopable,
	type ScopedBankTransactionSummary,
	type ScopedSpendingPace,
	type SpendingComparison,
	type SpendingPace,
} from '@wisp/contracts';
import {Repository, SelectQueryBuilder} from 'typeorm';

import {Account} from '@modules/account/account.entity';

import {
	BANKING_BALANCE_TREND_RANGE,
	BANKING_TRANSACTION_CASH_FLOW_RANGE,
	BANKING_TRANSACTION_SUMMARY_FUTURE_MONTH,
	PERIOD_SPENDING_FUTURE_PERIOD,
} from '../api/constants/banking-messages.constants';
import type {
	BankBalanceTrendQueryDto,
	BankTransactionCashFlowQueryDto,
} from '../api/dtos/bank-transaction-cash-flow-query.dto';
import type {BankTransactionTotalsQueryDto} from '../api/dtos/bank-transaction-query.dto';
import type {BankTransactionSummaryQueryDto} from '../api/dtos/bank-transaction-summary-query.dto';
import {BankTransaction} from '../bank-transaction.entity';
import {addDays} from '../banking.utils';
import {RecurringSeriesService} from '../recurring/recurring-series.service';
import {type ReportingOwner, totalsCurrency} from '../reporting-currency';
import {
	averageCents,
	daysInMonth,
	formatCents,
	nextPeriodStart,
	parseCents,
	periodStart,
	periodStarts,
	periodWindows,
} from '../summary/bank-transaction-summary';
import {type Report, isKnown, usualMonths} from '../summary/report-scope';
import {
	type ComparisonPeriods,
	NO_COMPARISONS,
	averageSpending,
	comparePeriod,
	compareSpending,
	isCompared,
	periodCoverage,
	periodEnd,
} from '../summary/spending-comparison';
import {buildHomePace, buildSpendingPace, summarizeBaseline} from '../summary/spending-pace';
import {convertEcbAmountSql, newestEcbRatePairSql} from './bank-transaction-amount-conversion.utils';
import {
	SQL_BASE_AMOUNT,
	SQL_CATEGORIZATION_FAILED,
	SQL_CATEGORIZING,
	SQL_CATEGORY_KEY,
	SQL_INCOME,
	SQL_MISSING_BASE_AMOUNT,
	SQL_OWN_TRANSFER_DEBIT,
	SQL_PERIOD_START,
	SQL_SPENDING,
	SQL_UNCATEGORIZED,
	SQL_WAITING,
	applyBankTransactionFilters,
	createOwnerScopedQuery,
	findFirstTransactionDate,
} from './bank-transaction-filters';
import {BANK_CONNECTION_PROVIDERS, BANK_CONNECTION_STATUSES} from './banking-sync.constants';
import {type CoverageOwner, DataCoverageService} from './data-coverage.service';
import {ReportScopeService} from './report-scope.service';

/** Keys whose month-to-month average says nothing useful. */
const NO_BASELINE_CATEGORIES = new Set<BankTransactionCategoryFilterValue>(['REFUND', BANK_TRANSACTION_UNCATEGORIZED]);

type FlowRow = {
	month: string;
	day: number;
	flow: 'SPENDING' | 'INCOME';
	category: BankTransactionCategoryFilterValue;
	amount: string;
	count: number;
};
/** Without a flow, the rows neither total counts. */
type MonthRow = Omit<FlowRow, 'flow' | 'amount'> & {
	ownTransfers: string;
	missingBaseAmount: number;
} & ({flow: FlowRow['flow']; amount: string} | {flow: null; amount: string | null});
type CategoryTotal = {cents: bigint; count: number};

type TotalsRow = {spending: string; income: string};

function toTotals(row: TotalsRow) {
	const spending = -BigInt(row.spending);
	const income = BigInt(row.income);
	return {spending: formatCents(spending), income: formatCents(income), net: formatCents(income - spending)};
}

@Injectable()
export class BankTransactionSummaryService {
	constructor(
		@InjectRepository(BankTransaction)
		private readonly bankTransactionRepository: Repository<BankTransaction>,
		private readonly recurringSeriesService: RecurringSeriesService,
		private readonly dataCoverageService: DataCoverageService,
		private readonly reportScopeService: ReportScopeService,
	) {}

	async getSpendingPace(
		owner: ReportingOwner & CoverageOwner,
		{asOf, scope}: Scopable<HomeReadQuery>,
	): Promise<SpendingPace | ScopedSpendingPace> {
		if (!scope) {
			return (await this.buildPace(owner, asOf, await this.reportScopeService.ownerWide(owner, asOf))).pace;
		}
		const report = await this.reportScopeService.scoped(owner, scope, asOf);
		const {pace, stored, missingBaseAmount} = await this.buildPace(owner, asOf, report);
		const start = `${pace.month}-01`;
		const period = {start, end: periodEnd(start, 'month')};
		return {
			...pace,
			...(!isKnown(report.count(period), stored) && {spending: null, income: null}),
			excluded: {missingBaseAmount},
			scope: report.describe(period, pace.usual ? `${pace.usual.months[0]}-01` : start),
		};
	}

	/** Days after the last covered day are not counted: their data has not come in. */
	private async buildPace(
		owner: ReportingOwner,
		asOf: string,
		report: Report,
	): Promise<{pace: SpendingPace; stored: boolean; missingBaseAmount: number}> {
		const month = asOf.slice(0, 7);
		const monthStart = `${month}-01`;
		const {lastCoveredDay, coveredDays} = report;
		const usual = usualMonths(report, month);
		const from = `${usual.oldest ?? month}-01`;
		// Through the last covered day; only the earlier months when it lies before this month.
		const to = lastCoveredDay && lastCoveredDay >= monthStart ? lastCoveredDay : addDays(monthStart, -1);
		const rows = from <= to ? await this.findMonthRows(owner.id, from, to, report.bankAccountIds) : [];
		const stored = new Set(rows.map((row) => row.month));

		const spending = new Map<string, Map<number, bigint>>();
		let income = 0n;
		let missingBaseAmount = 0;
		for (const row of rows) {
			if (row.month === month) missingBaseAmount += row.missingBaseAmount;
			if (!row.flow) continue;
			const cents = parseCents(row.amount);
			if (row.flow === 'INCOME') {
				if (row.month === month) income += cents;
				continue;
			}
			spending.set(row.month, addTo(spending.get(row.month) ?? new Map<number, bigint>(), row.day, -cents));
		}
		const pace = buildHomePace({
			month,
			asOf,
			lastCoveredDay,
			coveredDays,
			usualMonths: usual.known(stored),
			spending,
		});
		return {
			pace: {
				baseCurrency: totalsCurrency(owner),
				month,
				daysInMonth: daysInMonth(month),
				lastCoveredDay,
				daily: pace.daily,
				uncovered: pace.uncovered,
				spending: pace.daily.at(-1)?.cumulative ?? formatCents(0n),
				income: formatCents(income),
				usual: pace.usual,
			},
			stored: stored.has(month),
			missingBaseAmount,
		};
	}

	/**
	 * Days after the last covered day are not counted, so a period whose data stops inside it, like a running one, is
	 * compared through the same date of the earlier periods.
	 */
	async getPeriodSpending(
		owner: ReportingOwner & CoverageOwner,
		{interval, period, asOf}: PeriodSpendingQuery,
	): Promise<PeriodSpending> {
		const start = periodStart(period, interval);
		if (start > asOf) throw new BadRequestException(PERIOD_SPENDING_FUTURE_PERIOD);
		const [coveredDays, firstDate, spentBefore] = await Promise.all([
			this.dataCoverageService.findCoveredDays(owner, asOf),
			findFirstTransactionDate(this.bankTransactionRepository, owner.id),
			this.findSpendingCategories(owner.id, addDays(start, -1)),
		]);
		const compared = comparePeriod({interval, period, asOf}, coveredDays);
		const {end, through, periods} = compared;

		const categories = new Map<BankTransactionCategoryFilterValue, CategoryTotal>();
		const earlier = new Map<BankTransactionCategoryFilterValue, Map<string, bigint>>();
		const comparedTotal = new Map<string, bigint>();
		const whole = new Map<string, bigint>();
		let spending = 0n;
		for (const row of through ? await this.findFlows(owner.id, compared.from, through) : []) {
			if (row.flow === 'INCOME') continue;
			const cents = -parseCents(row.amount);
			const date = `${row.month}-${String(row.day).padStart(2, '0')}`;
			if (date >= start) {
				const total = categories.get(row.category) ?? {cents: 0n, count: 0};
				categories.set(row.category, {cents: total.cents + cents, count: total.count + row.count});
				spending += cents;
				continue;
			}
			const from = periodStart(date, interval);
			addTo(whole, from, cents);
			if (!isCompared(compared, date)) continue;
			addTo(comparedTotal, from, cents);
			earlier.set(row.category, addTo(earlier.get(row.category) ?? new Map<string, bigint>(), from, cents));
		}

		const spentOn = [...categories.entries()].filter(([, {cents}]) => cents !== 0n);
		const unspent = [...earlier.entries()].filter(
			([category]) => !NO_BASELINE_CATEGORIES.has(category) && !categories.get(category)?.cents,
		);
		return {
			baseCurrency: totalsCurrency(owner),
			interval,
			start,
			end,
			through,
			firstDate,
			lastCoveredDay: coveredDays.at(-1)?.to ?? null,
			comparisons: describeComparisons(periods, whole),
			total: compareSpending(spending, periods, comparedTotal),
			categories: spentOn.sort(compareCategories).map(([category, {cents, count}]): PeriodSpendingCategory => ({
				category,
				count,
				isNew: !NO_BASELINE_CATEGORIES.has(category) && !spentBefore.has(category),
				...compareSpending(
					cents,
					NO_BASELINE_CATEGORIES.has(category) ? NO_COMPARISONS : periods,
					earlier.get(category),
				),
			})),
			unspentCategories: unspent.map(([category, byPeriod]) => ({
				category,
				...compareSpending(0n, periods, byPeriod),
			})),
		};
	}

	async getSummary(
		owner: ReportingOwner & CoverageOwner,
		query: BankTransactionSummaryQueryDto & {scope?: undefined},
	): Promise<BankTransactionSummary>;
	async getSummary(
		owner: ReportingOwner & CoverageOwner,
		query: Scopable<BankTransactionSummaryQueryDto>,
	): Promise<BankTransactionSummary | ScopedBankTransactionSummary>;
	async getSummary(
		owner: ReportingOwner & CoverageOwner,
		{month, asOf, scope}: Scopable<BankTransactionSummaryQueryDto>,
	): Promise<BankTransactionSummary | ScopedBankTransactionSummary> {
		const start = `${month}-01`;
		if (asOf < start) throw new BadRequestException(BANKING_TRANSACTION_SUMMARY_FUTURE_MONTH);
		if (!scope) {
			return (await this.buildSummary(owner, {month, asOf}, await this.reportScopeService.ownerWide(owner, asOf)))
				.summary;
		}
		const report = await this.reportScopeService.scoped(owner, scope, asOf);
		const {summary, stored} = await this.buildSummary(owner, {month, asOf}, report);
		const period = {start, end: periodEnd(start, 'month')};
		if (!isKnown(report.count(period), stored)) {
			return {
				...summary,
				through: null,
				totals: {spending: null, income: null, net: null, ownTransfers: null},
				daily: [],
				baseline: {
					months: [],
					daily: [],
					spendingByThrough: null,
					spendingRangeByThrough: null,
					incomeByThrough: null,
				},
				scope: report.describe(period),
			};
		}
		return {...summary, scope: report.describe(period, `${summary.baseline.months.at(0) ?? month}-01`)};
	}

	/** Counted and compared through the last covered day, like `getPeriodSpending`. */
	private async buildSummary(
		owner: ReportingOwner,
		{month, asOf}: BankTransactionSummaryQueryDto,
		report: Report,
	): Promise<{summary: BankTransactionSummary; stored: boolean}> {
		const {id: accountId} = owner;
		const baseCurrency = totalsCurrency(owner);
		const monthDays = daysInMonth(month);
		const monthStart = `${month}-01`;
		const monthEnd = `${month}-${monthDays}`;
		const {through} = report.count({start: monthStart, end: monthEnd});
		const throughDay = through ? Number(through.slice(8)) : 0;
		const ended = through === monthEnd && monthEnd < asOf;

		const usual = usualMonths(report, month);
		// Without a covered day the range ends before it starts and finds nothing.
		const to = through ?? addDays(monthStart, -1);
		const from = `${(through && usual.oldest) ?? month}-01`;
		const rows = await this.findMonthRows(accountId, from, to, report.bankAccountIds);
		const stored = new Set(rows.map((row) => row.month));
		const completeMonths = through ? usual.known(stored) : [];
		const baselineMonths = completeMonths.length < MIN_USUAL_PACE_MONTHS ? [] : completeMonths;

		const daily = new Map<number, bigint>();
		const categories = new Map<BankTransactionCategoryFilterValue, CategoryTotal>();
		let income = 0n;
		let ownTransfers = 0n;
		let missingBaseAmount = 0;
		const baselineDaily = new Map(
			baselineMonths.map((baselineMonth) => [baselineMonth, new Map<number, bigint>()]),
		);
		const baselineCategories = new Map<BankTransactionCategoryFilterValue, Map<string, bigint>>();
		const baselineIncome = new Map<string, bigint>();

		for (const row of rows) {
			const viewed = row.month === month;
			if (viewed) {
				ownTransfers += parseCents(row.ownTransfers);
				missingBaseAmount += row.missingBaseAmount;
			}
			if (!row.flow) continue;
			const cents = parseCents(row.amount);
			if (row.flow === 'INCOME') {
				if (viewed) income += cents;
				else if (ended || row.day <= throughDay) addTo(baselineIncome, row.month, cents);
				continue;
			}
			const spending = -cents;
			if (viewed) {
				addTo(daily, row.day, spending);
				const total = categories.get(row.category) ?? {cents: 0n, count: 0};
				categories.set(row.category, {cents: total.cents + spending, count: total.count + row.count});
				continue;
			}
			const monthDaily = baselineDaily.get(row.month);
			// Months between the complete ones are read too.
			if (!monthDaily) continue;
			addTo(monthDaily, row.day, spending);
			if (ended || row.day <= throughDay) {
				const byMonth = baselineCategories.get(row.category) ?? new Map<string, bigint>();
				baselineCategories.set(row.category, addTo(byMonth, row.month, spending));
			}
		}

		const pace = buildSpendingPace({
			daysInMonth: monthDays,
			throughDay,
			daily,
			baseline: baselineMonths.map((baselineMonth) => ({
				days: daysInMonth(baselineMonth),
				daily: baselineDaily.get(baselineMonth)!,
			})),
		});
		const spending = [...daily.values()].reduce((sum, value) => sum + value, 0n);
		const baselineAverage = (byMonth: ReadonlyMap<string, bigint> | undefined) =>
			formatCents(averageCents(baselineMonths.map((baselineMonth) => byMonth?.get(baselineMonth) ?? 0n)));
		const hasBaseline = baselineMonths.length > 0;
		const usualSpending = () => {
			if (!hasBaseline) return null;
			if (!ended) return pace.baseline[throughDay - 1];
			return summarizeBaseline(
				baselineMonths.map((baselineMonth) =>
					[...baselineDaily.get(baselineMonth)!.values()].reduce((sum, value) => sum + value, 0n),
				),
			);
		};
		const compared = usualSpending();

		const summary: BankTransactionSummary = {
			month,
			through,
			daysInMonth: monthDays,
			baseCurrency,
			totals: {
				spending: formatCents(spending),
				income: formatCents(income),
				net: formatCents(income - spending),
				ownTransfers: formatCents(ownTransfers),
			},
			excluded: {missingBaseAmount},
			daily: pace.daily,
			baseline: {
				months: baselineMonths,
				daily: pace.baseline,
				spendingByThrough: compared?.average ?? null,
				spendingRangeByThrough:
					compared?.low != null && compared.high != null ? {low: compared.low, high: compared.high} : null,
				incomeByThrough: hasBaseline ? baselineAverage(baselineIncome) : null,
			},
			categories: [...categories.entries()]
				.sort(compareCategories)
				.map(([category, total]): BankTransactionSummaryCategory => ({
					category,
					spending: formatCents(total.cents),
					count: total.count,
					baselineAverage:
						hasBaseline && !NO_BASELINE_CATEGORIES.has(category)
							? baselineAverage(baselineCategories.get(category))
							: null,
				})),
		};
		return {summary, stored: stored.has(month)};
	}

	async getCashFlow(
		owner: ReportingOwner & CoverageOwner,
		{interval, from, to, asOf}: BankTransactionCashFlowQueryDto,
	): Promise<BankTransactionCashFlow> {
		const {id: accountId} = owner;
		const baseCurrency = totalsCurrency(owner);
		const starts = periodStarts(interval, from, to, asOf);
		if (!starts) throw new BadRequestException(BANKING_TRANSACTION_CASH_FLOW_RANGE);

		const [firstTransactionDate, coveredDays, rows] = await Promise.all([
			findFirstTransactionDate(this.bankTransactionRepository, accountId),
			this.dataCoverageService.findCoveredDays(owner, asOf),
			this.findPeriodFlows(accountId, interval, starts[0], to),
		]);
		const totals = new Map(rows.map((row) => [row.start, row]));
		const periods = periodWindows(interval, starts, to, asOf, firstTransactionDate).map(
			(window): BankTransactionCashFlowPeriod => {
				const spending = -parseCents(totals.get(window.start)?.spending ?? '0');
				const income = parseCents(totals.get(window.start)?.income ?? '0');
				return {
					...window,
					covered: periodCoverage(window.start, periodEnd(window.start, interval), coveredDays),
					spending: formatCents(spending),
					income: formatCents(income),
					net: formatCents(income - spending),
				};
			},
		);
		return {baseCurrency, interval, periods};
	}

	/**
	 * Combined balance of the owner's connected accounts at the end of each period, rebuilt from each
	 * account's current balance minus the transactions booked after that day. An account counts from its
	 * first booked transaction (or when it was added, if earlier); before that its balance is null.
	 * Foreign balances use the newest ECB rate on or before the period's end. The total is null when an
	 * account that has history by then cannot be converted, so a missing rate never reads as a drop.
	 * Only rows the reported balance holds are subtracted: those booked by the day it was reported, and booked
	 * rows made by that day however late the bank books them (a weekend card payment booked on Monday is in
	 * Sunday's balance). The reported and added days are the owner's, in their time zone; an imported balance keeps
	 * the day it stores. A day from the reported one on is that balance. A hidden account is listed with its balance
	 * but counts in no total; a period only hidden accounts have history by has a null total.
	 * Before an account's first day the same subtraction gives what it held when its history starts.
	 */
	async getBalanceTrend(
		owner: ReportingOwner,
		{interval, from, to, asOf}: BankBalanceTrendQueryDto,
	): Promise<BankBalanceTrend> {
		const {id: accountId} = owner;
		const baseCurrency = totalsCurrency(owner);
		const starts = periodStarts(interval, from, to, asOf);
		if (!starts) throw new BadRequestException(BANKING_BALANCE_TREND_RANGE);
		const windows = starts.map((start) => {
			const periodEnd = addDays(nextPeriodStart(start, interval), -1);
			return {start, periodEnd, end: periodEnd < to ? periodEnd : to};
		});

		const rows: Array<{
			id: string;
			end: string;
			balance: string | null;
			ownBalance: string | null;
			included: boolean;
			hidden: boolean;
			unknown: boolean;
		}> = await this.bankTransactionRepository.manager.query(
			`
			WITH accounts AS (
				SELECT a."id", a."currency", a."isHidden" AS "hidden", a."currentBalanceAmount" AS "current",
					-- A bank reports an instant, taken on the owner's day; an imported balance stores its day at midnight UTC.
					(a."balanceUpdatedAt" AT TIME ZONE CASE WHEN c."provider" = $6 THEN 'UTC' ELSE o."timeZone" END)::date
						AS "reported",
					-- Capped at the owner's today, so an account added late in their day counts today.
					LEAST(
						$5::date,
						(a."createdAt" AT TIME ZONE o."timeZone")::date,
						(SELECT MIN(t."bookingDate") FROM "bank_transactions" t WHERE t."bankAccountId" = a."id")
					) AS "first"
				FROM "bank_accounts" a
				JOIN "bank_connections" c ON c."id" = a."bankConnectionId"
				JOIN "accounts" o ON o."id" = c."accountId"
				WHERE c."accountId" = $1 AND c."status" = ANY($2::varchar[]) AND a."isActive"
					AND a."currentBalanceAmount" IS NOT NULL
			), native AS (
				SELECT a."id", a."currency", a."hidden", ends."end", ends."end" >= a."first" AS "included",
					-- Only an end some account has history by is listed.
					CASE WHEN ends."end" >= (SELECT MIN("first") FROM accounts) THEN a."current" - COALESCE((
						SELECT SUM(t."amount") FROM "bank_transactions" t
						WHERE t."bankAccountId" = a."id" AND t."bookingDate" > ends."end"
							AND (a."reported" IS NULL OR t."bookingDate" <= a."reported" OR (
								ends."end" < a."reported" AND t."transactionStatus" = 'BOOK'
								AND t."date" <= a."reported"
							))
					), 0) END AS "amount"
				FROM accounts a CROSS JOIN unnest($3::date[]) AS ends("end")
			)
			SELECT n."id", to_char(n."end", 'YYYY-MM-DD') AS "end", n."included", n."hidden",
				NOT n."included" AND NOT n."hidden" AND ROUND(n."amount", 2) <> 0 AS "unknown",
				CASE
					WHEN NOT n."included" THEN NULL
					WHEN n."currency" = $4::varchar THEN ROUND(n."amount", 2)
					ELSE ${convertEcbAmountSql('n."amount"', 'rate."source"', 'rate."base"')}
				END::text AS "balance",
				CASE WHEN n."included" THEN ROUND(n."amount", 2) END::text AS "ownBalance"
			FROM native n
			LEFT JOIN LATERAL (${newestEcbRatePairSql('n."currency"', '$4::varchar', 'n."end"')}) rate ON TRUE
			ORDER BY n."id"`,
			[
				accountId,
				[BANK_CONNECTION_STATUSES.AUTHORIZED, BANK_CONNECTION_STATUSES.EXPIRED],
				windows.map(({end}) => end),
				baseCurrency,
				asOf,
				BANK_CONNECTION_PROVIDERS.FILE,
			],
		);

		const byEnd = new Map<string, typeof rows>();
		for (const row of rows) {
			const group = byEnd.get(row.end);
			if (group) group.push(row);
			else byEnd.set(row.end, [row]);
		}
		const periods: BankBalanceTrendPeriod[] = [];
		for (const {start, periodEnd, end} of windows) {
			const accounts = byEnd.get(end) ?? [];
			if (!accounts.some((row) => row.included)) continue;
			// A hidden account keeps its own balance history, for its page, but counts in no total.
			const counted = accounts.filter((row) => row.included && !row.hidden);
			periods.push({
				start,
				end,
				complete: periodEnd < asOf && periodEnd <= to,
				total: counted.length > 0 ? sumBalances(counted) : null,
				unknownBalances: accounts.filter((row) => row.unknown).length,
				accounts: accounts.map((row) => ({id: row.id, balance: row.balance, ownBalance: row.ownBalance})),
			});
		}
		return {baseCurrency, interval, periods};
	}

	async getTotals(owner: ReportingOwner, {filter}: BankTransactionTotalsQueryDto): Promise<BankTransactionTotals> {
		const row = await (
			await this.createTotalsQuery(owner.id, filter)
		)
			.addSelect('COUNT(*)::int', 'count')
			.addSelect(`COUNT(*) FILTER (WHERE ${SQL_MISSING_BASE_AMOUNT})::int`, 'missingBaseAmount')
			.getRawOne<TotalsRow & {count: number; missingBaseAmount: number}>();
		return {
			baseCurrency: totalsCurrency(owner),
			...toTotals(row!),
			count: row!.count,
			excluded: {missingBaseAmount: row!.missingBaseAmount},
		};
	}

	async getDayTotals(
		owner: ReportingOwner,
		{filter}: BankTransactionTotalsQueryDto,
	): Promise<BankTransactionDayTotals> {
		const rows = await (
			await this.createTotalsQuery(owner.id, filter)
		)
			.addSelect(`to_char("transaction"."date", 'YYYY-MM-DD')`, 'date')
			.andWhere('"transaction"."date" IS NOT NULL')
			.groupBy('"transaction"."date"')
			.orderBy('"transaction"."date"', 'DESC')
			.getRawMany<TotalsRow & {date: string}>();
		return {baseCurrency: totalsCurrency(owner), days: rows.map((row) => ({date: row.date, ...toTotals(row)}))};
	}

	private async createTotalsQuery(accountId: Account['id'], filter: BankTransactionTotalsQueryDto['filter']) {
		const query = createOwnerScopedQuery(this.bankTransactionRepository, accountId);
		const recurringIds = filter?.recurringSeriesKey
			? await this.recurringSeriesService.findTransactionIds(accountId, filter.recurringSeriesKey)
			: undefined;
		applyBankTransactionFilters(query, filter, recurringIds);
		// Round each amount to minor units before summing; never convert monetary SQL results to Number.
		const cents = `ROUND(${SQL_BASE_AMOUNT} * 100)`;
		return query
			.select(`COALESCE(SUM(${cents}) FILTER (WHERE ${SQL_SPENDING}), 0)::text`, 'spending')
			.addSelect(`COALESCE(SUM(${cents}) FILTER (WHERE ${SQL_INCOME}), 0)::text`, 'income');
	}

	async getReviewCounts(accountId: Account['id']): Promise<BankTransactionReviewCounts> {
		const counts = await createOwnerScopedQuery(this.bankTransactionRepository, accountId)
			.select(`COUNT(*) FILTER (WHERE "transaction"."category" = 'NEEDS_REVIEW')::int`, 'needsReview')
			.addSelect(`COUNT(*) FILTER (WHERE ${SQL_CATEGORIZATION_FAILED})::int`, 'categorizationFailed')
			.addSelect(`COUNT(*) FILTER (WHERE ${SQL_CATEGORIZING})::int`, 'categorizing')
			.addSelect(`COUNT(*) FILTER (WHERE ${SQL_MISSING_BASE_AMOUNT})::int`, 'missingBaseAmount')
			.addSelect(`COUNT(*) FILTER (WHERE ${SQL_UNCATEGORIZED})::int`, 'uncategorized')
			.addSelect(`COUNT(*) FILTER (WHERE ${SQL_WAITING})::int`, 'waiting')
			.addSelect(
				`to_char(MIN("transaction"."categoryWaitingUntil") FILTER (WHERE ${SQL_WAITING}), 'YYYY-MM-DD')`,
				'waitingUntil',
			)
			.addSelect(
				`to_char(MAX("transaction"."categoryWaitingUntil") FILTER (WHERE ${SQL_WAITING}), 'YYYY-MM-DD')`,
				'waitingLast',
			)
			.getRawOne<BankTransactionReviewCounts>();
		return counts!;
	}

	/** Spending and income with a base amount, on the same filters a drill link sends, so every number reconciles with the list. */
	private createFlowQuery(accountId: string, from: string, to: string) {
		const query = createOwnerScopedQuery(this.bankTransactionRepository, accountId);
		applyBankTransactionFilters(query, {
			date: {from, to},
			baseAmount: 'PRESENT',
			cashFlows: ['SPENDING', 'INCOME'],
		});
		return query;
	}

	private findFlows(accountId: string, from: string, to: string): Promise<FlowRow[]> {
		return selectFlows(this.createFlowQuery(accountId, from, to)).getRawMany<FlowRow>();
	}

	/** Every row the list gives, in one statement: a total and what it leaves out agree while amounts are being converted. */
	private findMonthRows(
		accountId: string,
		from: string,
		to: string,
		bankAccountIds: Report['bankAccountIds'],
	): Promise<MonthRow[]> {
		const query = createOwnerScopedQuery(this.bankTransactionRepository, accountId, bankAccountIds);
		applyBankTransactionFilters(query, {date: {from, to}});
		return selectFlows(query)
			.addSelect(
				`ROUND(COALESCE(SUM(ABS(${SQL_BASE_AMOUNT})) FILTER (WHERE ${SQL_OWN_TRANSFER_DEBIT}), 0), 2)::text`,
				'ownTransfers',
			)
			.addSelect(`COUNT(*) FILTER (WHERE ${SQL_MISSING_BASE_AMOUNT})::int`, 'missingBaseAmount')
			.getRawMany<MonthRow>();
	}

	/** The categories with spending up to and including `to`. */
	private async findSpendingCategories(accountId: string, to: string) {
		const query = createOwnerScopedQuery(this.bankTransactionRepository, accountId);
		applyBankTransactionFilters(query, {date: {to}, cashFlows: ['SPENDING']});
		const rows = await query
			.select(SQL_CATEGORY_KEY, 'category')
			.distinct()
			.getRawMany<{category: BankTransactionCategoryFilterValue}>();
		return new Set(rows.map(({category}) => category));
	}

	private findPeriodFlows(accountId: string, interval: CashFlowInterval, from: string, to: string) {
		return this.createFlowQuery(accountId, from, to)
			.select(SQL_PERIOD_START, 'start')
			.addSelect(
				`ROUND(COALESCE(SUM(${SQL_BASE_AMOUNT}) FILTER (WHERE ${SQL_SPENDING}), 0), 2)::text`,
				'spending',
			)
			.addSelect(`ROUND(COALESCE(SUM(${SQL_BASE_AMOUNT}) FILTER (WHERE ${SQL_INCOME}), 0), 2)::text`, 'income')
			.setParameter('interval', interval)
			.groupBy('1')
			.getRawMany<{start: string; spending: string; income: string}>();
	}
}

/** One row per month, day, flow and category. */
function selectFlows(query: SelectQueryBuilder<BankTransaction>) {
	const counted = `${SQL_BASE_AMOUNT} IS NOT NULL`;
	return query
		.select(`to_char("transaction"."date", 'YYYY-MM')`, 'month')
		.addSelect('EXTRACT(DAY FROM "transaction"."date")::int', 'day')
		.addSelect(
			`CASE WHEN ${counted} AND ${SQL_SPENDING} THEN 'SPENDING' WHEN ${counted} AND ${SQL_INCOME} THEN 'INCOME' END`,
			'flow',
		)
		.addSelect(SQL_CATEGORY_KEY, 'category')
		.addSelect(`ROUND(SUM(${SQL_BASE_AMOUNT}), 2)::text`, 'amount')
		.addSelect('COUNT(*)::int', 'count')
		.groupBy('1')
		.addGroupBy('2')
		.addGroupBy('3')
		.addGroupBy('4');
}

function describeComparisons(
	periods: ComparisonPeriods,
	whole: ReadonlyMap<string, bigint>,
): PeriodSpending['comparisons'] {
	const describe = (comparison: SpendingComparison) => {
		const compared = periods[comparison];
		return compared && {periods: compared, wholePeriod: averageSpending(compared, whole)};
	};
	return {usual: describe('usual'), previous: describe('previous'), lastYear: describe('lastYear')};
}

function sumBalances(rows: Array<{balance: string | null}>): string | null {
	let cents = 0n;
	for (const {balance} of rows) {
		if (balance === null) return null;
		cents += parseCents(balance);
	}
	return formatCents(cents);
}

function addTo<K>(map: Map<K, bigint>, key: K, cents: bigint): Map<K, bigint> {
	return map.set(key, (map.get(key) ?? 0n) + cents);
}

function compareCategories(
	[leftKey, left]: [BankTransactionCategoryFilterValue, CategoryTotal],
	[rightKey, right]: [BankTransactionCategoryFilterValue, CategoryTotal],
) {
	const refundOrder = Number(leftKey === 'REFUND') - Number(rightKey === 'REFUND');
	if (refundOrder !== 0) return refundOrder;
	if (left.cents !== right.cents) return left.cents > right.cents ? -1 : 1;
	if (leftKey === rightKey) return 0;
	return leftKey < rightKey ? -1 : 1;
}
