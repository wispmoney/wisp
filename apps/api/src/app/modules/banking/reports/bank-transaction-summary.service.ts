import {Injectable} from '@nestjs/common';
import {InjectRepository} from '@nestjs/typeorm';
import {
	type BankBalanceTrend,
	type BankBalanceTrendPeriod,
	type BankBalanceTrendQuery,
	type BankTransactionCashFlowQuery,
	type BankTransactionCategoryFilterValue,
	type BankTransactionCounts,
	type BankTransactionDayTotals,
	type BankTransactionReviewCounts,
	type BankTransactionSummary,
	type BankTransactionSummaryCategory,
	type BankTransactionSummaryQuery,
	type BankTransactionTotals,
	type BankTransactionTotalsQuery,
	type CashFlowInterval,
	type DataCoverage,
	type DataCoverageAccount,
	type DateRange,
	type HomeReadQuery,
	type PeriodComparisons,
	type PeriodScopable,
	type PeriodSpending,
	type PeriodSpendingCategory,
	type PeriodSpendingQuery,
	type ReportScopeQuery,
	type Scopable,
	type ScopedBankBalanceTrend,
	type ScopedBankTransactionCashFlow,
	type ScopedBankTransactionCashFlowPeriod,
	type ScopedBankTransactionSummary,
	type ScopedPeriodSpending,
	type ScopedSpendingPace,
	type SpendingComparison,
	type SpendingPace,
} from '@wisp/contracts';
import {Repository, SelectQueryBuilder} from 'typeorm';

import {rawQuery} from '@core/database/raw-query';
import {invalidRequest} from '@core/errors/wisp.error';
import {addDays, earlierDate, laterDate} from '@core/time/days';
import {Account} from '@modules/account/account.entity';

import {convertAmountSql, newestRatePairSql} from '../amount-conversion/bank-transaction-amount-conversion.utils';
import {type ReportingOwner, totalsCurrency} from '../amount-conversion/reporting-currency';
import {sqlHiddenAccount, sqlPending} from '../bank-transaction-row-rules';
import {BankTransaction} from '../bank-transaction.entity';
import {BANK_CONNECTION_STATUSES} from '../banking-sync.constants';
import {ownedBankAccountSql} from '../owned-rows-sql';
import {RecurringSeriesService} from '../recurring/recurring-series.service';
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
	findCategoriesSpentBefore,
	findFirstTransactionDate,
	resolveTransactionFilter,
	selectPeriodStart,
} from '../transactions/bank-transaction-filters';
import {sqlBalanceDay} from './balance-day-sql';
import {type AccountStretch, BalanceStretchService, type FirstDay} from './balance-stretch.service';
import {
	addTo,
	formatCents,
	parseCents,
	periodEnd,
	periodStarts,
	periodWindows,
	sumCents,
	windowsFrom,
} from './bank-transaction-summary';
import {
	type Calendar,
	type PeriodGrid,
	comparedDay,
	comparedLength,
	dayOfPeriod,
	monthStart,
	periodEndIn,
	periodLength,
} from './calendar';
import {DataCoverageService} from './data-coverage.service';
import {knownDays} from './known-days';
import {type OneReading, fromOneReading} from './one-reading';
import {type ComparedStarts, type Report, type ScopedReport, countWindow, isKnown} from './report-scope';
import {
	type PeriodKeys,
	type ReportOwner,
	ReportScopeService,
	chartRange,
	rangeRefusal,
	reportCalendar,
	reportPeriod,
} from './report-scope.service';
import {
	type ComparedPeriod,
	type ComparisonPeriods,
	NO_BASELINE_CATEGORIES,
	NO_COMPARISONS,
	addUpSpending,
	averageSpending,
	compareSpending,
	isNewCategory,
	periodCoverage,
} from './spending-comparison';
import {type DailyCents, buildHomePace, buildSpendingPace, comparedPaces, summarizeBaseline} from './spending-pace';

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

