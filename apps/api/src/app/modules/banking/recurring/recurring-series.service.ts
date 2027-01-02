import {Injectable, Logger} from '@nestjs/common';
import {InjectRepository} from '@nestjs/typeorm';
import {
	type BankTransactionCategory,
	type BankTransactionRecurring,
	RECURRING_EXPECTED_MAX_DAYS,
	RECURRING_UPCOMING_DAYS,
	type RecurringCancellation,
	type RecurringContinuation,
	type RecurringDuePayment,
	type RecurringExpectedPayment,
	type RecurringExpectedPayments,
	type RecurringExpectedQuery,
	type RecurringNextMonth,
	type RecurringSeries,
	type RecurringSeriesBrief,
	type RecurringSeriesCancelledUpdate,
	type RecurringSeriesDirection,
	type RecurringSeriesList,
	type RecurringSeriesLists,
	type RecurringSeriesThisMonth,
	type RecurringSummary,
	type RecurringThisMonth,
	type ReportScopeQuery,
	type ScopedRecurringExpectedPayments,
	type ScopedRecurringSeriesLists,
	type ScopedRecurringSummary,
} from '@wisp/contracts';
import {type EntityManager, In, Repository, type SelectQueryBuilder} from 'typeorm';

import {rawQuery} from '@core/database/raw-query';
import {safeErrorName} from '@core/errors/safe-error-name';
import {invalidRequest} from '@core/errors/wisp.error';
import {addDays, daysBetween} from '@core/time/days';
import {Account} from '@modules/account/account.entity';

import {type ReportingOwner, totalsCurrency} from '../amount-conversion/reporting-currency';
import {sqlHiddenAccount, sqlPending} from '../bank-transaction-row-rules';
import {BankTransaction} from '../bank-transaction.entity';
import type {MerchantKind} from '../categorization/bank-transaction-categorization.types';
import {recurringError} from '../errors/banking.error';
import {MerchantLogoService} from '../merchant-logos/merchant-logo.service';
import {ownedBankAccountSql} from '../owned-rows-sql';
import {formatCents, sumCents} from '../reports/bank-transaction-summary';
import {addMonths, lastDayOfCalendarMonth} from '../reports/calendar';
import type {CoverageOwner} from '../reports/data-coverage.service';
import {type OneReading, fromOneReading} from '../reports/one-reading';
import {type Report, monthPeriod} from '../reports/report-scope';
import {RANGE_BACKWARDS, type ReportOwner, ReportScopeService} from '../reports/report-scope.service';
import {
	SQL_COUNTED_IN_TOTALS,
	SQL_MERCHANT_KEY_NAME,
	createOwnerScopedQuery,
} from '../transactions/bank-transaction-filters';
import {type ContinuationPair, findContinuationPairs} from './recurring-continuation';
import {RecurringContinuationUnlink} from './recurring-continuation-unlink.entity';
import {inferRecurringIdentities} from './recurring-payee-identity';
import {RecurringSeriesCancellation} from './recurring-series-cancellation.entity';
import {
	assignDecisions,
	cancelledSeries,
	decideOnSeries,
	decidedSeries,
	keptSeries,
} from './recurring-series-decisions';
import {
	type DetectedRecurringSeries,
	type RecurringCandidate,
	type UndatedRecurringSeries,
	atDate,
	detectUndatedRecurringSeries,
	expectedDatesBetween,
	expectedDatesThrough,
	outsideMissingDays,
	paymentMonth,
	seriesFrom,
} from './recurring-series-detection';
import {isOrdinaryRetailExpense} from './recurring-series-eligibility';
import {RecurringSeriesHide} from './recurring-series-hide.entity';
import {RecurringSnapshot} from './recurring-snapshot.entity';

const REFUND = 'REFUND' satisfies BankTransactionCategory;
// apps/api/docs/recurring-detection.md, "When the stored result is reused": any change to detection output or `toPayload` raises this version.
export const RECURRING_DETECTION_RULES_VERSION = '21';
const UPCOMING_COUNT = 3;
const CHANGE_NOTES_FOLDED_AFTER = 32;
const NO_HISTORY = 'none';
const HISTORY_VERSION_SQL = `md5(concat_ws('|',
	(SELECT string_agg(bank_account."id"::text || CASE WHEN ${sqlHiddenAccount('bank_account')} THEN ':hidden' ELSE '' END, ',' ORDER BY bank_account."id") FROM "bank_accounts" bank_account
		WHERE ${ownedBankAccountSql('account."id"', 'bank_account."id"')}),
	(SELECT COALESCE(SUM(change."weight"), 0) FROM "bank_history_changes" change WHERE change."accountId" = account."id")))`;
const decisionsSql = (table: string) =>
	`(SELECT COALESCE(json_agg(decision), '[]'::json) FROM "${table}" decision WHERE decision."accountId" = account."id")`;
const HISTORY_CHANGE_NOTES_SQL = `(SELECT COUNT(*)::int FROM "bank_history_changes" change WHERE change."accountId" = account."id")`;
const CANDIDATE_COLUMNS: readonly [sql: string, alias: keyof CandidateRow][] = [
	['"transaction"."id"', 'id'],
	['"transaction"."bankAccountId"', 'bankAccountId'],
	['"transaction"."bookingDate"::text', 'date'],
	['"transaction"."merchantKey"', 'merchantKey'],
	['"transaction"."currency"', 'currency'],
	['ROUND(ABS("transaction"."amount") * 100)::text', 'amountCents'],
	['ROUND(ABS("transaction"."amountInBaseCurrency") * 100)::text', 'baseAmountCents'],
	['"transaction"."displayDescription"', 'name'],
	['"transaction"."category"', 'category'],
	['"transaction"."description"', 'description'],
	['"transaction"."counterpartyName"', 'counterpartyName'],
	['"transaction"."counterpartyIban"', 'counterpartyIban'],
	['"transaction"."transactionType"', 'transactionType'],
	[
		`(SELECT merchant."kind" FROM "merchants" merchant WHERE merchant."accountId" = :accountId
			AND merchant."key" = ${SQL_MERCHANT_KEY_NAME})`,
		'merchantKind',
	],
];

const COUNTED_COLUMNS = CANDIDATE_COLUMNS.slice(0, 9);

export type RecurringBills = {
	transactionIds: string[];
	due: Array<{latestTransactionId: string; from: string}>;
	shownInAccounts: DetectedRecurringSeries[];
};

type Cancelled = RecurringSeriesCancellation & {cancelledOn: string};

const isCancelled = (answer: RecurringSeriesCancellation): answer is Cancelled => answer.cancelledOn !== null;

type Continuation = {
	linked: boolean;
	older: UndatedRecurringSeries;
	newer: UndatedRecurringSeries;
	saved: RecurringContinuationUnlink[];
};

