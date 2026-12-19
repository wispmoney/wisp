import {BadRequestException, Injectable} from '@nestjs/common';
import {InjectRepository} from '@nestjs/typeorm';
import {
	type BankBalanceTrend,
	type BankBalanceTrendPeriod,
	type BankBalanceTrendQuery,
	type BankTransactionCashFlow,
	type BankTransactionCashFlowPeriod,
	type BankTransactionCashFlowQuery,
	type BankTransactionCategoryFilterValue,
	type BankTransactionCounts,
	type BankTransactionDayTotals,
	type BankTransactionReviewCounts,
	type BankTransactionSummary,
	type BankTransactionSummaryCategory,
	type BankTransactionSummaryQuery,
	type BankTransactionTotals,
	type CashFlowInterval,
	type DateRange,
	type HomeReadQuery,
	type PeriodComparisons,
	type PeriodScopable,
	type PeriodSpending,
	type PeriodSpendingCategory,
	type PeriodSpendingQuery,
	type Scopable,
	type ScopedBankBalanceTrend,
	type ScopedBankTransactionCashFlow,
	type ScopedBankTransactionCashFlowPeriod,
	type ScopedBankTransactionSummary,
	type ScopedPeriodSpending,
	type ScopedSpendingPace,
	type SpendingComparison,
	type SpendingPace,
	type UsualPace,
} from '@wisp/contracts';
import {Repository, SelectQueryBuilder} from 'typeorm';

import {Account} from '@modules/account/account.entity';

import {
	BANKING_BALANCE_TREND_RANGE,
	BANKING_TRANSACTION_CASH_FLOW_RANGE,
	BANKING_TRANSACTION_SUMMARY_FUTURE_MONTH,
	PERIOD_SPENDING_FUTURE_PERIOD,
} from '../api/constants/banking-messages.constants';
import type {BankTransactionTotalsQueryDto} from '../api/dtos/bank-transaction-query.dto';
import {BankTransaction} from '../bank-transaction.entity';
import {addDays} from '../banking.utils';
import {RecurringSeriesService} from '../recurring/recurring-series.service';
import {type ReportingOwner, totalsCurrency} from '../reporting-currency';
import {
	addTo,
	formatCents,
	parseCents,
	periodEnd,
	periodStarts,
	periodWindows,
	sumCents,
	windowsFrom,
} from '../summary/bank-transaction-summary';
import {
	CALENDAR_MONTHS,
	type PeriodGrid,
	comparedDay,
	comparedLength,
	dayOfPeriod,
	monthStart,
	periodEndIn,
	periodGrid,
	periodLength,
} from '../summary/calendar';
import {
	type ComparedStarts,
	type Report,
	averagedPeriods,
	compareReportPeriod,
	countWindow,
	isKnown,
	knownComparedStarts,
} from '../summary/report-scope';
import {
	type ComparedPeriod,
	type ComparisonPeriods,
	NO_BASELINE_CATEGORIES,
	NO_COMPARISONS,
	averageSpending,
	comparePeriod,
	compareSpending,
	comparedStarts,
	isCompared,
	lastCoveredDayIn,
	periodCoverage,
} from '../summary/spending-comparison';
import {buildHomePace, buildSpendingPace, comparedPaces, summarizeBaseline} from '../summary/spending-pace';
import {convertEcbAmountSql, newestEcbRatePairSql} from './bank-transaction-amount-conversion.utils';
import {
	SQL_BASE_AMOUNT,
	SQL_BASE_AMOUNT_CENTS,
	SQL_CATEGORIZATION_FAILED,
	SQL_CATEGORIZING,
	SQL_CATEGORY_KEY,
	SQL_HAS_BASE_AMOUNT,
	SQL_HIDDEN_ACCOUNT,
	SQL_INCOME,
	SQL_MISSING_BASE_AMOUNT,
	SQL_NO_USABLE_CATEGORY,
	SQL_OWN_TRANSFER_DEBIT,
	SQL_SPENDING,
	SQL_UNCATEGORIZED,
	SQL_WAITING,
	applyBankTransactionFilters,
	createOwnerScopedQuery,
	findFirstTransactionDate,
	selectPeriodStart,
} from './bank-transaction-filters';
import {BANK_CONNECTION_PROVIDERS, BANK_CONNECTION_STATUSES} from './banking-sync.constants';
import {DataCoverageService} from './data-coverage.service';
import {
	type PeriodKeys,
	type ReportOwner,
	ReportScopeService,
	askedPeriod,
	chartRange,
	reportCalendar,
	reportPeriod,
} from './report-scope.service';