const BALANCE_CONNECTION_STATUSES = [BANK_CONNECTION_STATUSES.AUTHORIZED, BANK_CONNECTION_STATUSES.EXPIRED];
const BALANCE_ACCOUNTS_SQL = `
	SELECT a."id", a."currency", ${sqlHiddenAccount('a')} AS "hidden", a."currentBalanceAmount" AS "current",
		${sqlBalanceDay({bankAccount: 'a', connection: 'c', timeZone: 'o."timeZone"'})} AS "reported",
		LEAST(
			$3::date,
			(a."createdAt" AT TIME ZONE o."timeZone")::date,
			(SELECT MIN(t."bookingDate") FROM "bank_transactions" t WHERE t."bankAccountId" = a."id"),
			(SELECT kept."day" FROM jsonb_to_recordset($5::jsonb) AS kept("bankAccountId" uuid, "day" date)
				WHERE kept."bankAccountId" = a."id")
		) AS "first"
	FROM "bank_accounts" a
	JOIN "bank_connections" c ON c."id" = a."bankConnectionId"
	JOIN "accounts" o ON o."id" = $1
	WHERE ${ownedBankAccountSql('$1', 'a."id"')} AND c."status" = ANY($2::varchar[]) AND a."isActive"
		AND (a."currentBalanceAmount" IS NOT NULL OR a."removedBankPeriods" IS NOT NULL) AND ($4::uuid[] IS NULL OR a."id" = ANY($4::uuid[]))`;

type BalanceHistories = {stretches: readonly AccountStretch[]; firstDays: readonly FirstDay[]};

@Injectable()
export class BankTransactionSummaryService {
	constructor(
		@InjectRepository(BankTransaction)
		private readonly bankTransactionRepository: Repository<BankTransaction>,
		private readonly recurringSeriesService: RecurringSeriesService,
		private readonly reportScopeService: ReportScopeService,
		private readonly balanceStretchService: BalanceStretchService,
		private readonly dataCoverageService: DataCoverageService,
	) {}

	async getSpendingPace(
		owner: ReportingOwner & ReportOwner,
		{asOf, scope}: Scopable<HomeReadQuery>,
	): Promise<ScopedSpendingPace> {
		const {report, grid, period, pace, stored, missingBaseAmount, oldest, firstDate} = await fromOneReading(
			this.bankTransactionRepository.manager,
			async (reading) => {
				const report = await this.reportScopeService.scoped(owner, scope, asOf, reading);
				const {grid, ...period} = reportPeriod(scope, report.calendar, asOf, asOf);
				const built = await this.buildPace(owner, asOf, report, {grid, start: period.start}, reading);
				const firstDate = await findFirstTransactionDate(
					reading.getRepository(BankTransaction),
					owner.id,
					report.bankAccountIds,
				);
				return {report, grid, period, ...built, firstDate};
			},
		);
		const known = isKnown(report.count(period), stored);
		return {
			...pace,
			...(!known && {spending: null, income: null, comparisons: NO_COMPARED_PACES}),
			interval: grid.interval,
			...period,
			firstDate,
			excluded: {missingBaseAmount},
			scope: report.describe(period, known ? oldest : (pace.usual?.periods[0] ?? period.start)),
		};
	}

