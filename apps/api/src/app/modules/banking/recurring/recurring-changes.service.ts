import {BadRequestException, Injectable} from '@nestjs/common';
import {InjectRepository} from '@nestjs/typeorm';
import type {RecurringChange, RecurringChanges, RecurringChangesQuery, RecurringSeriesLine} from '@wisp/contracts';
import {Repository} from 'typeorm';

import {Account} from '@modules/account/account.entity';

import {RECURRING_CHANGES_FUTURE_MONTH} from '../api/constants/banking-messages.constants';
import {BankTransaction} from '../bank-transaction.entity';
import {createOwnerScopedQuery} from '../services/bank-transaction-filters';
import {type CoveredDays, DataCoverageService} from '../services/data-coverage.service';
import {priceChangeIn} from './recurring-changes';
import {type DetectedRecurringSeries, earlierPaymentDay} from './recurring-series-detection';
import {RecurringSeriesService} from './recurring-series.service';

/** Which of an owner's bills are new, and what changed among them in a month. */
@Injectable()
export class RecurringChangesService {
	constructor(
		@InjectRepository(BankTransaction)
		private readonly bankTransactionRepository: Repository<BankTransaction>,
		private readonly recurringSeriesService: RecurringSeriesService,
		private readonly dataCoverageService: DataCoverageService,
	) {}

	async getChanges({id: accountId}: Pick<Account, 'id'>, query: RecurringChangesQuery): Promise<RecurringChanges> {
		const {month, asOf} = query;
		if (`${month}-01` > asOf) throw new BadRequestException(RECURRING_CHANGES_FUTURE_MONTH);
		const [{shown}, covered] = await Promise.all([
			this.recurringSeriesService.findBills(accountId, asOf),
			this.dataCoverageService.findCovered({id: accountId}, asOf),
		]);
		const inMonth = (date: string) => date.startsWith(month) && date <= asOf;
		const changed = shown.flatMap((entry) => {
			const change = priceChangeIn(entry.priceHistory ?? [], inMonth);
			return change ? [{entry, ...change}] : [];
		});
		const added = await this.findNew(
			accountId,
			shown.filter(({firstDate}) => inMonth(firstDate)),
			covered,
		);
		const logos = await this.recurringSeriesService.latestPaymentLogos(accountId, [
			...changed.map(({entry}) => entry),
			...added,
		]);
		return {
			month,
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

	/** Only a payee whose data reaches back to where an earlier payment would be: before that, old bills look new. */
	async findNew(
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
