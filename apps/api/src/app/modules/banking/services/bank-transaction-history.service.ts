import {Injectable} from '@nestjs/common';
import {InjectRepository} from '@nestjs/typeorm';
import {
	type BankTransactionBreakdown,
	type BankTransactionBreakdownPart,
	type BankTransactionBreakdownPeriod,
	type BankTransactionBreakdownQuery,
	type BankTransactionCategory,
	type DateRange,
	type PeriodScopable,
	type ScopedBankTransactionBreakdown,
} from '@wisp/contracts';
import {Repository} from 'typeorm';

import {invalidRequest} from '@core/errors/wisp-error';
import {Account} from '@modules/account/account.entity';

import {BANKING_TRANSACTION_BREAKDOWN_RANGE} from '../api/constants/banking-messages.constants';
import {sqlFinancialEvent} from '../bank-transaction-row-rules';
import {BankTransaction} from '../bank-transaction.entity';
import {addDays} from '../banking.utils';
import {type ReportingOwner, totalsCurrency} from '../reporting-currency';
import {formatCents, parseCents, periodStarts, periodWindows, windowsFrom} from '../summary/bank-transaction-summary';
import {type Report, countWindow} from '../summary/report-scope';
import {
	SQL_BASE_AMOUNT,
	SQL_CATEGORY_KEY,
	SQL_INCOME,
	SQL_INCOME_SOURCE,
	SQL_MERCHANT_GROUP,
	SQL_SPENDING,
	applyBankTransactionFilters,
	createOwnerScopedQuery,
	findFirstTransactionDate,
	selectPeriodStart,
} from './bank-transaction-filters';
import {MerchantSpendingService} from './merchant-spending.service';
import {type ReportOwner, ReportScopeService, chartRange, reportCalendar} from './report-scope.service';

type PartRow = {start: string; key: string; amount: string; count: number};
type StoredRow = Omit<PartRow, 'key'> & {key: string | null; missingBaseAmount: number};
type SourceRow = {
	key: string;
	name: string;
	category: BankTransactionCategory | null;
	merchantGroupId: string | null;
};
type SourceDetails = Pick<BankTransactionBreakdownPart, 'label' | 'merchantLogoUrl' | 'category' | 'merchantGroupId'>;

const SQL_SOURCE_KEY = `COALESCE(${SQL_MERCHANT_GROUP}, ${SQL_INCOME_SOURCE})`;

const COUNTED_SQL: Record<BankTransactionBreakdownQuery['by'], string> = {
	category: SQL_SPENDING,
	source: SQL_INCOME,
	allCategories: `("transaction"."category" IS NOT NULL OR NOT ${sqlFinancialEvent('"transaction"')})`,
};

@Injectable()
export class BankTransactionHistoryService {
	constructor(
		@InjectRepository(BankTransaction)
		private readonly bankTransactionRepository: Repository<BankTransaction>,
		private readonly merchantSpendingService: MerchantSpendingService,
		private readonly reportScopeService: ReportScopeService,
	) {}

	async getBreakdown(
		owner: ReportingOwner & ReportOwner,
		{scope, ...query}: PeriodScopable<BankTransactionBreakdownQuery, 'from' | 'to'>,
	): Promise<BankTransactionBreakdown | ScopedBankTransactionBreakdown> {
		const {interval, by, asOf} = query;
		const calendar = reportCalendar(owner, scope);
		const {from, to, first} = chartRange(query, scope, calendar);
		const starts = periodStarts(interval, from, to, asOf, calendar);
		if (!starts) throw invalidRequest([{field: 'from', rule: BANKING_TRANSACTION_BREAKDOWN_RANGE}]);
		const range = {interval, by, to, asOf};
		if (!scope && by === 'allCategories') {
			const firstDate = await findFirstTransactionDate(this.bankTransactionRepository, owner.id);
			const everyAccount = {bankAccountIds: undefined, calendar};
			return (await this.buildBreakdown(owner, range, starts, {from: starts[0], to}, everyAccount, firstDate))
				.breakdown;
		}
		const report = await this.reportScopeService.scoped(owner, scope, asOf);
		const firstDay = first ?? starts[0];
		const description = report.describe({start: firstDay, end: to});
		const days = {from: firstDay, to: description.through ?? addDays(firstDay, -1)};
		const {breakdown, storedPeriods} = await this.buildBreakdown(owner, range, starts, days, report, starts[0]);
		return {
			...breakdown,
			periods: windowsFrom(breakdown.periods, firstDay).map(({from: periodFrom, ...period}) => {
				const excluded = storedPeriods.get(period.start) ?? {missingBaseAmount: 0};
				const {known, ...counted} = countWindow(
					report,
					{...period, from: periodFrom},
					{interval, asOf},
					storedPeriods.has(period.start),
				);
				return {...period, ...counted, start: periodFrom, ...(!known && {total: null}), excluded};
			}),
			scope: description,
		};
	}