// JSON: has no bigint.
const CENTS_FIELDS = ['usualBaseAmount'] as const;
type CentsField = (typeof CENTS_FIELDS)[number];
type StoredSeries = Omit<UndatedRecurringSeries, CentsField> & {[field in CentsField]: string | null} & {
	retail: boolean;
};
type SnapshotPayload = {
	series: StoredSeries[];
	pairs: {older: number; newer: number; joined: StoredSeries}[];
};

type StoredState = {
	payload: SnapshotPayload;
	hides: RecurringSeriesHide[];
	cancellations: RecurringSeriesCancellation[];
	unlinks: RecurringContinuationUnlink[];
	countedIds: string[];
};

type Detection = {
	series: UndatedRecurringSeries[];
	pairs: ContinuationPair[];
	retail: Set<string>;
};

type VersionedDetection = {inputVersion: string; detection: Detection};

export type RecurringReading = {reading: OneReading; detection: Detection};

type ReadState = {
	detected: UndatedRecurringSeries[];
	hidesBySeries: Map<string, RecurringSeriesHide[]>;
	cancellationsBySeries: Map<string, Cancelled[]>;
	continuationBySeries: Map<string, Continuation>;
	unlinkIds: Set<string>;
};

type CandidateRow = {
	id: string;
	bankAccountId: string;
	date: string;
	merchantKey: string;
	currency: string;
	amountCents: string;
	baseAmountCents: string | null;
	name: string;
	category: BankTransactionCategory | null;
	description: string | null;
	counterpartyName: string | null;
	counterpartyIban: string | null;
	transactionType: string | null;
	merchantKind: MerchantKind | null;
};

@Injectable()
export class RecurringSeriesService {
	private readonly logger = new Logger(RecurringSeriesService.name);

	constructor(
		@InjectRepository(BankTransaction)
		private readonly bankTransactionRepository: Repository<BankTransaction>,
		@InjectRepository(RecurringSeriesHide)
		private readonly hideRepository: Repository<RecurringSeriesHide>,
		@InjectRepository(RecurringSeriesCancellation)
		private readonly cancellationRepository: Repository<RecurringSeriesCancellation>,
		@InjectRepository(RecurringContinuationUnlink)
		private readonly unlinkRepository: Repository<RecurringContinuationUnlink>,
		@InjectRepository(RecurringSnapshot)
		private readonly snapshotRepository: Repository<RecurringSnapshot>,
		private readonly merchantLogoService: MerchantLogoService,
		private readonly reportScopeService: ReportScopeService,
	) {}

	// apps/api/docs/recurring-detection.md, "When the stored result is reused": overlapping reads share one detection per history version.
	private readonly detecting = new Map<string, {readers: number; versions: Map<string, Promise<Detection>>}>();

	async list(
		owner: ReportingOwner & ReportOwner,
		asOf: string,
		scope?: ReportScopeQuery,
	): Promise<ScopedRecurringSeriesLists> {
		return this.withLatestDetection(owner.id, async (recurring) => {
			const {counted, described} = await this.countMonth(owner, asOf, scope, recurring.reading);
			return {...(await this.readLists(owner, asOf, counted, recurring)), scope: described};
		});
	}

	// apps/api/docs/recurring-detection.md, "When the stored result is reused": a report detects before its reading starts, and never stores inside it.
	async withLatestDetection<Answer>(
		accountId: Account['id'],
		read: (recurring: RecurringReading) => Promise<Answer>,
	): Promise<Answer> {
		const latest = await this.detect(accountId);
		return fromOneReading(this.bankTransactionRepository.manager, async (reading) =>
			read({reading, detection: await this.detectionIn(accountId, reading, latest)}),
		);
	}

	private async countMonth(
		owner: ReportOwner,
		asOf: string,
		scope: ReportScopeQuery | undefined,
		reading: OneReading,
	) {
		const report = await this.reportScopeService.scoped(owner, scope, asOf, reading);
		return {counted: countedBy(report, asOf), described: report.describe(monthPeriod(asOf.slice(0, 7)))};
	}

	async expected(
		owner: ReportingOwner & ReportOwner,
		query: RecurringExpectedQuery,
		scope?: ReportScopeQuery,
	): Promise<ScopedRecurringExpectedPayments> {
		const days = daysBetween(query.from, query.to) + 1;
		if (days < 1) throw invalidRequest([{field: 'to', rule: RANGE_BACKWARDS}]);
		if (days > RECURRING_EXPECTED_MAX_DAYS)
			throw invalidRequest([
				{field: 'to', rule: `The range can cover at most ${RECURRING_EXPECTED_MAX_DAYS} days.`},
			]);
		return this.withLatestDetection(owner.id, async (recurring) => {
			const report = await this.reportScopeService.scoped(owner, scope, query.asOf, recurring.reading);
			const scopeOf = report.describe({start: null, end: query.asOf});
			const counted = countedBy(report, query.asOf);
			return {...(await this.readExpected(owner, query, counted, recurring)), scope: scopeOf};
		});
	}

	private async readExpected(
		owner: ReportingOwner,
		{from, to}: RecurringExpectedQuery,
		counted: CountedThrough,
		recurring: RecurringReading,
	): Promise<RecurringExpectedPayments> {
		const {reading} = recurring;
		const {detected, hidesBySeries, cancellationsBySeries, through} = await this.readCounted(
			owner,
			counted,
			recurring,
		);
		const series = detected
			.filter((entry) => !isHiddenSeries(entry, hidesBySeries))
			.map((entry) => atDate(entry, through, cancellationsBySeries.has(entry.key)))
			.filter(({status}) => status === 'ACTIVE');
		const logos = await this.latestPaymentLogos(owner.id, series, reading);
		const payments = series
			.flatMap((entry) => {
				const brief = toBrief({...entry, merchantLogoUrl: logos.get(entry.key) ?? null});
				return expectedDatesBetween(entry, from, to).map((date) => ({
					date,
					cents: entry.usualBaseAmount,
					brief,
				}));
			})
			.sort((a, b) => a.date.localeCompare(b.date) || a.brief.key.localeCompare(b.brief.key));
		const total = (direction: RecurringSeriesDirection) =>
			formatCents(
				sumCents(payments.filter(({brief}) => brief.direction === direction).map(({cents}) => cents ?? 0n)),
			);
		return {
			from,
			to,
			payments: payments.map(({date, cents, brief}): RecurringExpectedPayment => ({
				date,
				amount: cents === null ? null : formatCents(cents),
				series: brief,
			})),
			expenseTotal: total('EXPENSE'),
			incomeTotal: total('INCOME'),
			baseCurrency: totalsCurrency(owner),
		};
	}

	private async readCounted(owner: ReportingOwner, counted: CountedThrough, recurring: RecurringReading) {
		const {reading} = recurring;
		const read = await this.readState(owner.id, recurring);
		const chosen = paidLatestFrom(read.detected, counted.bankAccountIds);
		const detected = await this.countedThrough(owner.id, chosen, counted, reading);
		const cancellations = await this.findCancellations(owner.id, chosen, read.cancellationsBySeries, reading);
		const latestAccounts = new Map(chosen.map(({key, bankAccountId}) => [key, bankAccountId]));
		return {
			...read,
			detected: detected.map((entry) =>
				isPaidFrom(entry, counted.bankAccountIds)
					? entry
					: {...entry, bankAccountId: latestAccounts.get(entry.key)!},
			),
			cancellations,
			through: counted.through,
		};
	}

