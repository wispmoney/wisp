import {Injectable} from '@nestjs/common';
import {InjectRepository} from '@nestjs/typeorm';
import type {HomeReadQuery, StandsOut, StandsOutItem, StandsOutSeries} from '@wisp/contracts';
import {Repository} from 'typeorm';

import {Account} from '@modules/account/account.entity';

import {BankTransaction} from '../bank-transaction.entity';
import {type DetectedRecurringSeries, earlierPaymentDay} from '../recurring/recurring-series-detection';
import {type RecurringBills, RecurringSeriesService} from '../recurring/recurring-series.service';
import {type ReportingOwner, totalsCurrency} from '../reporting-currency';
import {usualPaceMonths} from '../summary/spending-pace';
import {
	type CategoryDaySpending,
	findCategoriesStandingOut,
	isFirstPaidRecently,
	isRecentPriceRise,
	pickStandsOut,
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

		const priceRises = bills.active.filter(({priceChange}) => isRecentPriceRise(priceChange, asOf));
		const [categories, newSeries, oneOffs] = await Promise.all([
			this.findCategories(owner.id, month, covered, bills),
			this.findNewSeries(
				owner.id,
				bills.active.filter(
					(entry) => !priceRises.includes(entry) && isFirstPaidRecently(entry.firstDate, asOf),
				),
				covered,
			),
			this.oneOffPurchaseService.findBiggest(owner.id, bills, {
				from: `${month}-01`,
				through: asOf,
				limit: 1,
				categorized: true,
			}),
		]);
		const logos = await this.recurringSeriesService.latestPaymentLogos(owner.id, [...priceRises, ...newSeries]);
		const items = pickStandsOut({
			categories,
			priceRises: priceRises.map((entry): StandsOutItem => ({
				kind: 'PRICE_RISE',
				series: toSeries(entry, logos),
				priceChange: entry.priceChange!,
			})),
			newSeries: newSeries.map((entry): StandsOutItem => ({
				kind: 'NEW_SERIES',
				series: toSeries(entry, logos),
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

	/** Only a payee whose data reaches back to where an earlier payment would be: before that, old bills look new. */
	private async findNewSeries(
		accountId: Account['id'],
		series: DetectedRecurringSeries[],
		covered: CoveredDays,
	): Promise<DetectedRecurringSeries[]> {
		if (series.length === 0) return [];
		const rows = await createOwnerScopedQuery(this.bankTransactionRepository, accountId)
			.select('"transaction"."id"', 'id')
			.addSelect('"transaction"."bankAccountId"', 'bankAccountId')
			.andWhere('transaction.id = ANY(:ids)', {ids: series.map(({transactionIds}) => transactionIds[0])})
			.getRawMany<{id: string; bankAccountId: string}>();
		const accounts = new Map(rows.map((row) => [row.id, row.bankAccountId]));
		return series.filter((entry) =>
			covered.accounts
				.get(accounts.get(entry.transactionIds[0]) ?? '')
				?.some(({from, to}) => from <= earlierPaymentDay(entry) && entry.firstDate <= to),
		);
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

function toSeries(entry: DetectedRecurringSeries, logos: ReadonlyMap<string, string>): StandsOutSeries {
	const {key, name, direction, currency, amountKind, typicalAmount, latestAmount, category} = entry;
	return {
		key,
		name,
		direction,
		currency,
		amountKind,
		typicalAmount,
		latestAmount,
		category,
		merchantLogoUrl: logos.get(key) ?? null,
	};
}
