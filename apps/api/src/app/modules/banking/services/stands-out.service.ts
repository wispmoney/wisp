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
import {CALENDAR_MONTHS, type Calendar, dayOfMonth, monthOf, monthStart} from '../summary/calendar';
import {type Report, monthPeriod} from '../summary/report-scope';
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
import {type ReportOwner, ReportScopeService} from './report-scope.service';

/** What is unusual for an owner this month; the rules and their limits are in `summary/stands-out`. */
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
				month: asOf.slice(0, 7),
				calendar: CALENDAR_MONTHS,
				lastCoveredDay: covered.days.at(-1)?.to ?? null,
				months: usualPaceMonths(asOf.slice(0, 7), covered.days),
				accounts: covered.accounts,
			});
		}

		const report = await this.reportScopeService.scoped(owner, scope, asOf);
		const {calendar} = report;
		const month = monthOf(asOf, calendar);
		const covered = await this.dataCoverageService.findCovered(owner, asOf);
		const {accounts} = covered;
		const months = await this.reportScopeService.findUsualMonths(owner.id, report, month);
		const period = monthPeriod(month, calendar);
		const items = await this.pick(owner, asOf, covered, {
			month,
			calendar,
			lastCoveredDay: report.lastCoveredDay,
			months,
			accounts: new Map(report.bankAccountIds.map((id) => [id, accounts.get(id) ?? []])),
			bankAccountIds: report.bankAccountIds,
			through: report.count(period).through,
		});
		return {...items, scope: report.describe(period, monthStart(months[0] ?? month, calendar))};
	}

	private async pick(
		owner: ReportingOwner,
		asOf: string,
		covered: CoveredDays,
		counted: Pick<CategoryComparison, 'month' | 'calendar' | 'lastCoveredDay' | 'months' | 'accounts'> & {
			bankAccountIds?: Report['bankAccountIds'];
			through?: string | null;
		},
	): Promise<StandsOut> {
		const {month, calendar} = counted;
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
						from: monthStart(month, calendar),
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
		const chosen = await this.recurringSeriesService.paidLatestFrom(accountId, bills.shown, bankAccountIds);
		const counted = await this.recurringSeriesService.countedThrough(accountId, chosen, through);
		return counted.map((entry) => atDate(entry, through)).filter(({status}) => status === 'ACTIVE');
	}

	private async findCategories(
		accountId: Account['id'],
		{
			month,
			calendar,
			lastCoveredDay,
			months,
			accounts,
			bankAccountIds,
		}: Pick<CategoryComparison, 'month' | 'calendar' | 'lastCoveredDay' | 'months' | 'accounts'> & {
			bankAccountIds?: Report['bankAccountIds'];
		},
		bills: RecurringBills,
	) {
		if (months.length === 0 || !lastCoveredDay) return [];
		const from = monthStart(months[0], calendar);
		return findCategoriesStandingOut({
			month,
			calendar,
			lastCoveredDay,
			months,
			accounts,
			spending: await this.findSpending(accountId, {from, to: lastCoveredDay}, calendar, bills, bankAccountIds),
		});
	}

	private async findSpending(
		accountId: Account['id'],
		days: DateRange,
		calendar: Calendar,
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
			.getRawMany<Omit<CategoryDaySpending, 'cents' | 'month' | 'day'> & {date: string; cents: string}>();
		return rows.map(({date, cents, ...row}) => ({
			...row,
			month: monthOf(date, calendar),
			day: dayOfMonth(date, calendar),
			cents: BigInt(cents),
		}));
	}
}