	private async findCancellations(
		accountId: Account['id'],
		detected: readonly UndatedRecurringSeries[],
		cancellationsBySeries: ReadState['cancellationsBySeries'],
		reading: OneReading,
	): Promise<Map<string, RecurringCancellation>> {
		const cancelled = detected.flatMap(({key, transactionIds}) => {
			const decisions = cancellationsBySeries.get(key) ?? [];
			const [on] = decisions
				.map(({cancelledOn}) => cancelledOn)
				.sort()
				.reverse();
			const known = new Set(decisions.flatMap((decision) => decision.transactionIds));
			return on ? [{key, on, known, transactionIds}] : [];
		});
		if (cancelled.length === 0) return new Map();
		const rows = await this.paymentsAfter(
			accountId,
			cancelled.flatMap(({transactionIds}) => transactionIds),
			cancelled.map(({on}) => on).sort()[0],
			reading,
		);
		return new Map(
			cancelled.map(({key, on, known, transactionIds}) => {
				const own = new Set(transactionIds);
				const since = rows.filter(({id, date}) => own.has(id) && date > on);
				const paidSince = since
					.filter(({id}) => !known.has(id))
					.map(({id, date, amountCents}) => ({id, date, amount: formatCents(BigInt(amountCents))}));
				return [key, {on, paidSince, answered: since.map(({id}) => id).filter((id) => known.has(id))}];
			}),
		);
	}

	private paymentsAfter(
		accountId: Account['id'],
		ids: readonly string[],
		day: string,
		manager: EntityManager,
	): Promise<{id: string; date: string; amountCents: string}[]> {
		return createOwnerScopedQuery(manager.getRepository(BankTransaction), accountId)
			.select('transaction.id', 'id')
			.addSelect('"transaction"."date"::text', 'date')
			.addSelect('ROUND(ABS("transaction"."amount") * 100)::text', 'amountCents')
			.andWhere('transaction.id = ANY(:ids)', {ids})
			.andWhere('transaction.date > :day', {day})
			.orderBy('transaction.date', 'ASC')
			.addOrderBy('transaction.id', 'ASC')
			.getRawMany<{id: string; date: string; amountCents: string}>();
	}

	private async readLists(
		owner: ReportingOwner,
		asOf: string,
		counted: CountedThrough,
		recurring: RecurringReading,
	): Promise<RecurringSeriesLists> {
		const {reading} = recurring;
		const {id: accountId} = owner;
		const baseCurrency = totalsCurrency(owner);
		const {through, ...state} = await this.readCounted(owner, counted, recurring);
		const paid = await this.paidByMonth(accountId, state.detected, asOf, through, reading);
		const logos = await this.latestPaymentLogos(accountId, state.detected, reading);
		const extras = {paid, logos, through};
		return {
			expenses: listFor(state, 'EXPENSE', baseCurrency, asOf, extras),
			income: listFor(state, 'INCOME', baseCurrency, asOf, extras),
		};
	}

	private async countedThrough(
		accountId: Account['id'],
		detected: readonly UndatedRecurringSeries[],
		{through, missingDays}: Pick<CountedThrough, 'through' | 'missingDays'>,
		reading: OneReading,
	): Promise<UndatedRecurringSeries[]> {
		return countWithin(detected, await this.countedRows(accountId, detected, through, reading)).map((entry) =>
			outsideMissingDays(
				entry,
				missingDays.filter(({bankAccountId}) => bankAccountId === entry.bankAccountId),
			),
		);
	}

	private async countedRows(
		accountId: Account['id'],
		detected: readonly UndatedRecurringSeries[],
		through: string,
		reading: OneReading,
	): Promise<Map<string, RecurringCandidate>> {
		const ids = detected.flatMap(({transactionIds}) => transactionIds);
		if (ids.length === 0) return new Map();
		const rows = await selectColumns(
			createOwnerScopedQuery(reading.getRepository(BankTransaction), accountId)
				.andWhere('transaction.id = ANY(:ids)', {ids})
				.andWhere('transaction.date <= :through', {through}),
			COUNTED_COLUMNS,
		).getRawMany<CandidateRow>();
		return new Map(rows.map((row) => [row.id, withParsedCents(row)]));
	}

	private async paidByMonth(
		accountId: Account['id'],
		detected: readonly UndatedRecurringSeries[],
		asOf: string,
		through: string,
		reading: OneReading,
	): Promise<PaidByMonth> {
		const seriesById = new Map(detected.flatMap((entry) => entry.transactionIds.map((id) => [id, entry])));
		const month = asOf.slice(0, 7);
		const paid: PaidByMonth = {thisMonth: new Map(), nextMonth: new Map()};
		if (seriesById.size === 0) return paid;
		const rows = await createOwnerScopedQuery(reading.getRepository(BankTransaction), accountId)
			.select('transaction.id', 'id')
			.addSelect('"transaction"."bookingDate"::text', 'date')
			.addSelect('ROUND(ABS("transaction"."amountInBaseCurrency") * 100)::text', 'baseAmountCents')
			.andWhere('transaction.id = ANY(:ids)', {ids: [...seriesById.keys()]})
			.andWhere('transaction.bookingDate >= :from', {from: `${addMonths(month, -1)}-01`})
			.andWhere('transaction.date <= :through', {through})
			.orderBy('transaction.bookingDate', 'ASC')
			.addOrderBy('transaction.id', 'ASC')
			.getRawMany<{id: string; date: string; baseAmountCents: string | null}>();
		const byMonth = {[month]: paid.thisMonth, [followingMonth(month)]: paid.nextMonth};
		for (const {id, date, baseAmountCents} of rows) {
			const entry = seriesById.get(id)!;
			const into = byMonth[paymentMonth(entry, date)];
			if (!into) continue;
			const payment = {date, cents: baseAmountCents === null ? null : BigInt(baseAmountCents)};
			const payments = into.get(entry.key);
			if (payments) payments.push(payment);
			else into.set(entry.key, [payment]);
		}
		return paid;
	}

