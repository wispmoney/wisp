import {BadRequestException, Injectable} from '@nestjs/common';
import {InjectRepository} from '@nestjs/typeorm';
import {
	type BankTransaction as BankTransactionResponse,
	ONE_OFF_PURCHASES_DEFAULT_LIMIT,
	type OneOffPurchases,
	type OneOffPurchasesQuery,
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
import {
	SQL_BASE_AMOUNT,
	SQL_NO_USABLE_CATEGORY,
	SQL_RECURRING_BILL,
	applyBankTransactionFilters,
	createOwnerScopedQuery,
	recurringBillParameters,
} from './bank-transaction-filters';
import {BankTransactionService} from './bank-transaction.service';

const AMOUNT = `ABS(${SQL_BASE_AMOUNT})`;
/** Money handed to another person or account buys nothing, and a refund category on a payment marks money back. */
const SQL_PURCHASE = `("transaction"."creditDebitIndicator" = 'DBIT' AND ("transaction"."category" IS NULL OR "transaction"."category" NOT IN ('TRANSFER_OUT', 'REFUND')))`;

type Biggest = {
	from: string;
	through: string;
	limit: number;
	/** Leaves out payments without a category. */
	categorizedOnly?: boolean;
};

@Injectable()
export class OneOffPurchaseService {
	constructor(
		@InjectRepository(BankTransaction)
		private readonly bankTransactionRepository: Repository<BankTransaction>,
		private readonly recurringSeriesService: RecurringSeriesService,
		private readonly bankTransactionService: BankTransactionService,
	) {}

	async getOneOffPurchases(
		owner: ReportingOwner,
		{interval, period, asOf, limit = ONE_OFF_PURCHASES_DEFAULT_LIMIT}: OneOffPurchasesQuery,
	): Promise<OneOffPurchases> {
		const start = periodStart(period, interval);
		if (start > asOf) throw new BadRequestException(ONE_OFF_PURCHASES_FUTURE_PERIOD);
		const end = addDays(nextPeriodStart(start, interval), -1);
		const through = end < asOf ? end : asOf;
		const baseCurrency = totalsCurrency(owner);
		const purchases =
			baseCurrency === null
				? []
				: await this.findBiggest(owner.id, await this.recurringSeriesService.findBills(owner.id, asOf), {
						from: start,
						through,
						limit,
					});
		return {baseCurrency, interval, start, end, through, purchases};
	}

	/** The one-off purchases from `from` through `through`, biggest first. */
	async findBiggest(
		accountId: Account['id'],
		bills: RecurringBills,
		{from, through, limit, categorizedOnly = false}: Biggest,
	): Promise<BankTransactionResponse[]> {
		const window = await this.purchases(accountId, bills, oneOffWindowStart(through), through)
			.select('COUNT(*)::int', 'count')
			.addSelect(
				`(percentile_disc(${ONE_OFF_PERCENTILE}) WITHIN GROUP (ORDER BY ${AMOUNT}))::text`,
				'atPercentile',
			)
			.getRawOne<{count: number; atPercentile: string | null}>();
		const query = this.purchases(accountId, bills, from, through)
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

	private purchases(accountId: Account['id'], bills: RecurringBills, from: string, to: string) {
		const query = createOwnerScopedQuery(this.bankTransactionRepository, accountId);
		applyBankTransactionFilters(query, {date: {from, to}, baseAmount: 'PRESENT', cashFlows: ['SPENDING']});
		return query.andWhere(SQL_PURCHASE).andWhere(`NOT ${SQL_RECURRING_BILL}`, recurringBillParameters(bills));
	}
}