	private async buildPace(
		owner: ReportingOwner,
		asOf: string,
		report: Report,
		{grid, start}: {grid: PeriodGrid; start: string},
		reading: OneReading,
	): Promise<{
		pace: Omit<SpendingPace, 'usual'> &
			Pick<ScopedSpendingPace, 'usual' | 'comparisons' | 'categories' | 'incomeDays'>;
		stored: boolean;
		missingBaseAmount: number;
		oldest: string;
	}> {
		const {lastCoveredDay, coveredDays} = report;
		const {through} = report.count({start, end: periodEndIn(grid, start)});
		const to = through ?? addDays(start, -1);
		const {rows, usual, compared, stored} = await this.readPeriods(owner.id, report, {grid, start, to}, reading);

		const spending = new Map<string, Map<number, bigint>>();
		const categories = new Map<BankTransactionCategoryFilterValue, Map<number, bigint>>();
		const income = new Map<number, bigint>();
		let missingBaseAmount = 0;
		for (const row of rows) {
			const rowStart = grid.startOf(row.date);
			const viewed = rowStart === start;
			if (viewed) missingBaseAmount += row.missingBaseAmount;
			if (!row.flow) continue;
			const cents = parseCents(row.amount);
			const day = comparedDay(grid, start, row.date);
			if (row.flow === 'INCOME') {
				if (viewed) addTo(income, day, cents);
				continue;
			}
			const ofPeriod = spending.get(rowStart) ?? new Map<number, bigint>();
			spending.set(rowStart, addTo(ofPeriod, day, -cents));
			if (!viewed) continue;
			const ofCategory = categories.get(row.category) ?? new Map<number, bigint>();
			categories.set(row.category, addTo(ofCategory, day, -cents));
		}
		const pace = buildHomePace({grid, start, asOf, through, coveredDays, usualStarts: usual, spending});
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
				income: formatCents(sumCents(income.values())),
				categories: [...categories]
					.map(([category, days]) => [category, {cents: sumCents(days.values()), days}] as const)
					.sort(compareCategories)
					.map(([category, {cents, days}]) => ({
						category,
						spending: formatCents(cents),
						days: byDay(days).map(([day, spent]) => ({day, spending: formatCents(spent)})),
					})),
				incomeDays: byDay(income).map(([day, received]) => ({day, income: formatCents(received)})),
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
		query: PeriodScopable<PeriodSpendingQuery, PeriodKeys>,
	): Promise<ScopedPeriodSpending> {
		const {period, compared, rows, history} = await fromOneReading(
			this.bankTransactionRepository.manager,
			async (reading) => {
				const period = await this.reportScopeService.askedPeriod(owner, query, reading);
				const {start, bankAccountIds} = period;
				const compared = await period.compare();
				const {from, through} = compared;
				const rows = through ? await this.findDayRows(owner.id, from, through, bankAccountIds, reading) : [];
				const history = await this.findSpendingHistory(owner.id, start, bankAccountIds, reading);
				return {period, compared, rows, history};
			},
		);
		const spending = this.buildPeriodSpending(owner, compared, rows, period.lastCoveredDay, history);
		const missingBaseAmount = rows
			.filter((row) => row.date >= period.start)
			.reduce((count, row) => count + row.missingSpendingBaseAmount, 0);
		return {
			...spending,
			...(!compared.through && {total: {spending: null, usual: null, previous: null, lastYear: null}}),
			excluded: {missingBaseAmount},
			scope: period.describe(compared.from),
		};
	}