	async findBills(
		accountId: Account['id'],
		judged: Pick<CountedThrough, 'through' | 'missingDays'> & Partial<Pick<CountedThrough, 'bankAccountIds'>>,
		recurring: RecurringReading,
	): Promise<RecurringBills> {
		const {reading} = recurring;
		const {detected, hidesBySeries, cancellationsBySeries} = await this.readState(accountId, recurring);
		const bills = detected.filter(({direction}) => direction === 'EXPENSE');
		const counted = await this.countedThrough(accountId, bills, judged, reading);
		const dated = counted.map((entry) => atDate(entry, judged.through, cancellationsBySeries.has(entry.key)));
		const chosenKeys = new Set(paidLatestFrom(bills, judged.bankAccountIds).map(({key}) => key));
		return {
			transactionIds: bills.flatMap(({transactionIds}) => transactionIds),
			due: dated
				.filter(({status}) => status === 'ACTIVE')
				.map(({transactionIds, lastDate, nextExpectedDate}) => ({
					latestTransactionId: transactionIds.at(-1)!,
					from: addDays(lastDate, Math.ceil(daysBetween(lastDate, nextExpectedDate) / 2)),
				})),
			shownInAccounts: dated
				.filter((entry) => chosenKeys.has(entry.key) && !isHiddenSeries(entry, hidesBySeries))
				.sort(
					(a, b) => compareDescending(a.monthlyEquivalent, b.monthlyEquivalent) || a.key.localeCompare(b.key),
				),
		};
	}

	async latestPaymentLogos(
		accountId: Account['id'],
		detected: readonly UndatedRecurringSeries[],
		reading: OneReading,
	): Promise<Map<string, string>> {
		const latestIds = new Map(detected.map((entry) => [entry.transactionIds.at(-1)!, entry.key]));
		const byKey = new Map<string, string>();
		if (latestIds.size === 0) return byKey;
		const rows = await createOwnerScopedQuery(reading.getRepository(BankTransaction), accountId)
			.select(['transaction.id', 'transaction.merchantKey', 'transaction.ownTransferEvidence'])
			.addSelect('transaction.financialEventType')
			.andWhere('transaction.id = ANY(:ids)', {ids: [...latestIds.keys()]})
			.getMany();
		const logos = await this.merchantLogoService.getLogoUrls(accountId, rows, reading);
		for (const [id, url] of logos) byKey.set(latestIds.get(id)!, url);
		return byKey;
	}

	async summary(
		owner: ReportingOwner & ReportOwner,
		asOf: string,
		scope?: ReportScopeQuery,
	): Promise<ScopedRecurringSummary> {
		const {scope: described, ...lists} = await this.list(owner, asOf, scope);
		return {...summarize(owner, lists), scope: described};
	}

	async updateHidden(accountId: Account['id'], seriesKey: string, hidden: boolean) {
		const {detected, series} = await this.findSeries(accountId, seriesKey);
		await this.hideRepository.manager.transaction(async (manager) => {
			await lockOwner(manager, accountId);
			const {transactionIds} = series;
			await decideOnSeries(manager, accountId, 'hidden', detected, seriesKey, hidden ? {transactionIds} : null);
		});
	}

	async updateCancelled(
		accountId: Account['id'],
		seriesKey: string,
		{cancelledOn, answered = []}: RecurringSeriesCancelledUpdate,
	): Promise<void> {
		const {detected, series} = await this.findSeries(accountId, seriesKey);
		if (series.direction !== 'EXPENSE')
			throw invalidRequest([{field: 'cancelledOn', rule: 'Only a bill can be cancelled.'}]);
		await this.cancellationRepository.manager.transaction(async (manager) => {
			await lockOwner(manager, accountId);
			const since =
				cancelledOn === null
					? []
					: await this.paymentsAfter(accountId, series.transactionIds, cancelledOn, manager);
			const unanswered = new Set(since.map(({id}) => id).filter((id) => !answered.includes(id)));
			const transactionIds = series.transactionIds.filter((id) => !unanswered.has(id));
			const {cadence, amountKind} = series;
			await decideOnSeries(manager, accountId, 'cancelled', detected, seriesKey, {
				cancelledOn,
				transactionIds,
				cadence,
				amountKind,
			});
		});
	}

	private async findSeries(accountId: Account['id'], seriesKey: string) {
		const {detected} = await this.readLatestState(accountId);
		const series = detected.find((entry) => entry.key === seriesKey);
		if (!series) throw recurringError(404, 'recurring_not_found');
		return {detected, series};
	}

	async updateContinuation(accountId: Account['id'], seriesKey: string, linked: boolean) {
		const {continuationBySeries, unlinkIds} = await this.readLatestState(accountId);
		const continuation = continuationBySeries.get(seriesKey);
		if (!continuation || continuation.linked === linked) {
			throw recurringError(404, 'recurring_not_found');
		}
		await this.unlinkRepository.manager.transaction(async (manager) => {
			await lockOwner(manager, accountId);
			const current = await manager.find(RecurringContinuationUnlink, {select: {id: true}, where: {accountId}});
			if (current.length !== unlinkIds.size || current.some(({id}) => !unlinkIds.has(id))) {
				throw recurringError(409, 'recurring_changed');
			}
			if (continuation.saved.length > 0) {
				await manager.delete(RecurringContinuationUnlink, {
					id: In(continuation.saved.map(({id}) => id)),
					accountId,
				});
			}
			if (!linked) {
				await manager.insert(RecurringContinuationUnlink, {
					accountId,
					olderTransactionIds: continuation.older.transactionIds,
					newerTransactionIds: continuation.newer.transactionIds,
				});
			}
		});
	}

	async findByTransactionId(
		owner: CoverageOwner,
		transactionId: BankTransaction['id'],
		asOf: string,
	): Promise<BankTransactionRecurring | null> {
		return this.withLatestDetection(owner.id, (recurring) =>
			this.readByTransactionId(owner, transactionId, asOf, recurring),
		);
	}

	private async readByTransactionId(
		owner: CoverageOwner,
		transactionId: BankTransaction['id'],
		asOf: string,
		recurring: RecurringReading,
	): Promise<BankTransactionRecurring | null> {
		const {reading} = recurring;
		const {id: accountId} = owner;
		const {detected, hidesBySeries, cancellationsBySeries} = await this.readState(accountId, recurring);
		const report = await this.reportScopeService.allShown(owner, asOf, reading);
		const judged = countedBy(report, asOf);
		const series = detected.find((entry) => entry.transactionIds.includes(transactionId));
		if (!series) return null;
		const [counted] = await this.countedThrough(accountId, [series], judged, reading);
		if (!counted || isHiddenSeries(counted, hidesBySeries)) return null;
		const {key, cadence, status, nextExpectedDate} = atDate(
			counted,
			judged.through,
			cancellationsBySeries.has(counted.key),
		);
		const rows = await createOwnerScopedQuery(reading.getRepository(BankTransaction), accountId)
			.select([
				'transaction.id',
				'transaction.transactionDate',
				'transaction.bookingDate',
				'transaction.amount',
				'transaction.currency',
			])
			.andWhere('transaction.id = ANY(:ids)', {ids: counted.transactionIds})
			.orderBy('transaction.bookingDate', 'DESC', 'NULLS LAST')
			.addOrderBy('transaction.valueDate', 'DESC', 'NULLS LAST')
			.addOrderBy('transaction.id', 'DESC')
			.limit(3)
			.getMany();
		return {
			key,
			cadence,
			status,
			nextExpectedDate,
			payments: rows.map(({id, transactionDate, bookingDate, amount, currency}) => ({
				id,
				transactionDate,
				bookingDate,
				amount,
				currency,
			})),
		};
	}

