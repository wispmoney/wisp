import {Injectable} from '@nestjs/common';
import {InjectRepository} from '@nestjs/typeorm';
import type {DateRange, HomeReadQuery, Scopable, ScopedStandsOut, StandsOut, StandsOutItem} from '@wisp/contracts';
import {Repository} from 'typeorm';

import {Account} from '@modules/account/account.entity';

import {BankTransaction} from '../bank-transaction.entity';
import {RecurringChangesService, toSeriesLine} from '../recurring/recurring-changes.service';
import {type DetectedRecurringSeries, atDate} from '../recurring/recurring-series-detection';
import {type RecurringBills, RecurringSeriesService} from '../recurring/recurring-series.service';
import {type ReportingOwner, totalsCurrency} from '../reporting-currency';
import {
	CALENDAR_MONTHS,
	type PeriodGrid,
	calendarGrid,
	comparedDay,
	monthStart,
	periodEndIn,
} from '../summary/calendar';
import type {Report} from '../summary/report-scope';
import {usualPaceMonths} from '../summary/spending-pace';
import {
	type CategoryComparison,
	type CategoryDaySpending,
	findCategoriesStandingOut,
	isFirstPaidRecently,
	pickStandsOut,
	recentPriceRise,
} from '../summary/stands-out';
import {
	SQL_BASE_AMOUNT,
	SQL_CATEGORY_KEY,
	SQL_RECURRING_BILL,
	applyBankTransactionFilters,
	createOwnerScopedQuery,
	recurringBillParameters,
} from './bank-transaction-filters';
import {type CoveredDays, DataCoverageService} from './data-coverage.service';
import {OneOffPurchaseService} from './one-off-purchase.service';
import {type ReportOwner, ReportScopeService, reportPeriod} from './report-scope.service';

type Counted = Pick<CategoryComparison, 'grid' | 'start' | 'lastCoveredDay' | 'usualStarts' | 'accounts'> & {
	bankAccountIds?: Report['bankAccountIds'];
};

@Injectable()
export class StandsOutService {
	constructor(
		@InjectRepository(BankTransaction)
		private readonly bankTransactionRepository: Repository<BankTransaction>,
		private readonly recurringSeriesService: RecurringSeriesService,
		private readonly recurringChangesService: RecurringChangesService,
		private readonly dataCoverageService: DataCoverageService,
		private readonly oneOffPurchaseService: OneOffPurchaseService,
		private readonly reportScopeService: ReportScopeService,
	) {}

	async getStandsOut(
		owner: ReportingOwner & ReportOwner,
		query: HomeReadQuery & {scope?: undefined},
	): Promise<StandsOut>;
	async getStandsOut(
		owner: ReportingOwner & ReportOwner,
		query: Scopable<HomeReadQuery>,
	): Promise<StandsOut | ScopedStandsOut>;
	async getStandsOut(
		owner: ReportingOwner & ReportOwner,
		{asOf, scope}: Scopable<HomeReadQuery>,
	): Promise<StandsOut | ScopedStandsOut> {
		if (!scope) {
			const covered = await this.dataCoverageService.findCovered(owner, asOf);
			return this.pick(owner, asOf, covered, {
				grid: calendarGrid('month'),
				start: monthStart(asOf.slice(0, 7), CALENDAR_MONTHS),
				lastCoveredDay: covered.days.at(-1)?.to ?? null,
				usualStarts: usualPaceMonths(asOf.slice(0, 7), covered.days).map((month) =>
					monthStart(month, CALENDAR_MONTHS),
				),
				accounts: covered.accounts,
			});
		}

		const report = await this.reportScopeService.scoped(owner, scope, asOf);
		const {grid, start, end} = reportPeriod(scope, report.calendar, asOf, asOf);
		const covered = await this.dataCoverageService.findCovered(owner, asOf);
		const {accounts} = covered;
		const usualStarts = await this.reportScopeService.findUsualPeriods(owner.id, report, grid, start);
		const period = {start, end};
		const items = await this.pick(owner, asOf, covered, {
			grid,
			start,
			lastCoveredDay: report.lastCoveredDay,
			usualStarts,
			accounts: new Map(report.bankAccountIds.map((id) => [id, accounts.get(id) ?? []])),
			bankAccountIds: report.bankAccountIds,
			through: report.count(period).through,
		});
		return {...items, interval: grid.interval, ...period, scope: report.describe(period, usualStarts[0] ?? start)};
	}

