import {Injectable} from '@nestjs/common';
import {
	type BankTransaction as BankTransactionResponse,
	type DateRange,
	ONE_OFF_PURCHASES_DEFAULT_LIMIT,
	type OneOffPurchasesQuery,
	type PeriodScopable,
	type ScopedOneOffPurchases,
} from '@wisp/contracts';

import {Account} from '@modules/account/account.entity';

import {type ReportingOwner, totalsCurrency} from '../amount-conversion/reporting-currency';
import {BankTransaction} from '../bank-transaction.entity';
import {
	type RecurringBills,
	type RecurringReading,
	RecurringSeriesService,
} from '../recurring/recurring-series.service';
import {
	SQL_BASE_AMOUNT,
	SQL_NO_USABLE_CATEGORY,
	SQL_RECURRING_BILL,
	applyBankTransactionFilters,
	createOwnerScopedQuery,
	recurringBillParameters,
} from '../transactions/bank-transaction-filters';
import {BankTransactionService} from '../transactions/bank-transaction.service';
import {ONE_OFF_PERCENTILE, oneOffBar, oneOffWindowStart} from './one-off-purchases';
import type {OneReading} from './one-reading';
import type {Report} from './report-scope';
import {type PeriodKeys, type ReportOwner, ReportScopeService} from './report-scope.service';

const AMOUNT = `ABS(${SQL_BASE_AMOUNT})`;
const SQL_PURCHASE = `("transaction"."creditDebitIndicator" = 'DBIT' AND ("transaction"."category" IS NULL OR "transaction"."category" NOT IN ('TRANSFER_OUT', 'REFUND')))`;

type Biggest = {
	from: string;
	through: string;
	limit: number;
	categorizedOnly?: boolean;
	bankAccountIds?: Report['bankAccountIds'];
};

@Injectable()
export class OneOffPurchaseService {
	constructor(
		private readonly recurringSeriesService: RecurringSeriesService,
		private readonly bankTransactionService: BankTransactionService,
		private readonly reportScopeService: ReportScopeService,
	) {}

	async getOneOffPurchases(
		owner: ReportingOwner & ReportOwner,
		{limit = ONE_OFF_PURCHASES_DEFAULT_LIMIT, ...query}: PeriodScopable<OneOffPurchasesQuery, PeriodKeys>,
	): Promise<ScopedOneOffPurchases> {
		return this.recurringSeriesService.withLatestDetection(owner.id, async (recurring) => {
			const period = await this.reportScopeService.askedPeriod(owner, query, recurring.reading);
			const {interval, start, end, bankAccountIds, missingDays} = period;
			const baseCurrency = totalsCurrency(owner);
			const through = await period.lastCountedDay();
			const answer = {baseCurrency, interval, start, end, through, scope: period.describe()};
			if (baseCurrency === null || through === null) return {...answer, purchases: []};
			const bills = await this.recurringSeriesService.findBills(owner.id, {through, missingDays}, recurring);
			const biggest = {from: start, through, limit, bankAccountIds};
			return {...answer, purchases: await this.findBiggest(owner.id, bills, biggest, recurring)};
		});
	}

	async findBiggest(
		accountId: Account['id'],
		bills: RecurringBills,
		{from, through, limit, categorizedOnly = false, bankAccountIds}: Biggest,
		recurring: RecurringReading,
	): Promise<BankTransactionResponse[]> {
		const purchases = (first: string) =>
			this.purchases(accountId, bills, {from: first, to: through}, bankAccountIds, recurring.reading);
		const window = await purchases(oneOffWindowStart(through))
			.select('COUNT(*)::int', 'count')
			.addSelect(
				`(percentile_disc(${ONE_OFF_PERCENTILE}) WITHIN GROUP (ORDER BY ${AMOUNT}))::text`,
				'atPercentile',
			)
			.getRawOne<{count: number; atPercentile: string | null}>();
		const query = purchases(from)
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
			recurring,
		);
	}

	private purchases(
		accountId: Account['id'],
		bills: RecurringBills,
		date: DateRange,
		bankAccountIds: Report['bankAccountIds'],
		reading: OneReading,
	) {
		const query = createOwnerScopedQuery(reading.getRepository(BankTransaction), accountId, bankAccountIds);
		applyBankTransactionFilters(query, {date, baseAmount: 'PRESENT', cashFlows: ['SPENDING']});
		return query.andWhere(SQL_PURCHASE).andWhere(`NOT ${SQL_RECURRING_BILL}`, recurringBillParameters(bills));
	}
}