	// apps/api/docs/recurring-detection.md, "When the stored result is reused": a list of transactions never waits for a detection.
	async findRecurringAmong(
		accountId: Account['id'],
		transactionIds: readonly string[],
		manager: EntityManager,
		detection?: Detection,
	): Promise<Set<string>> {
		if (transactionIds.length === 0) return new Set();
		const counted = this.candidateRows(accountId, manager.getRepository(BankTransaction))
			.select('"transaction"."id"')
			.andWhere('"transaction"."id" IN (:...transactionIds)', {transactionIds});
		const [stored] = await manager
			.createQueryBuilder()
			.select('"snapshot"."payload"', 'payload')
			.addSelect(decisionsSql('recurring_series_hides'), 'hides')
			.addSelect(decisionsSql('recurring_series_cancellations'), 'cancellations')
			.addSelect(decisionsSql('recurring_continuation_unlinks'), 'unlinks')
			.addSelect(`ARRAY(${counted.getQuery()})`, 'countedIds')
			.from('accounts', 'account')
			.innerJoin(
				RecurringSnapshot,
				'snapshot',
				'"snapshot"."accountId" = account.id AND "snapshot"."rulesVersion" = :rulesVersion',
				{rulesVersion: RECURRING_DETECTION_RULES_VERSION},
			)
			.where('account.id = :accountId', {accountId})
			.setParameters(counted.getParameters())
			.getRawMany<StoredState>();
		if (!stored) return new Set();
		const {hides, cancellations, unlinks, countedIds} = stored;
		const {series, pairs, retail} = detection ?? fromPayload(stored.payload);
		const {detected} = linkContinuations(series, pairs, unlinks);
		const hidesBySeries = assignDecisions(detected, hides, decidedSeries);
		const answered = assignDecisions(detected, cancellations, cancelledSeries);
		const hiddenIds = new Set(hides.flatMap((hide) => hide.transactionIds));
		const recurring = new Set([
			...detected
				.filter(({key}) => answered.has(key) || !retail.has(key))
				.filter((entry) => !isHiddenSeries(entry, hidesBySeries))
				.flatMap((entry) => entry.transactionIds),
			...cancellations
				.filter((decision) => !cancelledSeries(detected, decision))
				.flatMap((decision) => decision.transactionIds)
				.filter((id) => !hiddenIds.has(id)),
		]);
		return new Set(countedIds.filter((id) => recurring.has(id)));
	}

	async findTransactionIds(accountId: Account['id'], seriesKey: string): Promise<string[]> {
		const {series} = await this.findSeries(accountId, seriesKey);
		return series.transactionIds;
	}

	private readLatestState(accountId: Account['id']): Promise<ReadState> {
		return this.withLatestDetection(accountId, (recurring) => this.readState(accountId, recurring));
	}

	private async readState(
		accountId: Account['id'],
		{reading, detection: {series, pairs, retail}}: RecurringReading,
	): Promise<ReadState> {
		const inOrder = {where: {accountId}, order: {createdAt: 'ASC', id: 'ASC'}} as const;
		const hides = await reading.getRepository(RecurringSeriesHide).find({where: {accountId}});
		const cancellations = await reading.getRepository(RecurringSeriesCancellation).find(inOrder);
		const unlinks = await reading.getRepository(RecurringContinuationUnlink).find(inOrder);
		const {detected: found, continuations} = linkContinuations(series, pairs, unlinks);
		const lost = cancellations.filter((decision) => !cancelledSeries(found, decision));
		const detected = [...found, ...(await this.readKept(accountId, lost, cancellations, found, reading))];
		const hidesBySeries = assignDecisions(detected, hides, decidedSeries);
		const answered = assignDecisions(detected, cancellations, cancelledSeries);
		const cancellationsBySeries = new Map(
			[...answered].flatMap(([key, answers]) => {
				const cancelled = answers.filter(isCancelled);
				return cancelled.length > 0 ? [[key, cancelled]] : [];
			}),
		);
		return {
			detected: detected.filter(({key}) => hidesBySeries.has(key) || answered.has(key) || !retail.has(key)),
			hidesBySeries,
			cancellationsBySeries,
			continuationBySeries: continuations,
			unlinkIds: new Set(unlinks.map(({id}) => id)),
		};
	}

	private async readKept(
		accountId: Account['id'],
		lost: readonly RecurringSeriesCancellation[],
		answers: readonly RecurringSeriesCancellation[],
		detected: readonly UndatedRecurringSeries[],
		reading: OneReading,
	): Promise<UndatedRecurringSeries[]> {
		if (lost.length === 0) return [];
		const rows = await selectColumns(
			this.candidateRows(accountId, reading.getRepository(BankTransaction))
				.andWhere(
					`transaction.merchantKey IN (
						SELECT decided."merchantKey" FROM "bank_transactions" decided
						WHERE decided."id" = ANY(:decidedIds) AND ${ownedBankAccountSql(':accountId', 'decided."bankAccountId"')}
					)`,
					{decidedIds: lost.flatMap(({transactionIds}) => transactionIds), accountId},
				)
				.orderBy('transaction.bookingDate', 'ASC')
				.addOrderBy('transaction.id', 'ASC'),
			CANDIDATE_COLUMNS,
		).getRawMany<CandidateRow>();
		const candidates = inferRecurringIdentities(rows.map(withParsedCents));
		const kept: UndatedRecurringSeries[] = [];
		for (const decision of lost) kept.push(...keptSeries(decision, answers, candidates, [...detected, ...kept]));
		return kept;
	}

	private async detectionIn(
		accountId: Account['id'],
		reading: OneReading,
		{inputVersion, detection}: VersionedDetection,
	): Promise<Detection> {
		const history = await reading
			.createQueryBuilder()
			.select(HISTORY_VERSION_SQL, 'version')
			.from('accounts', 'account')
			.where('account.id = :accountId', {accountId})
			.getRawOne<{version: string}>();
		if ((history?.version ?? NO_HISTORY) === inputVersion) return detection;
		return detectIn(await this.findCandidates(accountId, reading));
	}

