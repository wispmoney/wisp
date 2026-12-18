import {BadRequestException, Injectable} from '@nestjs/common';
import {InjectRepository} from '@nestjs/typeorm';
import {
	type BankTransaction as BankTransactionResponse,
	ONE_OFF_PURCHASES_DEFAULT_LIMIT,
	type OneOffPurchases,
	type OneOffPurchasesQuery,
	type Scopable,
	type ScopedOneOffPurchases,
} from '@wisp/contracts';
import {Repository} from 'typeorm';

import {Account} from '@modules/account/account.entity';

import {ONE_OFF_PURCHASES_FUTURE_PERIOD} from '../api/constants/banking-messages.constants';
import {BankTransaction} from '../bank-transaction.entity';
import {addDays} from '../banking.utils';
import {type RecurringBills, RecurringSeriesService} from '../recurring/recurring-series.service';
import {type ReportingOwner, totalsCurrency} from '../reporting-currency';
import {nextPeriodStart, periodStart} from '../summary/bank-transaction-summary';
import {ONE_OFF_PERCENTILE, oneOffBar, oneOffWindowStart} from '../summary/one-off-purchases';
import type {Report} from '../summary/report-scope';
import {
	SQL_BASE_AMOUNT,
	SQL_NO_USABLE_CATEGORY,
	SQL_RECURRING_BILL,
	applyBankTransactionFilters,
	createOwnerScopedQuery,
	recurringBillParameters,
} from './bank-transaction-filters';
import {BankTransactionService} from './bank-transaction.service';
import type {CoverageOwner} from './data-coverage.service';
import {ReportScopeService} from './report-scope.service';

const AMOUNT = `ABS(${SQL_BASE_AMOUNT})`;
/** Money handed to another person or account buys nothing, and a refund category on a payment marks money back. */
const SQL_PURCHASE = `("transaction"."creditDebitIndicator" = 'DBIT' AND ("transaction"."category" IS NULL OR "transaction"."category" NOT IN ('TRANSFER_OUT', 'REFUND')))`;

type Biggest = {
	from: string;
	through: string;
	limit: number;
	/** Leaves out payments without a category. */
	categorizedOnly?: boolean;
	/** Only these accounts' purchases, and these accounts' 12 months to tell them by. */
	bankAccountIds?: Report['bankAccountIds'];
};

@Injectable()
export class OneOffPurchaseService {
	constructor(
		@InjectRepository(BankTransaction)
		private readonly bankTransactionRepository: Repository<BankTransaction>,
		private readonly recurringSeriesService: RecurringSeriesService,
		private readonly bankTransactionService: BankTransactionService,
		private readonly reportScopeService: ReportScopeService,
	) {}

	async getOneOffPurchases(
		owner: ReportingOwner & CoverageOwner,
		query: OneOffPurchasesQuery & {scope?: undefined},
	): Promise<OneOffPurchases>;
	async getOneOffPurchases(
		owner: ReportingOwner & CoverageOwner,
		query: Scopable<OneOffPurchasesQuery>,
	): Promise<OneOffPurchases | ScopedOneOffPurchases>;
	async getOneOffPurchases(
		owner: ReportingOwner & CoverageOwner,
		{interval, period, asOf, limit = ONE_OFF_PURCHASES_DEFAULT_LIMIT, scope}: Scopable<OneOffPurchasesQuery>,
	): Promise<OneOffPurchases | ScopedOneOffPurchases> {
		const start = periodStart(period, interval);
		if (start > asOf) throw new BadRequestException(ONE_OFF_PURCHASES_FUTURE_PERIOD);
		const end = addDays(nextPeriodStart(start, interval), -1);
		const baseCurrency = totalsCurrency(owner);
		const find = async (through: string | null, bankAccountIds?: Report['bankAccountIds']) =>
			baseCurrency === null || through === null
				? []
				: this.findBiggest(owner.id, await this.recurringSeriesService.findBills(owner.id, asOf), {
						from: start,
						through,
						limit,
						bankAccountIds,
					});
		if (!scope) {
			const through = end < asOf ? end : asOf;
			return {baseCurrency, interval, start, end, through, purchases: await find(through)};
		}

		const report = await this.reportScopeService.scoped(owner, scope, asOf);
		const {through} = report.count({start, end});
		return {
			baseCurrency,
			interval,
			start,
			end,
			through,
			purchases: await find(through, report.bankAccountIds),
			scope: report.describe({start, end}),
		};
	}

	/** The one-off purchases from `from` through `through`, biggest first. */
	async findBiggest(
		accountId: Account['id'],
		bills: RecurringBills,
		{from, through, limit, categorizedOnly = false, bankAccountIds}: Biggest,
	): Promise<BankTransactionResponse[]> {
		const window = await this.purchases(accountId, bills, oneOffWindowStart(through), through, bankAccountIds)
			.select('COUNT(*)::int', 'count')
			.addSelect(
				`(percentile_disc(${ONE_OFF_PERCENTILE}) WITHIN GROUP (ORDER BY ${AMOUNT}))::text`,
				'atPercentile',
			)
			.getRawOne<{count: number; atPercentile: string | null}>();
		const query = this.purchases(accountId, bills, from, through, bankAccountIds)
			.select('"transaction"."id"', 'id')
			.andWhere(`${AMOUNT} > :bar::numeric`, {bar: oneOffBar(window!)})
			.orderBy(AMOUNT, 'DESC')
			.addOrderBy('"transaction"."date"', 'DESC')
			.addOrderBy('"transaction"."id"', 'ASC')
			.limit(limit);
		if (categorizedOnly) query.andWhere(`NOT ${SQL_NO_USABLE_CATEGORY}`);
		const rows = await query.getRawMany<{id: string}>();
		return this.bankTransactionService.findByIds(
			accountId,
			rows.map(({id}) => id),
		);
	}

	private purchases(
		accountId: Account['id'],
		bills: RecurringBills,
		from: string,
		to: string,
		bankAccountIds: Report['bankAccountIds'],
	) {
		const query = createOwnerScopedQuery(this.bankTransactionRepository, accountId, bankAccountIds);
		applyBankTransactionFilters(query, {date: {from, to}, baseAmount: 'PRESENT', cashFlows: ['SPENDING']});
		return query.andWhere(SQL_PURCHASE).andWhere(`NOT ${SQL_RECURRING_BILL}`, recurringBillParameters(bills));
	}
}