type DayRow = {
	date: string;
	category: BankTransactionCategoryFilterValue;
	count: number;
	ownTransfers: string;
	missingBaseAmount: number;
	missingSpendingBaseAmount: number;
} & ({flow: 'SPENDING' | 'INCOME'; amount: string} | {flow: null; amount: string | null});
type CategoryTotal = {cents: bigint; count: number};

type TotalsRow = {spending: string; income: string};
const NO_TOTALS: TotalsRow = {spending: '0', income: '0'};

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
		owner: ReportingOwner & ReportOwner,
		{asOf, scope}: Scopable<HomeReadQuery>,
	): Promise<SpendingPace | ScopedSpendingPace> {
		if (!scope) {
			const {grid, start} = reportPeriod(undefined, CALENDAR_MONTHS, asOf, asOf);
			const {pace} = await this.buildPace(owner, asOf, await this.reportScopeService.ownerWide(owner, asOf), {
				grid,
				start,
				compare: false,
			});
			const {comparisons: _comparisons, ...unscoped} = pace;
			return {...unscoped, usual: pace.usual && withoutPeriods(pace.usual)};
		}
		const report = await this.reportScopeService.scoped(owner, scope, asOf);
		const {grid, start, end} = reportPeriod(scope, report.calendar, asOf, asOf);
		const {pace, stored, missingBaseAmount, oldest} = await this.buildPace(owner, asOf, report, {
			grid,
			start,
			compare: true,
		});
		const period = {start, end};
		const known = isKnown(report.count(period), stored);
		return {
			...pace,
			...(!known && {spending: null, income: null, comparisons: NO_COMPARED_PACES}),
			interval: grid.interval,
			...period,
			excluded: {missingBaseAmount},
			scope: report.describe(period, known ? oldest : (pace.usual?.periods[0] ?? start)),
		};
	}

	private async buildPace(
		owner: ReportingOwner,
		asOf: string,
		report: Report,
		{grid, start, compare}: {grid: PeriodGrid; start: string; compare: boolean},
	): Promise<{
		pace: Omit<SpendingPace, 'usual'> & Pick<ScopedSpendingPace, 'usual' | 'comparisons'>;
		stored: boolean;
		missingBaseAmount: number;
		oldest: string;
	}> {
		const {lastCoveredDay, coveredDays} = report;
		const through = lastCoveredDayIn({start, end: periodEndIn(grid, start)}, lastCoveredDay);
		const to = through ?? addDays(start, -1);
		const {rows, usual, compared, stored} = await this.readPeriods(owner.id, report, {grid, start, to, compare});

		const spending = new Map<string, Map<number, bigint>>();
		let income = 0n;
		let missingBaseAmount = 0;
		for (const row of rows) {
			const rowStart = grid.startOf(row.date);
			if (rowStart === start) missingBaseAmount += row.missingBaseAmount;
			if (!row.flow) continue;
			const cents = parseCents(row.amount);
			if (row.flow === 'INCOME') {
				if (rowStart === start) income += cents;
				continue;
			}
			const byDay = spending.get(rowStart) ?? new Map<number, bigint>();
			spending.set(rowStart, addTo(byDay, comparedDay(grid, start, row.date), -cents));
		}
		const pace = buildHomePace({grid, start, asOf, lastCoveredDay, coveredDays, usualStarts: usual, spending});
		const throughDay = through ? dayOfPeriod(start, through) : 0;
		return {
			pace: {
				baseCurrency: totalsCurrency(owner),
				month: start.slice(0, 7),
				daysInMonth: periodLength(grid, start),
				lastCoveredDay,
				daily: pace.daily,
				uncovered: pace.uncovered,
				spending: pace.daily.at(-1)?.cumulative ?? formatCents(0n),
				income: formatCents(income),
				usual: pace.usual,
				comparisons: comparedPaces({grid, start, throughDay}, compared, spending),
			},
			stored,
			missingBaseAmount,
			oldest: oldestStart(start, pace.usual?.periods ?? [], compared),
		};
	}

	async getPeriodSpending(
		owner: ReportingOwner & ReportOwner,
		query: PeriodSpendingQuery & {scope?: undefined},
	): Promise<PeriodSpending>;
	async getPeriodSpending(
		owner: ReportingOwner & ReportOwner,
		query: PeriodScopable<PeriodSpendingQuery, PeriodKeys>,
	): Promise<PeriodSpending | ScopedPeriodSpending>;
	async getPeriodSpending(
		owner: ReportingOwner & ReportOwner,
		{scope, ...own}: PeriodScopable<PeriodSpendingQuery, PeriodKeys>,
	): Promise<PeriodSpending | ScopedPeriodSpending> {
		const query = askedPeriod(own, scope);
		const {period, asOf} = query;
		const grid = periodGrid(query, reportCalendar(owner, scope));
		const start = grid.startOf(period);
		if (start > asOf) throw new BadRequestException(PERIOD_SPENDING_FUTURE_PERIOD);
		if (!scope) {
			const [report, history] = await Promise.all([
				this.reportScopeService.ownerWide(owner, asOf),
				this.findSpendingHistory(owner.id, start),
			]);
			const compared = comparePeriod({grid, period, asOf}, report.coveredDays);
			const {from, through} = compared;
			const rows = through ? await this.findDayRows(owner.id, from, through, undefined) : [];
			return this.buildPeriodSpending(owner, compared, rows, report.lastCoveredDay, history);
		}

		const report = await this.reportScopeService.scoped(owner, scope, asOf);
		const {bankAccountIds} = report;
		const readRows = async () => {
			const {known, ...compared} = await compareReportPeriod(report, {grid, period, asOf}, (periods) =>
				this.reportScopeService.findStoredPeriods(owner.id, report, periods),
			);
			const {from, through} = compared;
			const rows = through ? await this.findDayRows(owner.id, from, through, bankAccountIds) : [];
			return {known, compared, rows};
		};
		const [{known, compared, rows}, history] = await Promise.all([
			readRows(),
			this.findSpendingHistory(owner.id, start, bankAccountIds),
		]);
		const spending = this.buildPeriodSpending(
			owner,
			compared,
			rows,
			report.lastCoveredDay,
			history,
			bankAccountIds,
		);
		const missingBaseAmount = rows
			.filter((row) => row.date >= start)
			.reduce((count, row) => count + row.missingSpendingBaseAmount, 0);
		return {
			...spending,
			...(!known && {total: {spending: null, usual: null, previous: null, lastYear: null}}),
			excluded: {missingBaseAmount},
			scope: report.describe({start, end: compared.end}, compared.from),
		};
	}

	private buildPeriodSpending(
		owner: ReportingOwner,
		compared: ComparedPeriod,
		rows: readonly DayRow[],
		lastCoveredDay: string | null,
		{firstDate, spentBefore}: SpendingHistory,
		bankAccountIds?: Report['bankAccountIds'],
	): PeriodSpending {
		const {interval, grid, start, end, through, periods} = compared;

		const categories = new Map<BankTransactionCategoryFilterValue, CategoryTotal>();
		const earlier = new Map<BankTransactionCategoryFilterValue, Map<string, bigint>>();
		const comparedTotal = new Map<string, bigint>();
		const whole = new Map<string, bigint>();
		const comparedPeriods = bankAccountIds === undefined ? undefined : comparedStarts(periods);
		let spending = 0n;
		for (const row of rows) {
			if (row.flow !== 'SPENDING') continue;
			const cents = -parseCents(row.amount);
			const {date} = row;
			if (date >= start) {
				const total = categories.get(row.category) ?? {cents: 0n, count: 0};
				categories.set(row.category, {cents: total.cents + cents, count: total.count + row.count});
				spending += cents;
				continue;
			}
			const from = grid.startOf(date);
			addTo(whole, from, cents);
			if ((comparedPeriods && !comparedPeriods.has(from)) || !isCompared(compared, date)) continue;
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
			lastCoveredDay,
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
		owner: ReportingOwner & ReportOwner,
		query: BankTransactionSummaryQuery & {scope?: undefined},
	): Promise<BankTransactionSummary>;
	async getSummary(
		owner: ReportingOwner & ReportOwner,
		query: PeriodScopable<BankTransactionSummaryQuery, 'month'>,
	): Promise<BankTransactionSummary | ScopedBankTransactionSummary>;
	async getSummary(
		owner: ReportingOwner & ReportOwner,
		{month, asOf, scope}: PeriodScopable<BankTransactionSummaryQuery, 'month'>,
	): Promise<BankTransactionSummary | ScopedBankTransactionSummary> {
		const calendar = reportCalendar(owner, scope);
		const {grid, start, end} = reportPeriod(scope, calendar, asOf, month ? monthStart(month, calendar) : asOf);
		if (asOf < start) throw new BadRequestException(BANKING_TRANSACTION_SUMMARY_FUTURE_MONTH);
		if (!scope) {
			const report = await this.reportScopeService.ownerWide(owner, asOf);
			return (await this.buildSummary(owner, {grid, start, asOf, compare: false}, report)).summary;
		}
		const report = await this.reportScopeService.scoped(owner, scope, asOf);
		const {summary, usual, comparisons, oldest, stored} = await this.buildSummary(
			owner,
			{grid, start, asOf, compare: true},
			report,
		);
		const period = {start, end};
		const scoped = {interval: grid.interval, ...period};
		if (!isKnown(report.count(period), stored)) {
			return {
				...summary,
				...scoped,
				through: null,
				totals: {spending: null, income: null, net: null, ownTransfers: null},
				daily: [],
				baseline: {
					months: [],
					periods: [],
					daily: [],
					spendingByThrough: null,
					spendingRangeByThrough: null,
					incomeByThrough: null,
				},
				comparisons: NO_COMPARED_PACES,
				scope: report.describe(period),
			};
		}
		return {
			...summary,
			...scoped,
			baseline: {...summary.baseline, periods: usual},
			comparisons,
			scope: report.describe(period, oldest),
		};
	}

	private async buildSummary(
		owner: ReportingOwner,
		{grid, start, asOf, compare}: {grid: PeriodGrid; start: string; asOf: string; compare: boolean},
		report: Report,
	): Promise<{
		summary: BankTransactionSummary;
		usual: string[];
		comparisons: PeriodComparisons;
		oldest: string;
		stored: boolean;
	}> {
		const {id: accountId} = owner;
		const baseCurrency = totalsCurrency(owner);
		const periodDays = periodLength(grid, start);
		const end = periodEndIn(grid, start);
		const {through} = report.count({start, end});
		const throughDay = through ? dayOfPeriod(start, through) : 0;
		const ended = through === end && end < asOf;

		const {
			rows,
			usual: baselinePeriods,
			compared: comparedStarts,
			stored,
		} = through
			? await this.readPeriods(accountId, report, {grid, start, to: through, compare})
			: {rows: [], usual: [], compared: NOT_COMPARED, stored: false};

		const daily = new Map<number, bigint>();
		const categories = new Map<BankTransactionCategoryFilterValue, CategoryTotal>();
		let income = 0n;
		let ownTransfers = 0n;
		let missingBaseAmount = 0;
		const baselineDaily = new Map(baselinePeriods.map((earlier) => [earlier, new Map<number, bigint>()]));
		const baselineCategories = new Map<BankTransactionCategoryFilterValue, Map<string, bigint>>();
		const baselineIncome = new Map<string, bigint>();
		const comparedDaily = new Map(
			[comparedStarts.previous, comparedStarts.lastYear].flatMap((earlier) =>
				earlier ? [[earlier, new Map<number, bigint>()] as const] : [],
			),
		);

		for (const row of rows) {
			const rowStart = grid.startOf(row.date);
			const day = comparedDay(grid, start, row.date);
			const viewed = rowStart === start;
			if (viewed) {
				ownTransfers += parseCents(row.ownTransfers);
				missingBaseAmount += row.missingBaseAmount;
			}
			if (!row.flow) continue;
			const cents = parseCents(row.amount);
			if (row.flow === 'INCOME') {
				if (viewed) income += cents;
				else if (ended || day <= throughDay) addTo(baselineIncome, rowStart, cents);
				continue;
			}
			const spending = -cents;
			if (viewed) {
				addTo(daily, day, spending);
				const total = categories.get(row.category) ?? {cents: 0n, count: 0};
				categories.set(row.category, {cents: total.cents + spending, count: total.count + row.count});
				continue;
			}
			const comparedDays = comparedDaily.get(rowStart);
			if (comparedDays) addTo(comparedDays, day, spending);
			const periodDaily = baselineDaily.get(rowStart);
			if (!periodDaily) continue;
			addTo(periodDaily, day, spending);
			if (ended || day <= throughDay) {
				const byPeriod = baselineCategories.get(row.category) ?? new Map<string, bigint>();
				baselineCategories.set(row.category, addTo(byPeriod, rowStart, spending));
			}
		}

		const pace = buildSpendingPace({
			daysInMonth: periodDays,
			throughDay,
			daily,
			baseline: baselinePeriods.map((earlier) => ({
				days: comparedLength(grid, start, earlier),
				daily: baselineDaily.get(earlier)!,
			})),
		});
		const spending = sumCents(daily.values());
		const hasBaseline = baselinePeriods.length > 0;
		const usualSpending = () => {
			if (!hasBaseline) return null;
			if (!ended) return pace.baseline[throughDay - 1];
			return summarizeBaseline(baselinePeriods.map((earlier) => sumCents(baselineDaily.get(earlier)!.values())));
		};
		const compared = usualSpending();

		const summary: BankTransactionSummary = {
			month: start.slice(0, 7),
			through,
			daysInMonth: periodDays,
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
				months: grid.interval === 'month' ? baselinePeriods.map((earlier) => earlier.slice(0, 7)) : [],
				daily: pace.baseline,
				spendingByThrough: compared?.average ?? null,
				spendingRangeByThrough:
					compared?.low != null && compared.high != null ? {low: compared.low, high: compared.high} : null,
				incomeByThrough: hasBaseline ? averageSpending(baselinePeriods, baselineIncome) : null,
			},
			categories: [...categories.entries()]
				.sort(compareCategories)
				.map(([category, total]): BankTransactionSummaryCategory => ({
					category,
					spending: formatCents(total.cents),
					count: total.count,
					baselineAverage:
						hasBaseline && !NO_BASELINE_CATEGORIES.has(category)
							? averageSpending(baselinePeriods, baselineCategories.get(category))
							: null,
				})),
		};
		return {
			summary,
			usual: baselinePeriods,
			comparisons: comparedPaces({grid, start, throughDay}, comparedStarts, comparedDaily),
			oldest: oldestStart(start, baselinePeriods, comparedStarts),
			stored,
		};
	}

	async getCashFlow(
		owner: ReportingOwner & ReportOwner,
		query: BankTransactionCashFlowQuery & {scope?: undefined},
	): Promise<BankTransactionCashFlow>;
	async getCashFlow(
		owner: ReportingOwner & ReportOwner,
		query: PeriodScopable<BankTransactionCashFlowQuery, 'from' | 'to'>,
	): Promise<BankTransactionCashFlow | ScopedBankTransactionCashFlow>;
	async getCashFlow(
		owner: ReportingOwner & ReportOwner,
		{scope, ...query}: PeriodScopable<BankTransactionCashFlowQuery, 'from' | 'to'>,
	): Promise<BankTransactionCashFlow | ScopedBankTransactionCashFlow> {
		const {interval, asOf} = query;
		const calendar = reportCalendar(owner, scope);
		const {from, to, first} = chartRange(query, scope, calendar);
		const starts = periodStarts(interval, from, to, asOf, calendar);
		if (!starts) throw new BadRequestException(BANKING_TRANSACTION_CASH_FLOW_RANGE);
		if (!scope) return this.buildCashFlow(owner, {interval, to, asOf}, starts);

		const report = await this.reportScopeService.scoped(owner, scope, asOf);
		const firstDay = first ?? starts[0];
		const description = report.describe({start: firstDay, end: to});
		const days = {from: firstDay, to: description.through ?? addDays(firstDay, -1)};
		const rows = await this.findPeriodRows(owner.id, interval, days, report);
		const byStart = new Map(rows.map((row) => [row.start, row]));
		const windows = windowsFrom(periodWindows(interval, starts, to, asOf, starts[0], calendar), firstDay);
		return {
			baseCurrency: totalsCurrency(owner),
			interval,
			periods: windows.map(({from: windowFrom, ...window}): ScopedBankTransactionCashFlowPeriod => {
				const row = byStart.get(window.start);
				const {known, ...counted} = countWindow(
					report,
					{...window, from: windowFrom},
					{interval, asOf},
					row !== undefined,
				);
				return {
					...window,
					...counted,
					start: windowFrom,
					covered: periodCoverage(
						window.start,
						periodEnd(window.start, interval, calendar),
						report.coveredDays,
					),
					...(known ? toTotals(row ?? NO_TOTALS) : {spending: null, income: null, net: null}),
					excluded: {missingBaseAmount: row?.missingBaseAmount ?? 0},
				};
			}),
			scope: description,
		};
	}

	private async buildCashFlow(
		owner: ReportingOwner & ReportOwner,
		{interval, to, asOf}: Pick<BankTransactionCashFlowQuery, 'interval' | 'to' | 'asOf'>,
		starts: readonly string[],
	): Promise<BankTransactionCashFlow> {
		const {id: accountId} = owner;
		const baseCurrency = totalsCurrency(owner);

		const [firstTransactionDate, coveredDays, rows] = await Promise.all([
			findFirstTransactionDate(this.bankTransactionRepository, accountId),
			this.dataCoverageService.findCoveredDays(owner, asOf),
			this.findPeriodRows(
				accountId,
				interval,
				{from: starts[0], to},
				{bankAccountIds: undefined, calendar: CALENDAR_MONTHS},
			),
		]);
		const totals = new Map(rows.map((row) => [row.start, row]));
		const periods = periodWindows(interval, starts, to, asOf, firstTransactionDate).map(
			(window): BankTransactionCashFlowPeriod => ({
				...window,
				covered: periodCoverage(window.start, periodEnd(window.start, interval), coveredDays),
				...toTotals(totals.get(window.start) ?? NO_TOTALS),
			}),
		);
		return {baseCurrency, interval, periods};
	}

	async getBalanceTrend(
		owner: ReportingOwner & ReportOwner,
		query: BankBalanceTrendQuery & {scope?: undefined},
	): Promise<BankBalanceTrend>;
	async getBalanceTrend(
		owner: ReportingOwner & ReportOwner,
		query: PeriodScopable<BankBalanceTrendQuery, 'from' | 'to'>,
	): Promise<BankBalanceTrend | ScopedBankBalanceTrend>;
	async getBalanceTrend(
		owner: ReportingOwner & ReportOwner,
		{scope, ...query}: PeriodScopable<BankBalanceTrendQuery, 'from' | 'to'>,
	): Promise<BankBalanceTrend | ScopedBankBalanceTrend> {
		const {interval, asOf} = query;
		const calendar = reportCalendar(owner, scope);
		const {from, to, first} = chartRange(query, scope, calendar);
		const starts = periodStarts(interval, from, to, asOf, calendar);
		if (!starts) throw new BadRequestException(BANKING_BALANCE_TREND_RANGE);
		if (!scope) return this.buildBalanceTrend(owner, {interval, asOf}, starts, to);

		const report = await this.reportScopeService.scoped(owner, scope, asOf);
		const firstDay = first ?? starts[0];
		const description = report.describe({start: firstDay, end: to});
		const {through} = description;
		const trend = through
			? await this.buildBalanceTrend(
					owner,
					{interval, asOf},
					starts.filter((start) => start <= through),
					through,
					report,
				)
			: {baseCurrency: totalsCurrency(owner), interval, periods: []};
		return {
			...trend,
			periods: windowsFrom(trend.periods, firstDay).map(({from: start, ...period}) => ({...period, start})),
			scope: description,
		};
	}

	private async buildBalanceTrend(
		owner: ReportingOwner,
		{interval, asOf}: Pick<BankBalanceTrendQuery, 'interval' | 'asOf'>,
		starts: readonly string[],
		lastDay: string,
		{bankAccountIds, calendar}: Pick<Report, 'bankAccountIds' | 'calendar'> = {
			bankAccountIds: undefined,
			calendar: CALENDAR_MONTHS,
		},
	): Promise<BankBalanceTrend> {
		const {id: accountId} = owner;
		const baseCurrency = totalsCurrency(owner);
		const windows = starts.map((start) => {
			const last = periodEnd(start, interval, calendar);
			return {start, last, end: last < lastDay ? last : lastDay};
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
					LEAST(
						$5::date,
						(a."createdAt" AT TIME ZONE o."timeZone")::date,
						(SELECT MIN(t."bookingDate") FROM "bank_transactions" t WHERE t."bankAccountId" = a."id")
					) AS "first"
				FROM "bank_accounts" a
				JOIN "bank_connections" c ON c."id" = a."bankConnectionId"
				JOIN "accounts" o ON o."id" = c."accountId"
				WHERE c."accountId" = $1 AND c."status" = ANY($2::varchar[]) AND a."isActive"
					AND a."currentBalanceAmount" IS NOT NULL AND ($7::uuid[] IS NULL OR a."id" = ANY($7::uuid[]))
			), native AS (
				SELECT a."id", a."currency", a."hidden", ends."end", ends."end" >= a."first" AS "included",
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
				bankAccountIds ?? null,
			],
		);

		const byEnd = new Map<string, typeof rows>();
		for (const row of rows) {
			const group = byEnd.get(row.end);
			if (group) group.push(row);
			else byEnd.set(row.end, [row]);
		}
		const periods: BankBalanceTrendPeriod[] = [];
		for (const {start, last, end} of windows) {
			const accounts = byEnd.get(end) ?? [];
			if (!accounts.some((row) => row.included)) continue;
			const counted = accounts.filter((row) => row.included && !row.hidden);
			periods.push({
				start,
				end,
				complete: last < asOf && last <= lastDay,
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
		return query
			.select(`COALESCE(SUM(${SQL_BASE_AMOUNT_CENTS}) FILTER (WHERE ${SQL_SPENDING}), 0)::text`, 'spending')
			.addSelect(`COALESCE(SUM(${SQL_BASE_AMOUNT_CENTS}) FILTER (WHERE ${SQL_INCOME}), 0)::text`, 'income');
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

	async getCounts(accountId: Account['id']): Promise<BankTransactionCounts> {
		const shown = () =>
			createOwnerScopedQuery(this.bankTransactionRepository, accountId).andWhere(`NOT ${SQL_HIDDEN_ACCOUNT}`);
		const [categories, tags] = await Promise.all([
			shown()
				.select(SQL_CATEGORY_KEY, 'category')
				.addSelect('COUNT(*)::int', 'transactionCount')
				.andWhere(`(${SQL_NO_USABLE_CATEGORY} OR "transaction"."category" IS NOT NULL)`)
				.groupBy(SQL_CATEGORY_KEY)
				.orderBy(SQL_CATEGORY_KEY)
				.getRawMany<BankTransactionCounts['categories'][number]>(),
			shown()
				.innerJoin('bank_transaction_tags', 'tagged', 'tagged."transactionId" = "transaction"."id"')
				.select('tagged."tagId"', 'tagId')
				.addSelect('COUNT(*)::int', 'transactionCount')
				.groupBy('tagged."tagId"')
				.orderBy('tagged."tagId"')
				.getRawMany<BankTransactionCounts['tags'][number]>(),
		]);
		return {categories, tags};
	}

	private async readPeriods(
		accountId: string,
		report: Report,
		{grid, start, to, compare}: {grid: PeriodGrid; start: string; to: string; compare: boolean},
	) {
		const [periods, candidates] = await Promise.all([
			this.reportScopeService.findUsualPeriods(accountId, report, grid, start),
			compare ? this.reportScopeService.findComparedPeriods(accountId, report, grid, start) : NOT_COMPARED,
		]);
		const rows = await this.findDayRows(
			accountId,
			oldestStart(start, periods, candidates),
			to,
			report.bankAccountIds,
		);
		const stored = new Set(rows.map((row) => grid.startOf(row.date)));
		return {
			rows,
			usual: averagedPeriods(report, grid, periods, stored),
			compared: knownComparedStarts(report, grid, candidates, stored),
			stored: stored.has(start),
		};
	}

	// apps/api/docs/banking-invariants.md, "Reports": a total and the rows it leaves out come from one statement, so they agree while amounts are being converted.
	private findDayRows(
		accountId: string,
		from: string,
		to: string,
		bankAccountIds: Report['bankAccountIds'],
	): Promise<DayRow[]> {
		const query = createOwnerScopedQuery(this.bankTransactionRepository, accountId, bankAccountIds);
		applyBankTransactionFilters(query, {date: {from, to}});
		return selectFlows(query)
			.addSelect(
				`ROUND(COALESCE(SUM(ABS(${SQL_BASE_AMOUNT})) FILTER (WHERE ${SQL_OWN_TRANSFER_DEBIT}), 0), 2)::text`,
				'ownTransfers',
			)
			.addSelect(`COUNT(*) FILTER (WHERE ${SQL_MISSING_BASE_AMOUNT})::int`, 'missingBaseAmount')
			.addSelect(
				`COUNT(*) FILTER (WHERE ${SQL_SPENDING} AND ${SQL_BASE_AMOUNT} IS NULL)::int`,
				'missingSpendingBaseAmount',
			)
			.getRawMany<DayRow>();
	}

	private async findSpendingHistory(
		accountId: string,
		start: string,
		bankAccountIds?: Report['bankAccountIds'],
	): Promise<SpendingHistory> {
		const [firstDate, spentBefore] = await Promise.all([
			findFirstTransactionDate(this.bankTransactionRepository, accountId, bankAccountIds),
			this.findSpendingCategories(accountId, addDays(start, -1), bankAccountIds),
		]);
		return {firstDate, spentBefore};
	}

	private async findSpendingCategories(accountId: string, to: string, bankAccountIds?: Report['bankAccountIds']) {
		const query = createOwnerScopedQuery(this.bankTransactionRepository, accountId, bankAccountIds);
		applyBankTransactionFilters(query, {date: {to}, cashFlows: ['SPENDING']});
		const rows = await query
			.select(SQL_CATEGORY_KEY, 'category')
			.distinct()
			.getRawMany<{category: BankTransactionCategoryFilterValue}>();
		return new Set(rows.map(({category}) => category));
	}

	private findPeriodRows(
		accountId: string,
		interval: CashFlowInterval,
		days: DateRange,
		{bankAccountIds, calendar}: Pick<Report, 'bankAccountIds' | 'calendar'>,
	) {
		const query = createOwnerScopedQuery(this.bankTransactionRepository, accountId, bankAccountIds);
		applyBankTransactionFilters(query, {date: days});
		return selectPeriodStart(query, interval, calendar)
			.addSelect(`COALESCE(SUM(${SQL_BASE_AMOUNT_CENTS}) FILTER (WHERE ${SQL_SPENDING}), 0)::text`, 'spending')
			.addSelect(`COALESCE(SUM(${SQL_BASE_AMOUNT_CENTS}) FILTER (WHERE ${SQL_INCOME}), 0)::text`, 'income')
			.addSelect(`COUNT(*) FILTER (WHERE ${SQL_MISSING_BASE_AMOUNT})::int`, 'missingBaseAmount')
			.groupBy('1')
			.getRawMany<{start: string; spending: string; income: string; missingBaseAmount: number}>();
	}
}

function selectFlows(query: SelectQueryBuilder<BankTransaction>) {
	return query
		.select(`to_char("transaction"."date", 'YYYY-MM-DD')`, 'date')
		.addSelect(
			`CASE WHEN ${SQL_HAS_BASE_AMOUNT} AND ${SQL_SPENDING} THEN 'SPENDING' WHEN ${SQL_HAS_BASE_AMOUNT} AND ${SQL_INCOME} THEN 'INCOME' END`,
			'flow',
		)
		.addSelect(SQL_CATEGORY_KEY, 'category')
		.addSelect(`ROUND(SUM(${SQL_BASE_AMOUNT}), 2)::text`, 'amount')
		.addSelect('COUNT(*)::int', 'count')
		.groupBy('1')
		.addGroupBy('2')
		.addGroupBy('3');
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

type SpendingHistory = {firstDate: string | null; spentBefore: ReadonlySet<BankTransactionCategoryFilterValue>};

const NOT_COMPARED: ComparedStarts = {previous: null, lastYear: null};
const NO_COMPARED_PACES: PeriodComparisons = {previous: null, lastYear: null};

function oldestStart(start: string, usual: readonly string[], {previous, lastYear}: ComparedStarts): string {
	return [usual[0], previous, lastYear, start].filter((day): day is string => !!day).sort()[0];
}

function withoutPeriods({periods: _periods, ...usual}: UsualPace & {periods: string[]}): UsualPace {
	return usual;
}

function sumBalances(rows: Array<{balance: string | null}>): string | null {
	let cents = 0n;
	for (const {balance} of rows) {
		if (balance === null) return null;
		cents += parseCents(balance);
	}
	return formatCents(cents);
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