	// apps/api/docs/recurring-detection.md, "When the stored result is reused": the leader computes and stores only after releasing its read connection.
	private async detect(accountId: Account['id']): Promise<VersionedDetection> {
		const reads = this.detecting.get(accountId) ?? {readers: 0, versions: new Map<string, Promise<Detection>>()};
		this.detecting.set(accountId, reads);
		reads.readers++;
		let leader: Promise<Detection> | undefined;
		let changeNotes = 0;
		let inputVersion = NO_HISTORY;
		const read: Promise<{cached: SnapshotPayload} | {pending: Promise<Detection>}> =
			this.bankTransactionRepository.manager.transaction('REPEATABLE READ', async (manager) => {
				const [history] = await manager
					.createQueryBuilder()
					.select(HISTORY_VERSION_SQL, 'version')
					.addSelect(HISTORY_CHANGE_NOTES_SQL, 'changeNotes')
					.addSelect('"snapshot"."inputVersion"', 'storedInputVersion')
					.addSelect('"snapshot"."rulesVersion"', 'storedRulesVersion')
					.addSelect('"snapshot"."payload"', 'storedPayload')
					.from('accounts', 'account')
					.leftJoin(RecurringSnapshot, 'snapshot', '"snapshot"."accountId" = account.id')
					.where('account.id = :accountId', {accountId})
					.getRawMany<{
						version: string;
						changeNotes: number;
						storedInputVersion: string | null;
						storedRulesVersion: string | null;
						storedPayload: SnapshotPayload | null;
					}>();
				inputVersion = history?.version ?? NO_HISTORY;
				changeNotes = history?.changeNotes ?? 0;
				if (
					history?.storedInputVersion === inputVersion &&
					history.storedRulesVersion === RECURRING_DETECTION_RULES_VERSION
				)
					return {cached: history.storedPayload!};

				const shared = reads.versions.get(inputVersion);
				if (shared) return {pending: shared};
				const rows = this.findCandidates(accountId, manager);
				leader = read
					.then(() => rows)
					.then((rows) => this.detectAndStore(accountId, inputVersion, rows))
					.catch((error: unknown) => {
						reads.versions.delete(inputVersion);
						throw error;
					});
				reads.versions.set(inputVersion, leader);
				await rows;
				return {pending: leader};
			});
		try {
			const result = await read;
			if (changeNotes > CHANGE_NOTES_FOLDED_AFTER) await this.foldChangeNotes(accountId);
			const detection = 'cached' in result ? fromPayload(result.cached) : await result.pending;
			return {inputVersion, detection};
		} catch (error) {
			if (leader) return {inputVersion, detection: await leader};
			throw error;
		} finally {
			if (--reads.readers === 0) this.detecting.delete(accountId);
		}
	}

	async foldAllChangeNotes(): Promise<void> {
		const owners = await this.bankTransactionRepository.manager
			.createQueryBuilder()
			.select('change."accountId"', 'accountId')
			.from('bank_history_changes', 'change')
			.groupBy('change."accountId"')
			.having('COUNT(*) > 1')
			.getRawMany<{accountId: string}>();
		for (const {accountId} of owners) await this.foldChangeNotes(accountId);
	}

	// PostgreSQL: rows written by transactions still running are invisible to this one.
	private async foldChangeNotes(accountId: Account['id']): Promise<void> {
		try {
			await rawQuery(
				this.bankTransactionRepository.manager,
				`WITH folded AS (DELETE FROM "bank_history_changes" WHERE "accountId" = $1 RETURNING "weight")
				INSERT INTO "bank_history_changes" ("accountId", "transactionId", "weight")
				SELECT $1, txid_current(), SUM("weight") FROM folded HAVING COUNT(*) > 0`,
				[accountId],
			);
		} catch (error) {
			this.logger.warn(`Recurring change notes fold failed: ${safeErrorName(error)}`);
		}
	}

	private async detectAndStore(
		accountId: Account['id'],
		inputVersion: string,
		rows: CandidateRow[],
	): Promise<Detection> {
		const detection = detectIn(rows);
		await this.snapshotRepository.upsert(
			{accountId, inputVersion, rulesVersion: RECURRING_DETECTION_RULES_VERSION, payload: toPayload(detection)},
			['accountId'],
		);
		return detection;
	}

	private findCandidates(accountId: Account['id'], manager: EntityManager): Promise<CandidateRow[]> {
		return selectColumns(
			this.candidateRows(accountId, manager.getRepository(BankTransaction)),
			CANDIDATE_COLUMNS,
		).getRawMany<CandidateRow>();
	}

	// apps/api/docs/recurring-detection.md, "Which payments count": only booked payments that a total counts, and no
	// refund.
	private candidateRows(accountId: Account['id'], repository: Repository<BankTransaction>) {
		return createOwnerScopedQuery(repository, accountId)
			.andWhere('transaction.merchantKey IS NOT NULL')
			.andWhere('transaction.bookingDate IS NOT NULL')
			.andWhere(`NOT ${sqlPending('"transaction"')}`)
			.andWhere("transaction.creditDebitIndicator IN ('DBIT', 'CRDT')")
			.andWhere('transaction.category IS DISTINCT FROM :refund', {refund: REFUND})
			.andWhere(SQL_COUNTED_IN_TOTALS)
			.andWhere('transaction.amount <> 0');
	}
}

function detectIn(rows: readonly CandidateRow[]): Detection {
	const candidates = inferRecurringIdentities(rows.map(withParsedCents));
	const candidatesById = new Map(candidates.map((row) => [row.id, row]));
	const series = detectUndatedRecurringSeries(candidates);
	const pairs = findContinuationPairs(series, candidatesById);
	for (const {newer} of pairs) if (!series.includes(newer)) series.push(newer);
	const retail = new Set(
		[...series, ...pairs.map(({joined}) => joined)]
			.filter((entry) => isOrdinaryRetailExpense(entry, candidatesById))
			.map(({key}) => key),
	);
	return {series, pairs, retail};
}

function summarize(owner: ReportingOwner, {expenses, income}: RecurringSeriesLists): RecurringSummary {
	const counted = ({hidden, status}: RecurringSeries) => !hidden && status === 'ACTIVE';
	const upcoming = [...expenses.series, ...income.series]
		.filter(counted)
		.sort((a, b) => a.nextExpectedDate.localeCompare(b.nextExpectedDate) || a.key.localeCompare(b.key))
		.slice(0, UPCOMING_COUNT)
		.map(toBrief);
	const flagged = expenses.series.filter((entry) => counted(entry) && entry.flags.length > 0).map(toBrief);
	return {
		expenseMonthlyTotal: expenses.monthlyTotal,
		incomeMonthlyTotal: income.monthlyTotal,
		expenseThisMonth: expenses.thisMonth,
		incomeThisMonth: income.thisMonth,
		upcoming,
		flagged,
		expenseUnconvertedCount: expenses.unconvertedCount,
		incomeUnconvertedCount: income.unconvertedCount,
		baseCurrency: totalsCurrency(owner),
	};
}

function selectColumns<Query extends SelectQueryBuilder<BankTransaction>>(
	query: Query,
	[[firstSql, firstAlias], ...rest]: typeof CANDIDATE_COLUMNS,
): Query {
	query.select(firstSql, firstAlias);
	for (const [sql, alias] of rest) query.addSelect(sql, alias);
	return query;
}

function withParsedCents<Row extends Pick<CandidateRow, 'amountCents' | 'baseAmountCents'>>(row: Row) {
	return {
		...row,
		amountCents: BigInt(row.amountCents),
		baseAmountCents: row.baseAmountCents === null ? null : BigInt(row.baseAmountCents),
	};
}