	private async pick(
		owner: ReportingOwner,
		asOf: string,
		covered: CoveredDays,
		counted: Counted & {through?: string | null},
	): Promise<StandsOut> {
		const {start} = counted;
		const month = start.slice(0, 7);
		const baseCurrency = totalsCurrency(owner);
		if (baseCurrency === null) return {baseCurrency, month, items: []};
		const {bankAccountIds, through = asOf} = counted;
		const bills = await this.recurringSeriesService.findBills(owner.id, asOf);
		const active = through ? await this.activeThrough(owner.id, bills, bankAccountIds, through) : [];

		const priceRises = active.flatMap((entry) => {
			const rise = through && recentPriceRise(entry.priceHistory ?? [], through);
			return rise ? [{entry, ...rise}] : [];
		});
		const risen = new Set(priceRises.map(({entry}) => entry));
		const [categories, newSeries, oneOffs] = await Promise.all([
			this.findCategories(owner.id, counted, bills),
			// Owner-wide coverage: a series is judged on its whole history, as the scoped Recurring list shows it.
			this.recurringChangesService.findNew(
				owner.id,
				active.filter(
					(entry) => !risen.has(entry) && !!through && isFirstPaidRecently(entry.firstDate, through),
				),
				covered,
			),
			through
				? this.oneOffPurchaseService.findBiggest(owner.id, bills, {
						from: start,
						through,
						limit: 1,
						categorizedOnly: true,
						bankAccountIds,
					})
				: [],
		]);
		const logos = await this.recurringSeriesService.latestPaymentLogos(owner.id, [...risen, ...newSeries]);
		const items = pickStandsOut({
			categories,
			priceRises: priceRises.map(({entry, priceChange, amount}): StandsOutItem => ({
				kind: 'PRICE_RISE',
				series: toSeriesLine(entry, logos),
				priceChange,
				amount,
			})),
			newSeries: newSeries.map((entry): StandsOutItem => ({
				kind: 'NEW_SERIES',
				series: toSeriesLine(entry, logos),
				firstDate: entry.firstDate,
			})),
			oneOffs: oneOffs.map((transaction): StandsOutItem => ({kind: 'ONE_OFF', transaction})),
		});
		return {baseCurrency, month, items};
	}

	private async activeThrough(
		accountId: Account['id'],
		bills: RecurringBills,
		bankAccountIds: Report['bankAccountIds'],
		through: string,
	): Promise<DetectedRecurringSeries[]> {
		if (!bankAccountIds) return bills.active;
		const counted = await this.recurringSeriesService.countedThrough(accountId, bills.shown, through);
		const chosen = await this.recurringSeriesService.paidLatestFrom(accountId, counted, bankAccountIds);
		return chosen.map((entry) => atDate(entry, through)).filter(({status}) => status === 'ACTIVE');
	}

	private async findCategories(
		accountId: Account['id'],
		{grid, start, lastCoveredDay, usualStarts, accounts, bankAccountIds}: Counted,
		bills: RecurringBills,
	) {
		if (usualStarts.length === 0 || !lastCoveredDay) return [];
		const end = periodEndIn(grid, start);
		const days = {from: usualStarts[0], to: lastCoveredDay < end ? lastCoveredDay : end};
		return findCategoriesStandingOut({
			grid,
			start,
			lastCoveredDay,
			usualStarts,
			accounts,
			spending: await this.findSpending(accountId, days, {grid, start}, bills, bankAccountIds),
		});
	}

	private async findSpending(
		accountId: Account['id'],
		days: DateRange,
		{grid, start}: {grid: PeriodGrid; start: string},
		bills: RecurringBills,
		bankAccountIds: Report['bankAccountIds'],
	): Promise<CategoryDaySpending[]> {
		const query = createOwnerScopedQuery(this.bankTransactionRepository, accountId, bankAccountIds);
		applyBankTransactionFilters(query, {date: days, baseAmount: 'PRESENT', cashFlows: ['SPENDING']});
		const rows = await query
			.select(`to_char("transaction"."date", 'YYYY-MM-DD')`, 'date')
			.addSelect(SQL_CATEGORY_KEY, 'category')
			.addSelect('"transaction"."bankAccountId"', 'bankAccountId')
			.addSelect(SQL_RECURRING_BILL, 'recurring')
			.addSelect(`SUM(-ROUND(${SQL_BASE_AMOUNT} * 100))::text`, 'cents')
			.setParameters(recurringBillParameters(bills))
			.groupBy('1')
			.addGroupBy('2')
			.addGroupBy('3')
			.addGroupBy('4')
			.getRawMany<Omit<CategoryDaySpending, 'cents' | 'periodStart' | 'day'> & {date: string; cents: string}>();
		return rows.map(({date, cents, ...row}) => {
			const periodStart = grid.startOf(date);
			return {...row, periodStart, day: comparedDay(grid, start, date), cents: BigInt(cents)};
		});
	}
}
