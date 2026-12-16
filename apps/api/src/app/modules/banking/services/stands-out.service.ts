import {Injectable} from '@nestjs/common';
import {InjectRepository} from '@nestjs/typeorm';
import type {HomeReadQuery, StandsOut, StandsOutItem} from '@wisp/contracts';
import {Repository} from 'typeorm';

import {Account} from '@modules/account/account.entity';

import {BankTransaction} from '../bank-transaction.entity';
import {RecurringChangesService, toSeriesLine} from '../recurring/recurring-changes.service';
import {type RecurringBills, RecurringSeriesService} from '../recurring/recurring-series.service';
import {type ReportingOwner, totalsCurrency} from '../reporting-currency';
import {usualPaceMonths} from '../summary/spending-pace';
import {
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
	) {}

	async getStandsOut(owner: ReportingOwner, {asOf}: HomeReadQuery): Promise<StandsOut> {
		const month = asOf.slice(0, 7);
		const baseCurrency = totalsCurrency(owner);
		if (baseCurrency === null) return {baseCurrency, month, items: []};
		const [covered, bills] = await Promise.all([
			this.dataCoverageService.findCovered(owner, asOf),
			this.recurringSeriesService.findBills(owner.id, asOf),
		]);

		const priceRises = bills.active.flatMap((entry) => {
			const rise = recentPriceRise(entry.priceHistory ?? [], asOf);
			return rise ? [{entry, ...rise}] : [];
		});
		const risen = new Set(priceRises.map(({entry}) => entry));
		const [categories, newSeries, oneOffs] = await Promise.all([
			this.findCategories(owner.id, month, covered, bills),
			this.recurringChangesService.findNew(
				owner.id,
				bills.active.filter((entry) => !risen.has(entry) && isFirstPaidRecently(entry.firstDate, asOf)),
				covered,
			),
			this.oneOffPurchaseService.findBiggest(owner.id, bills, {
				from: `${month}-01`,
				through: asOf,
				limit: 1,
				categorizedOnly: true,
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

	private async findCategories(accountId: Account['id'], month: string, covered: CoveredDays, bills: RecurringBills) {
		const lastCoveredDay = covered.days.at(-1)?.to ?? null;
		const months = usualPaceMonths(month, covered.days);
		if (months.length === 0 || !lastCoveredDay) return [];
		return findCategoriesStandingOut({
			month,
			lastCoveredDay,
			months,
			accounts: covered.accounts,
			spending: await this.findSpending(accountId, [...months, month], lastCoveredDay, bills),
		});
	}

	private async findSpending(
		accountId: Account['id'],
		months: readonly string[],
		to: string,
		bills: RecurringBills,
	): Promise<CategoryDaySpending[]> {
		const query = createOwnerScopedQuery(this.bankTransactionRepository, accountId);
		applyBankTransactionFilters(query, {
			date: {from: `${months[0]}-01`, to},
			baseAmount: 'PRESENT',
			cashFlows: ['SPENDING'],
		});
		const rows = await query
			.select(`to_char("transaction"."date", 'YYYY-MM')`, 'month')
			.addSelect('EXTRACT(DAY FROM "transaction"."date")::int', 'day')
			.addSelect(SQL_CATEGORY_KEY, 'category')
			.addSelect('"transaction"."bankAccountId"', 'bankAccountId')
			.addSelect(SQL_RECURRING_BILL, 'recurring')
			.addSelect(`SUM(-ROUND(${SQL_BASE_AMOUNT} * 100))::text`, 'cents')
			.setParameters(recurringBillParameters(bills))
			.groupBy('1')
			.addGroupBy('2')
			.addGroupBy('3')
			.addGroupBy('4')
			.addGroupBy('5')
			.getRawMany<Omit<CategoryDaySpending, 'cents'> & {cents: string}>();
		return rows.map((row) => ({...row, cents: BigInt(row.cents)}));
	}
}