function isPaidFrom(
	{bankAccountId}: Pick<UndatedRecurringSeries, 'bankAccountId'>,
	bankAccountIds: Report['bankAccountIds'],
): boolean {
	return !bankAccountIds || bankAccountIds.includes(bankAccountId);
}

function paidLatestFrom(
	series: readonly UndatedRecurringSeries[],
	bankAccountIds: Report['bankAccountIds'],
): UndatedRecurringSeries[] {
	return series.filter((entry) => isPaidFrom(entry, bankAccountIds));
}

function countWithin(
	detected: readonly UndatedRecurringSeries[],
	rows: ReadonlyMap<string, RecurringCandidate>,
): UndatedRecurringSeries[] {
	return detected.flatMap((entry) => {
		const counted = entry.transactionIds.flatMap((id) => rows.get(id) ?? []);
		if (counted.length === entry.transactionIds.length) return [entry];
		return seriesFrom(entry, counted) ?? [];
	});
}

function listFor(
	{
		detected,
		hidesBySeries,
		continuationBySeries,
		cancellations,
	}: Pick<ReadState, 'detected' | 'hidesBySeries' | 'continuationBySeries'> & {
		cancellations: ReadonlyMap<string, RecurringCancellation>;
	},
	direction: RecurringSeriesDirection,
	baseCurrency: string | null,
	asOf: string,
	{paid, logos, through}: {paid: PaidByMonth; logos: ReadonlyMap<string, string>; through: string},
): RecurringSeriesList {
	const series = detected
		.filter((entry) => entry.direction === direction)
		.map((entry) => ({
			entry: atDate(entry, through, cancellations.has(entry.key)),
			cancellation: cancellations.get(entry.key) ?? null,
			hidden: isHiddenSeries(entry, hidesBySeries),
			continuation: shownContinuation(entry, continuationBySeries.get(entry.key)),
		}))
		.sort(
			(a, b) =>
				Number(a.hidden) - Number(b.hidden) ||
				Number(a.entry.status === 'ENDED') - Number(b.entry.status === 'ENDED') ||
				compareDescending(a.entry.monthlyEquivalent, b.entry.monthlyEquivalent) ||
				a.entry.name.localeCompare(b.entry.name) ||
				a.entry.key.localeCompare(b.entry.key),
		);

	const isCounted = ({entry, hidden}: (typeof series)[number]) => !hidden && entry.status === 'ACTIVE';
	const counted = series.filter(isCounted);
	const monthlyTotal = sumCents(counted.map(({entry}) => entry.monthlyEquivalent ?? 0n));
	const yearlyTotal = sumCents(counted.map(({entry}) => entry.yearlyEquivalent ?? 0n));
	const inMonths = series.filter((one) => isCounted(one) || (one.cancellation && !one.hidden));
	const months = new Map(
		inMonths.map(({entry, cancellation}) => {
			const paidNow = paid.thisMonth.get(entry.key) ?? [];
			return [entry.key, cancellation ? {paid: paidNow, due: []} : seriesMonth(entry, paidNow, asOf, through)];
		}),
	);
	const nextMonths = new Map(
		inMonths.map(({entry, cancellation}) => {
			const paidEarly = paid.nextMonth.get(entry.key) ?? [];
			return [entry.key, cancellation ? {paid: paidEarly, due: []} : seriesNextMonth(entry, paidEarly, asOf)];
		}),
	);

	return {
		series: series.map((one) =>
			toResponse(one.entry, one, logos.get(one.entry.key) ?? null, {
				thisMonth: months.get(one.entry.key) ?? null,
				nextMonth: nextMonths.get(one.entry.key) ?? null,
				dueAfterNextMonth: isCounted(one) ? expectedAfterNextMonth(one.entry, asOf) : [],
			}),
		),
		monthlyTotal: formatCents(monthlyTotal),
		yearlyTotal: formatCents(yearlyTotal),
		unconvertedCount: counted.filter(({entry}) => entry.monthlyEquivalent === null).length,
		thisMonth: monthTotals(asOf, [...months.values()]),
		nextMonth: nextMonthTotal(asOf, [...nextMonths.values()]),
		baseCurrency,
	};
}

type MonthPayment = {date: string; cents: bigint | null};
type SeriesMonth = {paid: MonthPayment[]; due: (MonthPayment & {late: boolean})[]};
type PaidByMonth = {thisMonth: Map<string, MonthPayment[]>; nextMonth: Map<string, MonthPayment[]>};
type CountedThrough = Pick<Report, 'bankAccountIds' | 'missingDays'> & {through: string};

export function countedBy(report: Report, asOf: string): CountedThrough {
	const {bankAccountIds, missingDays} = report;
	return {bankAccountIds, missingDays, through: report.count({start: null, end: asOf}).through ?? asOf};
}

function seriesMonth(entry: DetectedRecurringSeries, paid: MonthPayment[], asOf: string, through: string): SeriesMonth {
	return {
		paid,
		due: expectedDatesThrough(entry, lastDayOfCalendarMonth(asOf.slice(0, 7))).map((date) => ({
			date,
			cents: entry.usualBaseAmount,
			late: through > date,
		})),
	};
}

function seriesNextMonth(entry: DetectedRecurringSeries, paid: MonthPayment[], asOf: string): SeriesMonth {
	const month = followingMonth(asOf.slice(0, 7));
	return {
		paid,
		due: expectedDatesThrough(entry, lastDayOfCalendarMonth(month))
			.filter((date) => date.slice(0, 7) === month)
			.map((date) => ({date, cents: entry.usualBaseAmount, late: false})),
	};
}

function expectedAfterNextMonth(entry: DetectedRecurringSeries, asOf: string): SeriesMonth['due'] {
	const from = `${addMonths(asOf.slice(0, 7), 2)}-01`;
	return expectedDatesBetween(entry, from, addDays(asOf, RECURRING_UPCOMING_DAYS - 1)).map((date) => ({
		date,
		cents: entry.usualBaseAmount,
		late: false,
	}));
}

function followingMonth(month: string): string {
	const [year, index] = month.split('-').map(Number);
	return index === 12 ? `${year + 1}-01` : `${year}-${String(index + 1).padStart(2, '0')}`;
}

function monthTotals(asOf: string, months: readonly SeriesMonth[]): RecurringThisMonth {
	const total = (payments: readonly MonthPayment[]) => sumCents(payments.map(({cents}) => cents ?? 0n));
	return {
		month: asOf.slice(0, 7),
		paid: formatCents(total(months.flatMap(({paid}) => paid))),
		remaining: formatCents(total(months.flatMap(({due}) => due))),
	};
}

function nextMonthTotal(asOf: string, months: readonly SeriesMonth[]): RecurringNextMonth {
	const {month, remaining} = monthTotals(asOf, months);
	return {month: followingMonth(month), remaining};
}

