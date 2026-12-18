import {BadRequestException, ConflictException, Injectable, Logger, NotFoundException} from '@nestjs/common';
import {InjectRepository} from '@nestjs/typeorm';
import {
	type BankTransactionCategory,
	type BankTransactionRecurring,
	RECURRING_EXPECTED_MAX_DAYS,
	type RecurringContinuation,
	type RecurringExpectedPayment,
	type RecurringExpectedPayments,
	type RecurringExpectedQuery,
	type RecurringNextMonth,
	type RecurringSeries,
	type RecurringSeriesBrief,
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
import {Repository} from 'typeorm';

import {Account} from '@modules/account/account.entity';

import {
	BANKING_RECURRING_CONTINUATION_CHANGED,
	BANKING_RECURRING_SERIES_NOT_FOUND,
	RECURRING_EXPECTED_RANGE,
} from '../api/constants/banking-messages.constants';
import {BankTransaction} from '../bank-transaction.entity';
import {addDays, safeErrorName} from '../banking.utils';
import type {MerchantKind} from '../categorization/bank-transaction-categorization.types';
import {MerchantLogoService} from '../merchant-logos/merchant-logo.service';
import {type ReportingOwner, totalsCurrency} from '../reporting-currency';
import {
	SQL_COUNTED_IN_TOTALS,
	SQL_MERCHANT_KEY_NAME,
	createOwnerScopedQuery,
} from '../services/bank-transaction-filters';
import {type ReportOwner, ReportScopeService} from '../services/report-scope.service';
import {daysInMonth, formatCents, previousMonths} from '../summary/bank-transaction-summary';
import {type Report, monthPeriod} from '../summary/report-scope';
import {type ContinuationPair, findContinuationPairs} from './recurring-continuation';
import {RecurringContinuationUnlink} from './recurring-continuation-unlink.entity';
import {type RecurringEvidence, inferRecurringIdentities} from './recurring-payee-identity';
import {
	type DetectedRecurringSeries,
	type UndatedRecurringSeries,
	atDate,
	detectUndatedRecurringSeries,
	expectedDatesBetween,
	expectedDatesThrough,
	paymentMonth,
	seriesFrom,
	toDayNumber,
} from './recurring-series-detection';
import {isOrdinaryRetailExpense} from './recurring-series-eligibility';
import {RecurringSeriesHide} from './recurring-series-hide.entity';
import {RecurringSnapshot} from './recurring-snapshot.entity';

const REFUND = 'REFUND' satisfies BankTransactionCategory;
/**
 * Bump whenever a change makes detection or its stored payload differ for the same payments: detection rules in
 * `recurring-series-detection`, `recurring-payee-identity`, `recurring-continuation` or `recurring-series-eligibility`,
 * or the payload shape in `toPayload`. Stored detections from other rules are not reused.
 */
export const RECURRING_DETECTION_RULES_VERSION = '18';
const UPCOMING_COUNT = 3;
/** Above this many change notes, a read folds the owner's notes into one; their sum stays the same. */
const CHANGE_NOTES_FOLDED_AFTER = 32;
/**
 * The owner's history version: their bank account ids, each marked when hidden, and the sum of the change notes the
 * bank transaction triggers write (migration `AddBankHistoryChanges20261113170000`). Every committed write to the
 * owner's rows raises the sum, rows removed with a bank account change the ids, and hiding or showing an account (whose
 * rows then leave or join the candidates) changes its mark, so an equal version means the same candidate rows.
 */
const HISTORY_VERSION_SQL = `md5(concat_ws('|',
	(SELECT string_agg(bank_account."id"::text || CASE WHEN bank_account."isHidden" THEN ':hidden' ELSE '' END, ',' ORDER BY bank_account."id") FROM "bank_accounts" bank_account
		JOIN "bank_connections" connection ON connection."id" = bank_account."bankConnectionId"
		WHERE connection."accountId" = account."id"),
	(SELECT COALESCE(SUM(change."weight"), 0) FROM "bank_history_changes" change WHERE change."accountId" = account."id")))`;
const HISTORY_CHANGE_NOTES_SQL = `(SELECT COUNT(*)::int FROM "bank_history_changes" change WHERE change."accountId" = account."id")`;
/**
 * Every payment field detection reads; a write to any of them changes the owner's history version. The payee's merchant
 * kind is not a payment field: identification adds a change note itself when it changes the kind.
 */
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
		`(SELECT merchant."kind" FROM "merchants" merchant WHERE merchant."accountId" = "connection"."accountId"
			AND merchant."key" = ${SQL_MERCHANT_KEY_NAME})`,
		'merchantKind',
	],
];

export type RecurringBills = {
	transactionIds: string[];
	/**
	 * Each bill that has not ended: its newest payment, which names the payee it is paid to now, and the day from which
	 * a payment there is nearer its next one.
	 */
	due: Array<{latestTransactionId: string; from: string}>;
	/** Every bill the owner has not hidden, ended ones included, larger monthly cost first. */
	shown: DetectedRecurringSeries[];
	active: DetectedRecurringSeries[];
};

