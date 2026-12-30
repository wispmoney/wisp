import {Injectable} from '@nestjs/common';
import {InjectRepository} from '@nestjs/typeorm';
import type {DateRange, HomeReadQuery, Scopable, ScopedStandsOut, StandsOut, StandsOutItem} from '@wisp/contracts';
import {Repository} from 'typeorm';

import {Account} from '@modules/account/account.entity';

import {type ReportingOwner, totalsCurrency} from '../amount-conversion/reporting-currency';
import {BankTransaction} from '../bank-transaction.entity';
import {RecurringChangesService, toSeriesLine} from '../recurring/recurring-changes.service';
import {type RecurringBills, RecurringSeriesService} from '../recurring/recurring-series.service';
import {
	SQL_BASE_AMOUNT_CENTS,
	SQL_CATEGORY_KEY,
	SQL_RECURRING_BILL,
	applyBankTransactionFilters,
	createOwnerScopedQuery,
	findCategoriesSpentBefore,
	recurringBillParameters,
} from '../transactions/bank-transaction-filters';
import {type PeriodGrid, comparedDay} from './calendar';
import {type CoveredDays, DataCoverageService} from './data-coverage.service';
import {OneOffPurchaseService} from './one-off-purchase.service';
import type {Report} from './report-scope';
import {type ReportOwner, ReportScopeService, reportPeriod} from './report-scope.service';
import {
	type CategoryComparison,
	type CategoryDaySpending,
	findCategoriesStandingOut,
	isFirstPaidRecently,
	pickStandsOut,
	recentPriceRise,
} from './stands-out';

type Counted = Pick<CategoryComparison, 'grid' | 'start' | 'through' | 'usualStarts' | 'accounts'> & {
	bankAccountIds: Report['bankAccountIds'];
	missingDays: Report['missingDays'];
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
		{asOf, scope}: Scopable<HomeReadQuery>,
	): Promise<ScopedStandsOut> {
		const report = await this.reportScopeService.scoped(owner, scope, asOf);
		const {grid, start, end} = reportPeriod(scope, report.calendar, asOf, asOf);
		const covered = await this.dataCoverageService.findCovered(owner, asOf);
		const usualStarts = await this.reportScopeService.findUsualPeriods(owner.id, report, grid, start);
		const period = {start, end};
		const items = await this.pick(owner, covered, {
			grid,
			start,
			through: report.count(period).through,
			usualStarts,
			accounts: new Map(report.bankAccountIds.map((id) => [id, covered.accounts.get(id) ?? []])),
			bankAccountIds: report.bankAccountIds,
			missingDays: report.missingDays,
		});
		return {...items, interval: grid.interval, ...period, scope: report.describe(period, usualStarts[0] ?? start)};
	}

	private async pick(owner: ReportingOwner, covered: CoveredDays, counted: Counted): Promise<StandsOut> {
		const {start, bankAccountIds, through, missingDays} = counted;
		const month = start.slice(0, 7);
		const baseCurrency = totalsCurrency(owner);
		if (baseCurrency === null || through === null) return {baseCurrency, month, items: []};
		const bills = await this.recurringSeriesService.findBills(owner.id, {through, missingDays, bankAccountIds});
		const active = bills.shownInAccounts.filter(({status}) => status === 'ACTIVE');

		const priceRises = active.flatMap((entry) => {
			const rise = recentPriceRise(entry.priceHistory ?? [], through);
			return rise ? [{entry, ...rise}] : [];
		});
		const risen = new Set(priceRises.map(({entry}) => entry));
		const [categories, newSeries, oneOffs] = await Promise.all([
			this.findCategories(owner.id, counted, bills),
			this.recurringChangesService.findNew(
				owner.id,
				active.filter((entry) => !risen.has(entry) && isFirstPaidRecently(entry.firstDate, through)),
				covered,
			),
			this.oneOffPurchaseService.findBiggest(owner.id, bills, {
				from: start,
				through,
				limit: 1,
				categorizedOnly: true,
				bankAccountIds,
			}),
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

	private async findCategories(
		accountId: Account['id'],
		{grid, start, through, usualStarts, accounts, bankAccountIds}: Counted,
		bills: RecurringBills,
	) {
		if (usualStarts.length === 0 || !through) return [];
		const days = {from: usualStarts[0], to: through};
		const [spending, spentBefore] = await Promise.all([
			this.findSpending(accountId, days, {grid, start}, bills, bankAccountIds),
			findCategoriesSpentBefore(this.bankTransactionRepository, accountId, start, bankAccountIds),
		]);
		return findCategoriesStandingOut({
			grid,
			start,
			through,
			usualStarts,
			accounts,
			spending,
			spentBefore,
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
			.addSelect(`SUM(-${SQL_BASE_AMOUNT_CENTS})::text`, 'cents')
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