	private async buildBreakdown(
		owner: ReportingOwner,
		{interval, by, to, asOf}: Omit<BankTransactionBreakdownQuery, 'from'>,
		starts: readonly string[],
		days: DateRange,
		{bankAccountIds, calendar}: Pick<Report, 'bankAccountIds' | 'calendar'>,
		firstDate: string | null,
	): Promise<{breakdown: BankTransactionBreakdown; storedPeriods: ReadonlyMap<string, {missingBaseAmount: number}>}> {
		const {id: accountId} = owner;
		const baseCurrency = totalsCurrency(owner);
		const key = by === 'source' ? SQL_SOURCE_KEY : SQL_CATEGORY_KEY;
		const counted = COUNTED_SQL[by];
		const inParts = by === 'allCategories' ? counted : `(${counted} AND ${SQL_BASE_AMOUNT} IS NOT NULL)`;
		const storedQuery = () => {
			const query = createOwnerScopedQuery(this.bankTransactionRepository, accountId, bankAccountIds);
			applyBankTransactionFilters(query, {date: days});
			return query;
		};
		const partsQuery = () => storedQuery().andWhere(inParts);

		const [rows, sources] = await Promise.all([
			selectPeriodStart(storedQuery(), interval, calendar)
				.addSelect(`CASE WHEN ${inParts} THEN ${key} END`, 'key')
				.addSelect(`ROUND(COALESCE(SUM(${SQL_BASE_AMOUNT}), 0), 2)::text`, 'amount')
				.addSelect('COUNT(*)::int', 'count')
				.addSelect(
					`COUNT(*) FILTER (WHERE ${counted} AND ${SQL_BASE_AMOUNT} IS NULL)::int`,
					'missingBaseAmount',
				)
				.groupBy('1')
				.addGroupBy('2')
				.getRawMany<StoredRow>(),
			by === 'source'
				? partsQuery()
						.select(key, 'key')
						.addSelect(`mode() WITHIN GROUP (ORDER BY "transaction"."displayDescription")`, 'name')
						.addSelect(
							`(array_agg("transaction"."category" ORDER BY "transaction"."date" DESC, "transaction"."id" DESC))[1]`,
							'category',
						)
						.addSelect(`MIN(${SQL_MERCHANT_GROUP})`, 'merchantGroupId')
						.groupBy('1')
						.getRawMany<SourceRow>()
				: Promise.resolve([]),
		]);
		const details = await this.sourceDetails(accountId, sources);
		const sign = by === 'category' ? -1n : 1n;
		const totalByStart = new Map<string, bigint>();
		const partsByStart = new Map<string, PartRow[]>();
		const storedPeriods = new Map<string, {missingBaseAmount: number}>();
		for (const {key: part, ...row} of rows) {
			const missing = storedPeriods.get(row.start)?.missingBaseAmount ?? 0;
			storedPeriods.set(row.start, {missingBaseAmount: missing + row.missingBaseAmount});
			if (part === null) continue;
			partsByStart.set(row.start, [...(partsByStart.get(row.start) ?? []), {...row, key: part}]);
			totalByStart.set(row.start, (totalByStart.get(row.start) ?? 0n) + sign * parseCents(row.amount));
		}

		const periods = periodWindows(interval, starts, to, asOf, firstDate, calendar).map(
			(window): BankTransactionBreakdownPeriod => {
				const periodParts = (partsByStart.get(window.start) ?? [])
					.map((row) => ({key: row.key, cents: sign * parseCents(row.amount), count: row.count}))
					.filter((part) => part.cents !== 0n || by === 'allCategories')
					.sort((left, right) => {
						if (left.cents !== right.cents) return left.cents > right.cents ? -1 : 1;
						return left.key < right.key ? -1 : 1;
					});
				return {
					...window,
					total: formatCents(totalByStart.get(window.start) ?? 0n),
					parts: periodParts.map((part) => ({
						key: part.key,
						label: part.key,
						amount: formatCents(part.cents),
						count: part.count,
						...details.get(part.key),
					})),
				};
			},
		);
		return {breakdown: {baseCurrency, interval, by, periods}, storedPeriods};
	}

	private async sourceDetails(
		accountId: Account['id'],
		sources: readonly SourceRow[],
	): Promise<Map<string, SourceDetails>> {
		const merchants = await this.merchantSpendingService.findNamesAndLogos(
			accountId,
			sources.flatMap(({merchantGroupId}) => merchantGroupId ?? []),
		);
		return new Map(
			sources.map(({key, name, category, merchantGroupId}) => {
				const merchant = merchantGroupId ? merchants.get(merchantGroupId) : undefined;
				return [
					key,
					{
						label: merchant?.name ?? name,
						merchantLogoUrl: merchant?.logoUrl ?? null,
						category,
						merchantGroupId,
					},
				];
			}),
		);
	}
}
