import {Injectable} from '@nestjs/common';
import type {
	PeriodScopable,
	RecurringChange,
	RecurringChanges,
	RecurringChangesQuery,
	RecurringSeriesLine,
	ReportScopeQuery,
} from '@wisp/contracts';

import {invalidRequest} from '@core/errors/wisp.error';
import {Account} from '@modules/account/account.entity';

import {BankTransaction} from '../bank-transaction.entity';
import {monthStart} from '../reports/calendar';
import {type CoveredDays, DataCoverageService} from '../reports/data-coverage.service';
import type {OneReading} from '../reports/one-reading';
import {type ReportOwner, ReportScopeService, reportCalendar, reportPeriod} from '../reports/report-scope.service';
import {createOwnerScopedQuery} from '../transactions/bank-transaction-filters';
import {priceChangeIn} from './recurring-changes';
import {type DetectedRecurringSeries, earlierPaymentDay} from './recurring-series-detection';
import {type LatestDetection, RecurringSeriesService, countedBy} from './recurring-series.service';

@Injectable()
export class RecurringChangesService {
	constructor(
		private readonly recurringSeriesService: RecurringSeriesService,
		private readonly dataCoverageService: DataCoverageService,
		private readonly reportScopeService: ReportScopeService,
	) {}

	async getChanges(
		owner: ReportOwner,
		{month, asOf, scope}: PeriodScopable<RecurringChangesQuery, 'month'>,
	): Promise<RecurringChanges> {
		const calendar = reportCalendar(owner, scope);
		const {start, end} = reportPeriod(scope, calendar, asOf, month ? monthStart(month, calendar) : asOf);
		if (start > asOf) throw invalidRequest([{field: 'month', rule: "The month can't start after the given date."}]);
		return this.recurringSeriesService.withLatestDetection(owner.id, (reading, latest) =>
			this.readChanges(owner, {start, end, asOf, scope}, reading, latest),
		);
	}

	private async readChanges(
		owner: ReportOwner,
		{start, end, asOf, scope}: {start: string; end: string; asOf: string; scope?: ReportScopeQuery},
		reading: OneReading,
		latest: LatestDetection,
	): Promise<RecurringChanges> {
		const {id: accountId} = owner;
		const report = await this.reportScopeService.scoped(owner, scope, asOf, reading);
		const covered = await this.dataCoverageService.findCovered(owner, asOf, reading);
		const counted = countedBy(report, asOf);
		const {shownInAccounts} = await this.recurringSeriesService.findBills(accountId, counted, reading, latest);
		const inPeriod = (date: string) => start <= date && date <= end;
		const changed = shownInAccounts.flatMap((entry) => {
			const change = priceChangeIn(entry.priceHistory ?? [], inPeriod);
			return change ? [{entry, ...change}] : [];
		});
		const added = await this.findNew(
			accountId,
			shownInAccounts.filter(({firstDate}) => inPeriod(firstDate)),
			covered,
			reading,
		);
		const logos = await this.recurringSeriesService.latestPaymentLogos(
			accountId,
			[...changed.map(({entry}) => entry), ...added],
			reading,
		);
		return {
			month: start.slice(0, 7),
			changes: [
				...changed.map(({entry, priceChange, amount}): RecurringChange => ({
					kind: 'PRICE_CHANGE',
					series: toSeriesLine(entry, logos),
					priceChange,
					amount,
				})),
				...added.map((entry): RecurringChange => ({
					kind: 'NEW_SERIES',
					series: toSeriesLine(entry, logos),
					firstDate: entry.firstDate,
					amount: entry.priceHistory?.[0].firstAmount ?? entry.typicalAmount,
				})),
			],
		};
	}

	async findNew(
		accountId: Account['id'],
		series: DetectedRecurringSeries[],
		covered: CoveredDays,
		reading: OneReading,
	): Promise<DetectedRecurringSeries[]> {
		if (series.length === 0) return [];
		const rows = await createOwnerScopedQuery(reading.getRepository(BankTransaction), accountId)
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
}

export function toSeriesLine(entry: DetectedRecurringSeries, logos: ReadonlyMap<string, string>): RecurringSeriesLine {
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