function toSeriesMonth({paid, due}: SeriesMonth): RecurringSeriesThisMonth {
	return {
		paid: paid.map(({date, cents}) => ({date, amount: knownAmount(cents)})),
		due: due.map(toDuePayment),
	};
}

const knownAmount = (cents: bigint | null) => (cents === null ? null : formatCents(cents));

function toDuePayment({date, cents, late}: SeriesMonth['due'][number]): RecurringDuePayment {
	return {date, amount: knownAmount(cents), late};
}

function isHiddenSeries(
	entry: UndatedRecurringSeries,
	hidesBySeries: ReadonlyMap<string, readonly RecurringSeriesHide[]>,
): boolean {
	const hides = hidesBySeries.get(entry.key) ?? [];
	if (hides.length === 0) return false;
	const hiddenIds = new Set(hides.flatMap(({transactionIds}) => transactionIds));
	const lastHidden = entry.transactionIds.findLastIndex((id) => hiddenIds.has(id));
	const paidAfterLastHidden = new Set(entry.transactionIds.slice(lastHidden + 1));
	return !entry.restartTransactionIds.some((id) => paidAfterLastHidden.has(id));
}

// apps/api/docs/recurring-detection.md, "When the owner decides on a series": a recurring decision locks the owner's account row, re-reads its state and answers 409 when it changed.
async function lockOwner(manager: EntityManager, accountId: Account['id']): Promise<void> {
	await rawQuery(manager, 'SELECT id FROM accounts WHERE id = $1 FOR UPDATE', [accountId]);
}

function linkContinuations(
	series: UndatedRecurringSeries[],
	pairs: readonly ContinuationPair[],
	unlinks: readonly RecurringContinuationUnlink[],
): {detected: UndatedRecurringSeries[]; continuations: Map<string, Continuation>} {
	let detected = series;
	const continuations = new Map<string, Continuation>();
	for (const {older, newer, joined} of pairs) {
		const saved = unlinks.filter((unlink) => answers(unlink, older, newer));
		const linked = saved.length === 0;
		if (linked) detected = [...detected.filter((entry) => entry !== older && entry !== newer), joined];
		for (const {key} of [older, newer, joined]) continuations.set(key, {linked, older, newer, saved});
	}
	return {detected, continuations};
}

function answers(
	unlink: RecurringContinuationUnlink,
	older: UndatedRecurringSeries,
	newer: UndatedRecurringSeries,
): boolean {
	return (
		older.transactionIds.some((id) => unlink.olderTransactionIds.includes(id)) &&
		newer.transactionIds.some((id) => unlink.newerTransactionIds.includes(id))
	);
}

function toResponse(
	entry: DetectedRecurringSeries,
	{hidden, cancellation, continuation}: Pick<RecurringSeries, 'hidden' | 'cancellation' | 'continuation'>,
	merchantLogoUrl: string | null,
	{
		thisMonth,
		nextMonth,
		dueAfterNextMonth,
	}: {thisMonth: SeriesMonth | null; nextMonth: SeriesMonth | null; dueAfterNextMonth: SeriesMonth['due']},
): RecurringSeries {
	return {
		key: entry.key,
		name: entry.name,
		direction: entry.direction,
		cadence: entry.cadence,
		amountKind: entry.amountKind,
		currency: entry.currency,
		typicalAmount: entry.typicalAmount,
		latestAmount: entry.latestAmount,
		monthlyEquivalent: entry.monthlyEquivalent === null ? null : formatCents(entry.monthlyEquivalent),
		yearlyEquivalent: entry.yearlyEquivalent === null ? null : formatCents(entry.yearlyEquivalent),
		amountRange: entry.amountRange,
		recentPayments: entry.recentPayments,
		transactionCount: entry.transactionIds.length,
		firstDate: entry.firstDate,
		lastDate: entry.lastDate,
		nextExpectedDate: entry.nextExpectedDate,
		anchorDay: entry.anchorDay,
		status: entry.status,
		flags: entry.flags,
		priceChange: entry.priceChange,
		priceHistory: entry.priceHistory?.map(({amount, from, to, count}) => ({amount, from, to, count})) ?? null,
		hidden,
		cancellation,
		continuation,
		category: entry.category,
		bankAccountId: entry.bankAccountId,
		merchantLogoUrl,
		thisMonth: thisMonth && toSeriesMonth(thisMonth),
		nextMonth: nextMonth && toSeriesMonth(nextMonth),
		dueAfterNextMonth: dueAfterNextMonth.map(toDuePayment),
	};
}

function toBrief({
	key,
	name,
	direction,
	nextExpectedDate,
	typicalAmount,
	amountKind,
	currency,
	category,
	bankAccountId,
	merchantLogoUrl,
	flags,
}: RecurringSeriesBrief): RecurringSeriesBrief {
	return {
		key,
		name,
		direction,
		nextExpectedDate,
		typicalAmount,
		amountKind,
		currency,
		category,
		bankAccountId,
		merchantLogoUrl,
		flags,
	};
}

function shownContinuation(
	entry: UndatedRecurringSeries,
	continuation: Continuation | undefined,
): RecurringContinuation | null {
	if (!continuation) return null;
	const {linked, older, newer} = continuation;
	if (!linked && entry.key !== newer.key) return null;
	return {previousName: older.name, previousFirstDate: older.firstDate, previousLastDate: older.lastDate, linked};
}

function compareDescending(a: bigint | null, b: bigint | null): number {
	if (a === b) return 0;
	if (a === null) return 1;
	if (b === null) return -1;
	return a > b ? -1 : 1;
}

function toPayload({series, pairs, retail}: Detection): SnapshotPayload {
	const stored = (entry: UndatedRecurringSeries): StoredSeries => ({
		...entry,
		...mapCents(entry, (cents) => (cents === null ? null : String(cents))),
		retail: retail.has(entry.key),
	});
	const index = new Map(series.map((entry, position) => [entry, position]));
	return {
		series: series.map(stored),
		pairs: pairs.map(({older, newer, joined}) => ({
			older: index.get(older)!,
			newer: index.get(newer)!,
			joined: stored(joined),
		})),
	};
}

function fromPayload(payload: SnapshotPayload): Detection {
	const retail = new Set<string>();
	const restored = ({retail: isRetail, ...entry}: StoredSeries): UndatedRecurringSeries => {
		if (isRetail) retail.add(entry.key);
		return {...entry, ...mapCents(entry, (cents) => (cents === null ? null : BigInt(cents)))};
	};
	const series = payload.series.map(restored);
	const pairs = payload.pairs.map(({older, newer, joined}) => ({
		older: series[older],
		newer: series[newer],
		joined: restored(joined),
	}));
	return {series, pairs, retail};
}

function mapCents<From, To>(entry: {[field in CentsField]: From}, map: (cents: From) => To) {
	return Object.fromEntries(CENTS_FIELDS.map((field) => [field, map(entry[field])])) as {[field in CentsField]: To};
}