type Continuation = {
	linked: boolean;
	older: UndatedRecurringSeries;
	newer: UndatedRecurringSeries;
	saved: RecurringContinuationUnlink[];
};

/** Cents stored as strings, since JSON has no bigint. */
const CENTS_FIELDS = ['usualMonthlyEquivalent', 'usualBaseAmount', 'paidMonthlyEquivalent'] as const;
type CentsField = (typeof CENTS_FIELDS)[number];
type StoredSeries = Omit<UndatedRecurringSeries, CentsField> & {[field in CentsField]: string | null} & {
	retail: boolean;
};
type SnapshotPayload = {
	series: StoredSeries[];
	/** Pairs refer to `series` by index. */
	pairs: {older: number; newer: number; joined: StoredSeries}[];
};

type Detection = {
	series: UndatedRecurringSeries[];
	pairs: ContinuationPair[];
	/** Keys of series that are ordinary retail, shown only once the owner decided on them. */
	retail: Set<string>;
};

type ReadState = {
	detected: UndatedRecurringSeries[];
	hidesBySeries: Map<string, RecurringSeriesHide[]>;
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

/**
 * Detects recurring payments once per change in an owner's payments and stores the result; each read dates it and
 * applies the owner's hidden series and unlinked histories.
 */
@Injectable()
export class RecurringSeriesService {
	private readonly logger = new Logger(RecurringSeriesService.name);

	constructor(
		@InjectRepository(BankTransaction)
		private readonly bankTransactionRepository: Repository<BankTransaction>,
		@InjectRepository(RecurringSeriesHide)
		private readonly hideRepository: Repository<RecurringSeriesHide>,
		@InjectRepository(RecurringContinuationUnlink)
		private readonly unlinkRepository: Repository<RecurringContinuationUnlink>,
		@InjectRepository(RecurringSnapshot)
		private readonly snapshotRepository: Repository<RecurringSnapshot>,
		private readonly merchantLogoService: MerchantLogoService,
		private readonly reportScopeService: ReportScopeService,
	) {}

	/** Keep each version available until overlapping reads have left their older database snapshots. */
	private readonly detecting = new Map<string, {readers: number; versions: Map<string, Promise<Detection>>}>();

	async list(owner: ReportingOwner, asOf: string, scope?: undefined): Promise<RecurringSeriesLists>;
	async list(
		owner: ReportingOwner & ReportOwner,
		asOf: string,
		scope?: ReportScopeQuery,
	): Promise<RecurringSeriesLists | ScopedRecurringSeriesLists>;
	async list(
		owner: ReportingOwner & ReportOwner,
		asOf: string,
		scope?: ReportScopeQuery,
	): Promise<RecurringSeriesLists | ScopedRecurringSeriesLists> {
		if (!scope) return this.readLists(owner, asOf);
		const {counted, described} = await this.countMonth(owner, asOf, scope);
		return {...(await this.readLists(owner, asOf, counted)), scope: described};
	}

	private async countMonth(owner: ReportOwner, asOf: string, scope: ReportScopeQuery) {
		const report = await this.reportScopeService.scoped(owner, scope, asOf);
		const month = monthPeriod(asOf.slice(0, 7));
		const {through} = report.count(month);
		const lastMonthEnd = addDays(month.start, -1);
		const {lastCoveredDay} = report;
		return {
			counted: {
				bankAccountIds: report.bankAccountIds,
				through:
					through ??
					(lastCoveredDay !== null && lastCoveredDay < lastMonthEnd ? lastCoveredDay : lastMonthEnd),
			},
			described: report.describe(month),
		};
	}

	async expected(
		owner: ReportingOwner,
		query: RecurringExpectedQuery,
		scope?: undefined,
	): Promise<RecurringExpectedPayments>;
	async expected(
		owner: ReportingOwner & ReportOwner,
		query: RecurringExpectedQuery,
		scope?: ReportScopeQuery,
	): Promise<RecurringExpectedPayments | ScopedRecurringExpectedPayments>;
	async expected(
		owner: ReportingOwner & ReportOwner,
		query: RecurringExpectedQuery,
		scope?: ReportScopeQuery,
	): Promise<RecurringExpectedPayments | ScopedRecurringExpectedPayments> {
		const days = toDayNumber(query.to) - toDayNumber(query.from) + 1;
		if (days < 1 || days > RECURRING_EXPECTED_MAX_DAYS) throw new BadRequestException(RECURRING_EXPECTED_RANGE);
		if (!scope) return this.readExpected(owner, query, {bankAccountIds: undefined, through: query.asOf});
		const report = await this.reportScopeService.scoped(owner, scope, query.asOf);
		const period = {start: null, end: query.asOf};
		const {through} = report.count(period);
		const counted = through
			? {bankAccountIds: report.bankAccountIds, through}
			: {bankAccountIds: [], through: query.asOf};
		return {...(await this.readExpected(owner, query, counted)), scope: report.describe(period)};
	}

	private async readExpected(
		owner: ReportingOwner,
		{asOf, from, to}: RecurringExpectedQuery,
		counted: CountedThrough,
	): Promise<RecurringExpectedPayments> {
		const {detected, hidesBySeries, through} = await this.readCounted(owner.id, asOf, counted);
		const series = detected
			.filter((entry) => !isHidden(entry, hidesBySeries.get(entry.key) ?? []))
			.map((entry) => atDate(entry, through))
			.filter(({status}) => status === 'ACTIVE');
		const logos = await this.latestPaymentLogos(owner.id, series);
		const payments = series
			.flatMap((entry) => {
				const brief = toBrief(toResponse(entry, false, null, logos.get(entry.key) ?? null, NO_MONTHS));
				return expectedDatesBetween(entry, from, to).map((date) => ({
					date,
					cents: entry.usualBaseAmount,
					brief,
				}));
			})
			.sort((a, b) => a.date.localeCompare(b.date) || a.brief.key.localeCompare(b.brief.key));
		const total = (direction: RecurringSeriesDirection) =>
			formatCents(
				payments
					.filter(({brief}) => brief.direction === direction)
					.reduce((sum, {cents}) => sum + (cents ?? 0n), 0n),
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

	private async readCounted(accountId: Account['id'], asOf: string, counted?: CountedThrough) {
		const read = await this.readState(accountId);
		const chosen = await this.paidLatestFrom(accountId, read.detected, counted?.bankAccountIds);
		return {
			...read,
			detected: counted ? await this.countedThrough(accountId, chosen, counted.through) : chosen,
			through: counted?.through ?? asOf,
		};
	}

	private async readLists(
		owner: ReportingOwner,
		asOf: string,
		counted?: CountedThrough,
	): Promise<RecurringSeriesLists> {
		const {id: accountId} = owner;
		const baseCurrency = totalsCurrency(owner);
		const {through, ...state} = await this.readCounted(accountId, asOf, counted);
		const [paid, logos] = await Promise.all([
			this.paidByMonth(accountId, state.detected, asOf, through),
			this.latestPaymentLogos(accountId, state.detected),
		]);
		const extras = {paid, logos, through};
		return {
			expenses: listFor(state, 'EXPENSE', baseCurrency, asOf, extras),
			income: listFor(state, 'INCOME', baseCurrency, asOf, extras),
		};
	}

	/** Each series as of its payments booked through `through`; one without such a payment is left out. */
	async countedThrough(
		accountId: Account['id'],
		detected: readonly UndatedRecurringSeries[],
		through: string,
	): Promise<UndatedRecurringSeries[]> {
		const ids = detected.flatMap(({transactionIds}) => transactionIds);
		if (ids.length === 0) return [...detected];
		const query = createOwnerScopedQuery(this.bankTransactionRepository, accountId)
			.select(CANDIDATE_COLUMNS[0][0], CANDIDATE_COLUMNS[0][1])
			.andWhere('transaction.id = ANY(:ids)', {ids})
			.andWhere('transaction.bookingDate <= :through', {through});
		for (const [sql, alias] of CANDIDATE_COLUMNS.slice(1, 9)) query.addSelect(sql, alias);
		const rows = await query.getRawMany<CandidateRow>();
		const byId = new Map(
			rows.map((row) => [
				row.id,
				{
					...row,
					amountCents: BigInt(row.amountCents),
					baseAmountCents: row.baseAmountCents === null ? null : BigInt(row.baseAmountCents),
				},
			]),
		);
		return detected.flatMap((entry) => {
			const counted = entry.transactionIds.flatMap((id) => byId.get(id) ?? []);
			if (counted.length === entry.transactionIds.length) return [entry];
			return seriesFrom(entry, counted) ?? [];
		});
	}

	/**
	 * What each series paid through `through` for the calendar month of `asOf` and for the next. A payment a few days
	 * off its due date across a month boundary counts in the month it was due (`paymentMonth`), so one made early can be
	 * next month's.
	 */
	private async paidByMonth(
		accountId: Account['id'],
		detected: readonly UndatedRecurringSeries[],
		asOf: string,
		through: string,
	): Promise<PaidByMonth> {
		const seriesById = new Map(detected.flatMap((entry) => entry.transactionIds.map((id) => [id, entry])));
		const month = asOf.slice(0, 7);
		const paid: PaidByMonth = {thisMonth: new Map(), nextMonth: new Map()};
		if (seriesById.size === 0) return paid;
		const rows = await createOwnerScopedQuery(this.bankTransactionRepository, accountId)
			.select('transaction.id', 'id')
			.addSelect('"transaction"."bookingDate"::text', 'date')
			.addSelect('ROUND(ABS("transaction"."amountInBaseCurrency") * 100)::text', 'baseAmountCents')
			.andWhere('transaction.id = ANY(:ids)', {ids: [...seriesById.keys()]})
			// From last month too: a calendar slot's tolerance is shorter than a month.
			.andWhere('transaction.bookingDate BETWEEN :from AND :through', {
				from: `${previousMonths(month, 1)[0]}-01`,
				through,
			})
			.orderBy('transaction.bookingDate', 'ASC')
			.addOrderBy('transaction.id', 'ASC')
			.getRawMany<{id: string; date: string; baseAmountCents: string | null}>();
		for (const {id, date, baseAmountCents} of rows) {
			const entry = seriesById.get(id)!;
			const into = {[month]: paid.thisMonth, [followingMonth(month)]: paid.nextMonth}[paymentMonth(entry, date)];
			if (!into) continue;
			const payment = {date, cents: baseAmountCents === null ? null : BigInt(baseAmountCents)};
			into.set(entry.key, [...(into.get(entry.key) ?? []), payment]);
		}
		return paid;
	}

	/**
	 * The owner's recurring bills: every payment one claims, hidden and ended ones included since hiding only tidies the
	 * Recurring page, and the shown series.
	 */
	async findBills(accountId: Account['id'], asOf: string): Promise<RecurringBills> {
		const {detected, hidesBySeries} = await this.readState(accountId);
		const bills = detected.filter(({direction}) => direction === 'EXPENSE');
		const shown = bills
			.filter((entry) => !isHidden(entry, hidesBySeries.get(entry.key) ?? []))
			.map((entry) => atDate(entry, asOf))
			.sort((a, b) => compareDescending(a.monthlyEquivalent, b.monthlyEquivalent) || a.key.localeCompare(b.key));
		return {
			transactionIds: bills.flatMap(({transactionIds}) => transactionIds),
			due: bills
				.filter((entry) => atDate(entry, asOf).status === 'ACTIVE')
				.map(({transactionIds, lastDate, nextExpectedDate}) => ({
					latestTransactionId: transactionIds.at(-1)!,
					from: addDays(lastDate, Math.ceil((toDayNumber(nextExpectedDate) - toDayNumber(lastDate)) / 2)),
				})),
			shown,
			active: shown.filter(({status}) => status === 'ACTIVE'),
		};
	}

	async paidLatestFrom<Series extends Pick<UndatedRecurringSeries, 'transactionIds'>>(
		accountId: Account['id'],
		series: readonly Series[],
		bankAccountIds: Report['bankAccountIds'],
	): Promise<Series[]> {
		if (!bankAccountIds || series.length === 0) return [...series];
		const rows = await createOwnerScopedQuery(this.bankTransactionRepository, accountId, bankAccountIds)
			.select('transaction.id', 'id')
			.andWhere('transaction.id = ANY(:ids)', {ids: series.map(({transactionIds}) => transactionIds.at(-1)!)})
			.getRawMany<{id: string}>();
		const latest = new Set(rows.map(({id}) => id));
		return series.filter(({transactionIds}) => latest.has(transactionIds.at(-1)!));
	}

	/** Logo paths by series key, for the series whose latest payment has a trusted one. */
	async latestPaymentLogos(
		accountId: Account['id'],
		detected: readonly UndatedRecurringSeries[],
	): Promise<Map<string, string>> {
		const latestIds = new Map(detected.map((entry) => [entry.transactionIds.at(-1)!, entry.key]));
		const byKey = new Map<string, string>();
		if (latestIds.size === 0) return byKey;
		const rows = await createOwnerScopedQuery(this.bankTransactionRepository, accountId)
			.select(['transaction.id', 'transaction.merchantKey', 'transaction.ownTransferEvidence'])
			.addSelect('transaction.financialEventType')
			.andWhere('transaction.id = ANY(:ids)', {ids: [...latestIds.keys()]})
			.getMany();
		const logos = await this.merchantLogoService.getLogoUrls(accountId, rows);
		for (const [id, url] of logos) byKey.set(latestIds.get(id)!, url);
		return byKey;
	}

	async summary(owner: ReportingOwner, asOf: string, scope?: undefined): Promise<RecurringSummary>;
	async summary(
		owner: ReportingOwner & ReportOwner,
		asOf: string,
		scope?: ReportScopeQuery,
	): Promise<RecurringSummary | ScopedRecurringSummary>;
	async summary(
		owner: ReportingOwner & ReportOwner,
		asOf: string,
		scope?: ReportScopeQuery,
	): Promise<RecurringSummary | ScopedRecurringSummary> {
		if (!scope) return this.summarize(owner, asOf);
		const {counted, described} = await this.countMonth(owner, asOf, scope);
		return {...(await this.summarize(owner, asOf, counted)), scope: described};
	}

	private async summarize(owner: ReportingOwner, asOf: string, month?: CountedThrough): Promise<RecurringSummary> {
		const baseCurrency = totalsCurrency(owner);
		const {expenses, income} = await this.readLists(owner, asOf, month);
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
			baseCurrency,
		};
	}

	async updateHidden(accountId: Account['id'], seriesKey: string, hidden: boolean) {
		const {detected} = await this.readState(accountId);
		const series = detected.find((entry) => entry.key === seriesKey);
		if (!series) throw new NotFoundException(BANKING_RECURRING_SERIES_NOT_FOUND);
		await this.hideRepository.manager.transaction(async (manager) => {
			// One owner's answers change one at a time, so two taps cannot both add a hide.
			await manager.query('SELECT id FROM accounts WHERE id = $1 FOR UPDATE', [accountId]);
			// Replace every hide owned by this current series, including older ones from merged parts.
			const hides = await manager.find(RecurringSeriesHide, {where: {accountId}});
			const superseded = assignHides(detected, hides).get(seriesKey) ?? [];
			if (superseded.length > 0) {
				await manager.delete(
					RecurringSeriesHide,
					superseded.map(({id}) => id),
				);
			}
			if (hidden) {
				await manager.insert(RecurringSeriesHide, {
					accountId,
					seriesKey,
					transactionIds: series.transactionIds,
				});
			}
		});
	}

	/** The key may be the joined series or either history of the pair; the request must change the pair's state. */
	async updateContinuation(accountId: Account['id'], seriesKey: string, linked: boolean) {
		const {continuationBySeries, unlinkIds} = await this.readState(accountId);
		const continuation = continuationBySeries.get(seriesKey);
		if (!continuation || continuation.linked === linked) {
			throw new NotFoundException(BANKING_RECURRING_SERIES_NOT_FOUND);
		}
		await this.unlinkRepository.manager.transaction(async (manager) => {
			// One owner's answers change one at a time, and only from the state this answer was given on.
			await manager.query('SELECT id FROM accounts WHERE id = $1 FOR UPDATE', [accountId]);
			const current = await manager.find(RecurringContinuationUnlink, {select: {id: true}, where: {accountId}});
			if (current.length !== unlinkIds.size || current.some(({id}) => !unlinkIds.has(id))) {
				throw new ConflictException(BANKING_RECURRING_CONTINUATION_CHANGED);
			}
			if (continuation.saved.length > 0) {
				await manager.delete(
					RecurringContinuationUnlink,
					continuation.saved.map(({id}) => id),
				);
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
		accountId: Account['id'],
		transactionId: BankTransaction['id'],
		asOf: string,
	): Promise<BankTransactionRecurring | null> {
		const {detected, hidesBySeries} = await this.readState(accountId);
		const series = detected.find((entry) => entry.transactionIds.includes(transactionId));
		if (!series || isHidden(series, hidesBySeries.get(series.key) ?? [])) return null;
		const {key, cadence, status, nextExpectedDate} = atDate(series, asOf);
		const rows = await createOwnerScopedQuery(this.bankTransactionRepository, accountId)
			.select([
				'transaction.id',
				'transaction.transactionDate',
				'transaction.bookingDate',
				'transaction.amount',
				'transaction.currency',
			])
			.andWhere('transaction.id = ANY(:ids)', {ids: series.transactionIds})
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

	async findTransactionIds(accountId: Account['id'], seriesKey: string): Promise<string[]> {
		return (await this.findDetected(accountId, seriesKey)).transactionIds;
	}

	private async findDetected(accountId: Account['id'], seriesKey: string): Promise<UndatedRecurringSeries> {
		// Keys and payments don't depend on the date; only status, flags, price label and this month's cost do.
		const {detected} = await this.readState(accountId);
		const series = detected.find((entry) => entry.key === seriesKey);
		if (!series) throw new NotFoundException(BANKING_RECURRING_SERIES_NOT_FOUND);
		return series;
	}

	private async readState(accountId: Account['id']): Promise<ReadState> {
		const [{series, pairs, retail}, hides, unlinks] = await Promise.all([
			this.detect(accountId),
			this.hideRepository.find({where: {accountId}}),
			this.unlinkRepository.find({where: {accountId}, order: {createdAt: 'ASC', id: 'ASC'}}),
		]);
		const {detected, continuations} = linkContinuations(series, pairs, unlinks);
		const hidesBySeries = assignHides(detected, hides);
		return {
			detected: detected.filter((entry) => hidesBySeries.has(entry.key) || !retail.has(entry.key)),
			hidesBySeries,
			continuationBySeries: continuations,
			unlinkIds: new Set(unlinks.map(({id}) => id)),
		};
	}

	/** Version and candidates share a short read snapshot; computation and writes hold no read connection. */
	private async detect(accountId: Account['id']): Promise<Detection> {
		const reads = this.detecting.get(accountId) ?? {readers: 0, versions: new Map<string, Promise<Detection>>()};
		this.detecting.set(accountId, reads);
		reads.readers++;
		let leader: Promise<Detection> | undefined;
		let changeNotes = 0;
		// The callback awaits its version query before it can chain leader work from this read promise.
		const read: Promise<{cached: SnapshotPayload} | {pending: Promise<Detection>}> =
			this.bankTransactionRepository.manager.transaction('REPEATABLE READ', async (manager) => {
				const repository = manager.getRepository(BankTransaction);
				const [history] = await manager
					.createQueryBuilder()
					.select(HISTORY_VERSION_SQL, 'version')
					.addSelect(HISTORY_CHANGE_NOTES_SQL, 'changeNotes')
					.from('accounts', 'account')
					.where('account.id = :accountId', {accountId})
					.getRawMany<{version: string; changeNotes: number}>();
				const inputVersion = history?.version ?? 'none';
				changeNotes = history?.changeNotes ?? 0;
				const stored = await manager.getRepository(RecurringSnapshot).findOneBy({accountId});
				if (stored?.inputVersion === inputVersion && stored.rulesVersion === RECURRING_DETECTION_RULES_VERSION)
					return {cached: stored.payload as SnapshotPayload};

				const shared = reads.versions.get(inputVersion);
				if (shared) return {pending: shared};
				const query = this.candidateRows(accountId, repository).select(
					CANDIDATE_COLUMNS[0][0],
					CANDIDATE_COLUMNS[0][1],
				);
				for (const [sql, alias] of CANDIDATE_COLUMNS.slice(1)) query.addSelect(sql, alias);
				const rows = query.getRawMany<CandidateRow>();
				// Reserve before loading finishes, but do not compute or upsert until this transaction has released.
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
			return 'cached' in result ? fromPayload(result.cached) : await result.pending;
		} catch (error) {
			// The leader includes read/commit failures, so consume that same rejection and clear its version.
			if (leader) return await leader;
			throw error;
		} finally {
			if (--reads.readers === 0) this.detecting.delete(accountId);
		}
	}

	/**
	 * Folds the change notes of every owner with more than one, so owners whose history changes but who never read
	 * their recurring payments keep few notes too. Stored detections stay valid: folding keeps each owner's version.
	 */
	async foldAllChangeNotes(): Promise<void> {
		const owners: Array<{accountId: string}> = await this.bankTransactionRepository.manager.query(
			'SELECT "accountId" FROM "bank_history_changes" GROUP BY "accountId" HAVING COUNT(*) > 1',
		);
		for (const {accountId} of owners) await this.foldChangeNotes(accountId);
	}

	/**
	 * Replaces the owner's committed change notes with one note of the same weight, so the version stays the same and
	 * the notes stay few. Notes of transactions still running are not visible here and keep their own weight.
	 */
	private async foldChangeNotes(accountId: Account['id']): Promise<void> {
		try {
			await this.bankTransactionRepository.manager.query(
				`WITH folded AS (DELETE FROM "bank_history_changes" WHERE "accountId" = $1 RETURNING "weight")
				INSERT INTO "bank_history_changes" ("accountId", "transactionId", "weight")
				SELECT $1, txid_current(), SUM("weight") FROM folded HAVING COUNT(*) > 0`,
				[accountId],
			);
		} catch (error) {
			// The notes only stay more numerous; the next read folds them.
			this.logger.warn(`Recurring change notes fold failed: ${safeErrorName(error)}`);
		}
	}

	private async detectAndStore(
		accountId: Account['id'],
		inputVersion: string,
		rows: CandidateRow[],
	): Promise<Detection> {
		const evidence: RecurringEvidence[] = rows.map((row) => ({
			id: row.id,
			bankAccountId: row.bankAccountId,
			date: row.date,
			merchantKey: row.merchantKey,
			currency: row.currency,
			amountCents: BigInt(row.amountCents),
			baseAmountCents: row.baseAmountCents === null ? null : BigInt(row.baseAmountCents),
			name: row.name,
			category: row.category,
			description: row.description,
			counterpartyName: row.counterpartyName,
			counterpartyIban: row.counterpartyIban,
			transactionType: row.transactionType,
			merchantKind: row.merchantKind,
		}));
		const candidates = inferRecurringIdentities(evidence);
		const candidatesById = new Map(candidates.map((row) => [row.id, row]));
		const series = detectUndatedRecurringSeries(candidates);
		const pairs = findContinuationPairs(series, candidatesById);
		// A newer history may have only one or two payments, qualified by its established predecessor. Keep the part
		// in the existing snapshot/list representation so an unlink has a durable newer entry from which to relink.
		for (const {newer} of pairs) if (!series.includes(newer)) series.push(newer);
		const retail = new Set(
			[...series, ...pairs.map(({joined}) => joined)]
				.filter((entry) => isOrdinaryRetailExpense(entry, candidatesById))
				.map(({key}) => key),
		);
		const detection = {series, pairs, retail};
		await this.snapshotRepository.upsert(
			{accountId, inputVersion, rulesVersion: RECURRING_DETECTION_RULES_VERSION, payload: toPayload(detection)},
			['accountId'],
		);
		return detection;
	}

	private candidateRows(accountId: Account['id'], repository = this.bankTransactionRepository) {
		return createOwnerScopedQuery(repository, accountId)
			.andWhere('transaction.merchantKey IS NOT NULL')
			.andWhere('transaction.bookingDate IS NOT NULL')
			.andWhere("UPPER(transaction.transactionStatus) IS DISTINCT FROM 'PDNG'")
			.andWhere("transaction.creditDebitIndicator IN ('DBIT', 'CRDT')")
			.andWhere('transaction.category IS DISTINCT FROM :refund', {refund: REFUND})
			.andWhere(SQL_COUNTED_IN_TOTALS)
			.andWhere('transaction.amount <> 0');
	}
}

function listFor(
	{
		detected,
		hidesBySeries,
		continuationBySeries,
	}: Pick<ReadState, 'detected' | 'hidesBySeries' | 'continuationBySeries'>,
	direction: RecurringSeriesDirection,
	baseCurrency: string | null,
	asOf: string,
	{paid, logos, through}: {paid: PaidByMonth; logos: ReadonlyMap<string, string>; through: string},
): RecurringSeriesList {
	const series = detected
		.filter((entry) => entry.direction === direction)
		.map((entry) => ({
			entry: atDate(entry, through),
			hidden: isHidden(entry, hidesBySeries.get(entry.key) ?? []),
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

	// Every detected series counts until the owner hides it.
	const isCounted = ({entry, hidden}: (typeof series)[number]) => !hidden && entry.status === 'ACTIVE';
	const counted = series.filter(isCounted);
	const monthlyTotal = counted.reduce((sum, {entry}) => sum + (entry.monthlyEquivalent ?? 0n), 0n);
	const months = new Map(
		counted.map(({entry}) => [entry.key, seriesMonth(entry, paid.thisMonth.get(entry.key) ?? [], asOf, through)]),
	);
	const nextMonths = new Map(
		counted.map(({entry}) => [entry.key, seriesNextMonth(entry, paid.nextMonth.get(entry.key) ?? [], asOf)]),
	);

	return {
		series: series.map(({entry, hidden, continuation}) =>
			toResponse(entry, hidden, continuation, logos.get(entry.key) ?? null, {
				thisMonth: months.get(entry.key) ?? null,
				nextMonth: nextMonths.get(entry.key) ?? null,
			}),
		),
		monthlyTotal: formatCents(monthlyTotal),
		unconvertedCount: counted.filter(({entry}) => entry.monthlyEquivalent === null).length,
		thisMonth: monthTotals(asOf, [...months.values()]),
		nextMonth: nextMonthTotal(asOf, [...nextMonths.values()]),
		baseCurrency,
	};
}

const NO_MONTHS = {thisMonth: null, nextMonth: null};

/** A payment in base-currency cents; null until converted, or when a series has no usual base amount yet. */
type MonthPayment = {date: string; cents: bigint | null};
type SeriesMonth = {paid: MonthPayment[]; due: (MonthPayment & {late: boolean})[]};
type PaidByMonth = {thisMonth: Map<string, MonthPayment[]>; nextMonth: Map<string, MonthPayment[]>};
type CountedThrough = {bankAccountIds: Report['bankAccountIds']; through: string};

function seriesMonth(entry: DetectedRecurringSeries, paid: MonthPayment[], asOf: string, through: string): SeriesMonth {
	return {
		paid,
		due: expectedDatesThrough(entry, monthEnd(asOf.slice(0, 7))).map((date) => ({
			date,
			cents: entry.usualBaseAmount,
			late: through > date,
		})),
	};
}

/** The calendar month after `asOf`'s: payments made early for it, and those expected in it. */
function seriesNextMonth(entry: DetectedRecurringSeries, paid: MonthPayment[], asOf: string): SeriesMonth {
	const month = followingMonth(asOf.slice(0, 7));
	return {
		paid,
		due: expectedDatesThrough(entry, monthEnd(month))
			.filter((date) => date.slice(0, 7) === month)
			.map((date) => ({date, cents: entry.usualBaseAmount, late: false})),
	};
}

function monthEnd(month: string): string {
	return `${month}-${String(daysInMonth(month)).padStart(2, '0')}`;
}

function followingMonth(month: string): string {
	const [year, index] = month.split('-').map(Number);
	return index === 12 ? `${year + 1}-01` : `${year}-${String(index + 1).padStart(2, '0')}`;
}

/**
 * The counted series' months added up. Converted payments count as paid; a series without a usual base amount adds
 * nothing still due, as it adds nothing to the total.
 */
function monthTotals(asOf: string, months: readonly SeriesMonth[]): RecurringThisMonth {
	const sum = (payments: readonly MonthPayment[]) => payments.reduce((total, {cents}) => total + (cents ?? 0n), 0n);
	return {
		month: asOf.slice(0, 7),
		paid: formatCents(months.reduce((total, {paid}) => total + sum(paid), 0n)),
		remaining: formatCents(months.reduce((total, {due}) => total + sum(due), 0n)),
	};
}

function nextMonthTotal(asOf: string, months: readonly SeriesMonth[]): RecurringNextMonth {
	const {month, remaining} = monthTotals(asOf, months);
	return {month: followingMonth(month), remaining};
}

function toSeriesMonth({paid, due}: SeriesMonth): RecurringSeriesThisMonth {
	const amount = (cents: bigint | null) => (cents === null ? null : formatCents(cents));
	return {
		paid: paid.map(({date, cents}) => ({date, amount: amount(cents)})),
		due: due.map(({date, cents, late}) => ({date, amount: amount(cents), late})),
	};
}

/**
 * A hidden series stays hidden for the payments it was hidden on. When payments restart after the series had stopped,
 * it counts again.
 */
function isHidden(entry: UndatedRecurringSeries, hides: readonly RecurringSeriesHide[]): boolean {
	if (hides.length === 0) return false;
	// Only a restart after the last payment the owner hid brings the series back. Ids are in date order.
	const hiddenIds = new Set(hides.flatMap(({transactionIds}) => transactionIds));
	const lastDecided = entry.transactionIds.findLastIndex((id) => hiddenIds.has(id));
	const later = new Set(entry.transactionIds.slice(lastDecided + 1));
	return !entry.restartTransactionIds.some((id) => later.has(id));
}

/**
 * Joins every history that continues an earlier one unless the owner unlinked the pair. Each pair is reachable from
 * the joined series and from both of its histories, so an unlink can be undone from either side. Hidden series are
 * resolved on the joined result, so hiding a joined series hides all of it.
 */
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
		// The joined key stays reachable after an unlink, so an undo can use the key the owner acted on.
		for (const {key} of [older, newer, joined]) continuations.set(key, {linked, older, newer, saved});
	}
	return {detected, continuations};
}

/** Whether a saved unlink was given for this pair: each side still holds a payment it was unlinked on. */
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
	hidden: boolean,
	continuation: RecurringContinuation | null,
	merchantLogoUrl: string | null,
	{thisMonth, nextMonth}: {thisMonth: SeriesMonth | null; nextMonth: SeriesMonth | null},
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
		continuation,
		category: entry.category,
		merchantLogoUrl,
		thisMonth: thisMonth && toSeriesMonth(thisMonth),
		nextMonth: nextMonth && toSeriesMonth(nextMonth),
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
	merchantLogoUrl,
	flags,
}: RecurringSeries): RecurringSeriesBrief {
	return {
		key,
		name,
		direction,
		nextExpectedDate,
		typicalAmount,
		amountKind,
		currency,
		category,
		merchantLogoUrl,
		flags,
	};
}

/**
 * A joined series shows the earlier history it includes. After an unlink the newer history shows it too, so the owner
 * can link them again; the older one shows nothing.
 */
function shownContinuation(
	entry: UndatedRecurringSeries,
	continuation: Continuation | undefined,
): RecurringContinuation | null {
	if (!continuation) return null;
	const {linked, older, newer} = continuation;
	if (linked ? entry === older || entry === newer : entry !== newer) return null;
	return {previousName: older.name, previousFirstDate: older.firstDate, previousLastDate: older.lastDate, linked};
}

/**
 * Assigns each saved hide to one current series: its own key, otherwise the most shared payments (ties by series key).
 * Updates replace the whole group without changing hides assigned to siblings.
 */
function assignHides(
	detected: readonly UndatedRecurringSeries[],
	hides: readonly RecurringSeriesHide[],
): Map<string, RecurringSeriesHide[]> {
	const result = new Map<string, RecurringSeriesHide[]>();
	for (const hide of hides) {
		let best = detected.find(({key}) => key === hide.seriesKey);
		if (!best) {
			const decided = new Set(hide.transactionIds);
			let bestShared = 0;
			for (const series of detected) {
				const shared = series.transactionIds.filter((id) => decided.has(id)).length;
				if (shared > bestShared || (shared === bestShared && shared > 0 && best && series.key < best.key)) {
					best = series;
					bestShared = shared;
				}
			}
		}
		if (!best) continue;
		const assigned = result.get(best.key) ?? [];
		assigned.push(hide);
		result.set(best.key, assigned);
	}
	return result;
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
