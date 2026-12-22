import {Injectable} from '@nestjs/common';
import {InjectRepository} from '@nestjs/typeorm';
import {
	type BankTransaction as BankTransactionResponse,
	ONE_OFF_PURCHASES_DEFAULT_LIMIT,
	type OneOffPurchasesQuery,
	type PeriodScopable,
	type ScopedOneOffPurchases,
} from '@wisp/contracts';
import {Repository} from 'typeorm';

import {Account} from '@modules/account/account.entity';

import {type ReportingOwner, totalsCurrency} from '../amount-conversion/reporting-currency';
import {BankTransaction} from '../bank-transaction.entity';
import {type RecurringBills, RecurringSeriesService} from '../recurring/recurring-series.service';
import {
	SQL_BASE_AMOUNT,
	SQL_NO_USABLE_CATEGORY,
	SQL_RECURRING_BILL,
	applyBankTransactionFilters,
	createOwnerScopedQuery,
	recurringBillParameters,
} from '../transactions/bank-transaction-filters';
import {BankTransactionService} from '../transactions/bank-transaction.service';
import {periodEndIn, periodGrid} from './calendar';
import {ONE_OFF_PERCENTILE, oneOffBar, oneOffWindowStart} from './one-off-purchases';
import {type Report, isKnown} from './report-scope';
import {
	type PeriodKeys,
	type ReportOwner,
	ReportScopeService,
	askedPeriod,
	futurePeriodRefusal,
	reportCalendar,
} from './report-scope.service';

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
		@InjectRepository(BankTransaction)
		private readonly bankTransactionRepository: Repository<BankTransaction>,
		private readonly recurringSeriesService: RecurringSeriesService,
		private readonly bankTransactionService: BankTransactionService,
		private readonly reportScopeService: ReportScopeService,
	) {}

	async getOneOffPurchases(
		owner: ReportingOwner & ReportOwner,
		{limit = ONE_OFF_PURCHASES_DEFAULT_LIMIT, scope, ...own}: PeriodScopable<OneOffPurchasesQuery, PeriodKeys>,
	): Promise<ScopedOneOffPurchases> {
		const query = askedPeriod(own, scope);
		const {interval, period, asOf} = query;
		const grid = periodGrid(query, reportCalendar(owner, scope));
		const start = grid.startOf(period);
		if (start > asOf) throw futurePeriodRefusal(scope);
		const end = periodEndIn(grid, start);
		const baseCurrency = totalsCurrency(owner);
		const find = async (through: string | null, bankAccountIds?: Report['bankAccountIds']) =>
			baseCurrency === null || through === null
				? []
				: this.findBiggest(owner.id, await this.recurringSeriesService.findBills(owner.id, through), {
						from: start,
						through,
						limit,
						bankAccountIds,
					});
		const report = await this.reportScopeService.scoped(owner, scope, asOf);
		const counted = report.count({start, end});
		const stored =
			counted.through !== null && !counted.covered
				? await this.reportScopeService.findStoredPeriods(owner.id, report, [
						{from: start, to: counted.through},
					])
				: new Set<string>();
		const through = isKnown(counted, stored.has(start)) ? counted.through : null;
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