	private buildPeriodSpending(
		owner: ReportingOwner,
		compared: ComparedPeriod,
		rows: readonly DayRow[],
		lastCoveredDay: string | null,
		{firstDate, spentBefore}: SpendingHistory,
	): PeriodSpending {
		const {interval, grid, start, end, through, periods} = compared;

		const spent = rows.flatMap(({flow, category, date, amount, count}) =>
			flow === 'SPENDING' ? [{key: category, date, cents: -parseCents(amount), count}] : [],
		);
		const {current, earlier} = addUpSpending(compared, spent);
		const comparedTotal = new Map<string, bigint>();
		for (const byPeriod of earlier.values()) {
			for (const [from, cents] of byPeriod) addTo(comparedTotal, from, cents);
		}
		const counts = new Map<BankTransactionCategoryFilterValue, number>();
		const whole = new Map<string, bigint>();
		for (const {key, date, cents, count} of spent) {
			if (date >= start) counts.set(key, (counts.get(key) ?? 0) + count);
			else addTo(whole, grid.startOf(date), cents);
		}

		const spentOn = [...current]
			.filter(([, cents]) => cents !== 0n)
			.map(([category, cents]): [BankTransactionCategoryFilterValue, CategoryTotal] => [
				category,
				{cents, count: counts.get(category)!},
			]);
		const unspent = [...earlier].filter(
			([category]) => !NO_BASELINE_CATEGORIES.has(category) && !current.get(category),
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
			total: compareSpending(sumCents(current.values()), periods, comparedTotal),
			categories: spentOn.sort(compareCategories).map(([category, {cents, count}]): PeriodSpendingCategory => ({
				category,
				count,
				isNew: isNewCategory(category, spentBefore),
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
		{month, asOf, scope}: PeriodScopable<BankTransactionSummaryQuery, 'month'>,
	): Promise<ScopedBankTransactionSummary> {
		const calendar = reportCalendar(owner, scope);
		const {grid, start, end} = reportPeriod(scope, calendar, asOf, month ? monthStart(month, calendar) : asOf);
		if (asOf < start)
			throw invalidRequest([{field: 'month', rule: "The summary month can't start after the given date."}]);
		const {report, summary, usual, comparisons, oldest, stored} = await fromOneReading(
			this.bankTransactionRepository.manager,
			async (reading) => {
				const report = await this.reportScopeService.scoped(owner, scope, asOf, reading);
				return {report, ...(await this.buildSummary(owner, {grid, start, asOf}, report, reading))};
			},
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
		{grid, start, asOf}: {grid: PeriodGrid; start: string; asOf: string},
		report: Report,
		reading: OneReading,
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
			? await this.readPeriods(accountId, report, {grid, start, to: through}, reading)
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
		{scope, ...query}: PeriodScopable<BankTransactionCashFlowQuery, 'from' | 'to'>,
	): Promise<ScopedBankTransactionCashFlow> {
		const {interval, asOf} = query;
		const calendar = reportCalendar(owner, scope);
		const {from, to, first} = chartRange(query, scope, calendar);
		const starts = periodStarts(interval, from, to, asOf, calendar);
		if (!starts) throw rangeRefusal(scope, {interval, from, to, asOf});

		const firstDay = first ?? starts[0];
		const {report, description, rows} = await fromOneReading(
			this.bankTransactionRepository.manager,
			async (reading) => {
				const report = await this.reportScopeService.scoped(owner, scope, asOf, reading);
				const description = report.describe({start: firstDay, end: to});
				const days = {from: firstDay, to: description.through ?? addDays(firstDay, -1)};
				return {
					report,
					description,
					rows: await this.findPeriodRows(owner.id, interval, days, report, reading),
				};
			},
		);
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

	async getBalanceTrend(
		owner: ReportingOwner & ReportOwner & Pick<Account, 'timeZone'>,
		{scope, ...query}: PeriodScopable<BankBalanceTrendQuery, 'from' | 'to'>,
	): Promise<ScopedBankBalanceTrend> {
		const {interval, asOf} = query;
		const calendar = reportCalendar(owner, scope);
		const {from, to, first} = chartRange(query, scope, calendar);
		const starts = periodStarts(interval, from, to, asOf, calendar);
		if (!starts) throw rangeRefusal(scope, {interval, from, to, asOf});

		return fromOneReading(this.bankTransactionRepository.manager, (reading) =>
			this.readBalanceTrend(
				owner,
				{...query, scope},
				{calendar, to, starts, firstDay: first ?? starts[0]},
				reading,
			),
		);
	}

	private async readBalanceTrend(
		owner: ReportingOwner & ReportOwner & Pick<Account, 'timeZone'>,
		{
			interval,
			asOf,
			afterCoveredDays,
			scope,
		}: Pick<BankBalanceTrendQuery, 'interval' | 'asOf' | 'afterCoveredDays'> & {scope?: ReportScopeQuery},
		{calendar, to, starts, firstDay}: {calendar: Calendar; to: string; starts: readonly string[]; firstDay: string},
		reading: OneReading,
	): Promise<ScopedBankBalanceTrend> {
		const report = await this.reportScopeService.balances(owner, scope, asOf, reading);
		const description = report.describe({start: firstDay, end: to});
		const {lastCoveredDay, covered} = report;
		const carriesOn = afterCoveredDays === 'carryOn' && lastCoveredDay !== null;
		const lastDay = carriesOn ? earlierDate(to, asOf) : description.through;
		const bankAccountIds = scope?.bankAccountIds ? report.bankAccountIds : undefined;
		const {stretches, firstDays} = await this.balanceStretchService.find(reading, owner);
		const trend = lastDay
			? await this.buildBalanceTrend(
					owner,
					{interval, asOf},
					starts.filter((start) => start <= lastDay),
					lastDay,
					{
						calendar,
						firstDay,
						stretches,
						firstDays,
						bankAccountIds,
						lastCoveredDay: lastCoveredDay ?? lastDay,
						covered,
					},
					reading,
				)
			: {baseCurrency: totalsCurrency(owner), interval, periods: []};
		return {
			...trend,
			periods: windowsFrom(trend.periods, firstDay).map(({from: start, ...period}) => ({...period, start})),
			knownDays: lastCoveredDay
				? await this.findKnownDays(
						owner.id,
						{asOf, bankAccountIds, stretches, firstDays, last: lastCoveredDay},
						reading,
					)
				: null,
			scope: description,
		};
	}

	async getDataCoverage(owner: Pick<Account, 'id' | 'timeZone'>, asOf: string): Promise<DataCoverage> {
		const {coverage, balances} = await fromOneReading(this.bankTransactionRepository.manager, async (reading) => ({
			coverage: await this.dataCoverageService.getCoverage(owner, asOf, reading),
			balances: await this.findBalanceStarts(owner, asOf, reading),
		}));
		const accounts = coverage.accounts.map((account) => ({
			...account,
			balance: balances.get(account.bankAccountId) ?? null,
		}));
		return {...coverage, accounts};
	}

	private async findBalanceStarts(
		owner: Pick<Account, 'id' | 'timeZone'>,
		asOf: string,
		reading: OneReading,
	): Promise<Map<string, DataCoverageAccount['balance']>> {
		const {stretches, firstDays} = await this.balanceStretchService.find(reading, owner);
		const {rows: accounts} = await rawQuery<{id: string; first: string}>(
			reading,
			`WITH accounts AS (${BALANCE_ACCOUNTS_SQL})
			SELECT "id", to_char("first", 'YYYY-MM-DD') AS "first" FROM accounts WHERE "current" IS NOT NULL`,
			[owner.id, BALANCE_CONNECTION_STATUSES, asOf, null, JSON.stringify(firstDays)],
		);
		const dayBefore = (first: string) => addDays(first, -1);
		const days = [...new Set(accounts.map(({first}) => dayBefore(first)))];
		const before = await this.findBalancesOn(
			{id: owner.id, baseCurrency: null},
			days,
			{asOf, bankAccountIds: undefined, lastCoveredDay: asOf, covered: [], stretches, firstDays},
			reading,
		);
		return new Map(
			accounts.map(({id, first}) => [
				id,
				{
					from: first,
					opensWithMoney: before.some((row) => row.id === id && row.end === dayBefore(first) && row.unknown),
				},
			]),
		);
	}

	private async findKnownDays(
		accountId: Account['id'],
		{
			asOf,
			bankAccountIds,
			stretches,
			firstDays,
			last,
		}: Pick<Report, 'bankAccountIds'> &
			BalanceHistories & {
				asOf: string;
				last: string;
			},
		reading: OneReading,
	): Promise<DateRange | null> {
		const {rows} = await rawQuery<{id: string; first: string; hidden: boolean; hasCurrent: boolean}>(
			reading,
			`WITH accounts AS (${BALANCE_ACCOUNTS_SQL})
			SELECT "id", "hidden", "current" IS NOT NULL AS "hasCurrent", to_char("first", 'YYYY-MM-DD') AS "first" FROM accounts`,
			[accountId, BALANCE_CONNECTION_STATUSES, asOf, bankAccountIds ?? null, JSON.stringify(firstDays)],
		);
		const counted = rows.filter(({hidden, hasCurrent}) => (!hidden && hasCurrent) || bankAccountIds?.length === 1);
		const histories = counted.map(({id, first}) => ({
			first,
			stretches: stretches.filter(({bankAccountId}) => bankAccountId === id),
		}));
		return knownDays(histories, last);
	}

	private async findBalancesOn(
		{id: accountId, baseCurrency}: Pick<Account, 'id'> & {baseCurrency: string | null},
		days: readonly string[],
		{
			asOf,
			bankAccountIds,
			lastCoveredDay,
			covered,
			stretches,
			firstDays,
		}: Pick<ScopedReport, 'covered'> &
			Pick<Report, 'bankAccountIds'> &
			BalanceHistories & {
				asOf: string;
				lastCoveredDay: string;
			},
		reading: OneReading,
	) {
		const {rows} = await rawQuery<{
			id: string;
			end: string;
			balance: string | null;
			ownBalance: string | null;
			included: boolean;
			hidden: boolean;
			hasCurrent: boolean;
			unknown: boolean;
		}>(
			reading,
			`
			WITH accounts AS (
				${BALANCE_ACCOUNTS_SQL}
			), stretches AS (
				SELECT * FROM jsonb_to_recordset($8::jsonb) AS s("bankAccountId" uuid, "through" date, "amount" numeric, "holds" jsonb)
			), covered AS (
				SELECT * FROM jsonb_to_recordset($9::jsonb) AS c("bankAccountId" uuid, "coveredThrough" date)
			), native AS (
				SELECT a."id", a."currency", a."hidden", a."current" IS NOT NULL AS "hasCurrent", ends."end", ends."end" >= a."first" AS "included",
					stretch."through" IS NULL OR stretch."amount" IS NOT NULL AS "known",
					CASE WHEN ends."end" < LEAST(a."first", (SELECT MIN("first") FROM accounts WHERE "current" IS NOT NULL)) THEN NULL WHEN stretch."through" IS NOT NULL THEN stretch."amount" - COALESCE((
						SELECT SUM(t."amount") FROM "bank_transactions" t
						WHERE t."bankAccountId" = a."id" AND t."bookingDate" > ends."balanceDay" AND t."bookingDate" <= stretch."through"
							AND (NOT ${sqlPending('t')} OR stretch."holds" = '"all"'::jsonb OR stretch."holds" ? t."id"::text)
					), 0) ELSE a."current" - COALESCE((
						SELECT SUM(t."amount") FROM "bank_transactions" t
						WHERE t."bankAccountId" = a."id" AND t."bookingDate" > ends."balanceDay"
							AND (a."reported" IS NULL OR t."bookingDate" <= a."reported" OR (
								ends."balanceDay" < a."reported" AND t."transactionStatus" = 'BOOK'
								AND t."date" <= a."reported"
							))
					), 0) END AS "amount"
				FROM accounts a CROSS JOIN unnest($6::date[]) AS period("end")
				LEFT JOIN covered c ON c."bankAccountId" = a."id"
				CROSS JOIN LATERAL (
					SELECT period."end", LEAST(period."end", GREATEST(c."coveredThrough", $10::date)) AS "balanceDay"
				) ends
				LEFT JOIN LATERAL (
					SELECT s."through", s."amount", s."holds" FROM stretches s
					WHERE s."bankAccountId" = a."id" AND s."through" >= ends."balanceDay"
					ORDER BY s."through" LIMIT 1
				) stretch ON TRUE
			)
			SELECT n."id", to_char(n."end", 'YYYY-MM-DD') AS "end", n."included", n."hidden", n."hasCurrent",
				n."hasCurrent" AND NOT n."hidden" AND (NOT n."known" OR (NOT n."included" AND ROUND(n."amount", 2) <> 0)) AS "unknown",
				CASE
					WHEN NOT n."included" THEN NULL
					WHEN n."currency" = $7::varchar THEN ROUND(n."amount", 2)
					ELSE ${convertAmountSql('n."amount"', 'rate."source"', 'rate."base"')}
				END::text AS "balance",
				CASE WHEN n."included" THEN ROUND(n."amount", 2) END::text AS "ownBalance"
			FROM native n
			LEFT JOIN LATERAL (${newestRatePairSql('n."currency"', '$7::varchar', 'n."end"')}) rate ON TRUE
			ORDER BY n."id"`,
			[
				accountId,
				BALANCE_CONNECTION_STATUSES,
				asOf,
				bankAccountIds ?? null,
				JSON.stringify(firstDays),
				days,
				baseCurrency,
				JSON.stringify(stretches),
				JSON.stringify(covered),
				lastCoveredDay,
			],
		);
		return rows;
	}

	private async buildBalanceTrend(
		owner: ReportingOwner & Pick<Account, 'timeZone'>,
		{interval, asOf}: Pick<BankBalanceTrendQuery, 'interval' | 'asOf'>,
		starts: readonly string[],
		lastDay: string,
		{
			bankAccountIds,
			calendar,
			firstDay,
			lastCoveredDay,
			covered,
			stretches,
			firstDays,
		}: Pick<ScopedReport, 'calendar' | 'covered'> &
			Pick<Report, 'bankAccountIds'> &
			BalanceHistories & {
				firstDay: string;
				lastCoveredDay: string;
			},
		reading: OneReading,
	): Promise<BankBalanceTrend> {
		const baseCurrency = totalsCurrency(owner);
		const windows = starts.flatMap((start) => {
			const last = periodEnd(start, interval, calendar);
			const end = earlierDate(last, lastDay);
			if (laterDate(start, firstDay) > lastCoveredDay || end <= lastCoveredDay) return [{start, last, end}];
			return [
				{start, last, end: lastCoveredDay},
				{start: addDays(lastCoveredDay, 1), last, end},
			];
		});
		const rows = await this.findBalancesOn(
			{id: owner.id, baseCurrency},
			windows.map(({end}) => end),
			{asOf, bankAccountIds, lastCoveredDay, covered, stretches, firstDays},
			reading,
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
			const counted = accounts.filter((row) => row.included && row.hasCurrent && !row.hidden);
			periods.push({
				start,
				end,
				complete: last < asOf && last <= lastCoveredDay,
				total: counted.length > 0 ? sumBalances(counted) : null,
				unknownBalances: accounts.filter((row) => row.unknown).length,
				accounts: accounts.map(({id, balance, ownBalance, unknown}) => ({id, balance, ownBalance, unknown})),
			});
		}
		return {baseCurrency, interval, periods};
	}

	async getTotals(owner: ReportingOwner, {filter}: BankTransactionTotalsQuery): Promise<BankTransactionTotals> {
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

	async getDayTotals(owner: ReportingOwner, {filter}: BankTransactionTotalsQuery): Promise<BankTransactionDayTotals> {
		const rows = await (
			await this.createTotalsQuery(owner.id, filter)
		)
			.addSelect(`to_char("transaction"."date", 'YYYY-MM-DD')`, 'date')
			.addSelect('COUNT(*)::int', 'count')
			.andWhere('"transaction"."date" IS NOT NULL')
			.groupBy('"transaction"."date"')
			.orderBy('"transaction"."date"', 'DESC')
			.getRawMany<TotalsRow & {date: string; count: number}>();
		return {
			baseCurrency: totalsCurrency(owner),
			days: rows.map((row) => ({date: row.date, ...toTotals(row), count: row.count})),
		};
	}

	private async createTotalsQuery(accountId: Account['id'], filter: BankTransactionTotalsQuery['filter']) {
		const query = createOwnerScopedQuery(this.bankTransactionRepository, accountId);
		applyBankTransactionFilters(
			query,
			await resolveTransactionFilter(this.recurringSeriesService, accountId, filter),
		);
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
			.addSelect(`MAX("transaction"."createdAt") FILTER (WHERE ${SQL_UNCATEGORIZED})`, 'uncategorizedNewestAt')
			.addSelect(`COUNT(*) FILTER (WHERE ${SQL_WAITING})::int`, 'waiting')
			.addSelect(
				`to_char(MIN("transaction"."categoryWaitingUntil") FILTER (WHERE ${SQL_WAITING}), 'YYYY-MM-DD')`,
				'waitingUntil',
			)
			.addSelect(
				`to_char(MAX("transaction"."categoryWaitingUntil") FILTER (WHERE ${SQL_WAITING}), 'YYYY-MM-DD')`,
				'waitingLast',
			)
			.getRawOne<
				Omit<BankTransactionReviewCounts, 'uncategorizedNewestAt'> & {uncategorizedNewestAt: Date | null}
			>();
		return {...counts!, uncategorizedNewestAt: counts!.uncategorizedNewestAt?.toISOString() ?? null};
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
		{grid, start, to}: {grid: PeriodGrid; start: string; to: string},
		reading: OneReading,
	) {
		const usual = await this.reportScopeService.findUsualPeriods(accountId, report, grid, start, reading);
		const compared = await this.reportScopeService.findComparedPeriods(accountId, report, grid, start, reading);
		const rows = await this.findDayRows(
			accountId,
			oldestStart(start, usual, compared),
			to,
			report.bankAccountIds,
			reading,
		);
		return {rows, usual, compared, stored: rows.some((row) => grid.startOf(row.date) === start)};
	}

	// apps/api/docs/totals-and-reports.md, "Reports": a total and the rows it leaves out come from one statement, so they agree while amounts are being converted.
	private findDayRows(
		accountId: string,
		from: string,
		to: string,
		bankAccountIds: Report['bankAccountIds'],
		reading: OneReading,
	): Promise<DayRow[]> {
		const query = createOwnerScopedQuery(reading.getRepository(BankTransaction), accountId, bankAccountIds);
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
		bankAccountIds: Report['bankAccountIds'],
		reading: OneReading,
	): Promise<SpendingHistory> {
		const transactions = reading.getRepository(BankTransaction);
		const firstDate = await findFirstTransactionDate(transactions, accountId, bankAccountIds);
		const spentBefore = await findCategoriesSpentBefore(transactions, accountId, start, bankAccountIds);
		return {firstDate, spentBefore};
	}

	private findPeriodRows(
		accountId: string,
		interval: CashFlowInterval,
		days: DateRange,
		{bankAccountIds, calendar}: Pick<Report, 'bankAccountIds' | 'calendar'>,
		reading: OneReading,
	) {
		const query = createOwnerScopedQuery(reading.getRepository(BankTransaction), accountId, bankAccountIds);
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

function sumBalances(rows: Array<{balance: string | null}>): string | null {
	let cents = 0n;
	for (const {balance} of rows) {
		if (balance === null) return null;
		cents += parseCents(balance);
	}
	return formatCents(cents);
}

type CategoryCents = readonly [BankTransactionCategoryFilterValue, Pick<CategoryTotal, 'cents'>];

const byDay = (cents: DailyCents) => [...cents].sort(([left], [right]) => left - right);

function compareCategories([leftKey, left]: CategoryCents, [rightKey, right]: CategoryCents) {
	const refundOrder = Number(leftKey === 'REFUND') - Number(rightKey === 'REFUND');
	if (refundOrder !== 0) return refundOrder;
	if (left.cents !== right.cents) return left.cents > right.cents ? -1 : 1;
	if (leftKey === rightKey) return 0;
	return leftKey < rightKey ? -1 : 1;
}
