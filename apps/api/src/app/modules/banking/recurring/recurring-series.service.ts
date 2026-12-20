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
import {type EntityManager, Repository, type SelectQueryBuilder} from 'typeorm';

import {Account} from '@modules/account/account.entity';

import {
	BANKING_RECURRING_CONTINUATION_CHANGED,
	BANKING_RECURRING_SERIES_NOT_FOUND,
	RECURRING_EXPECTED_RANGE,
} from '../api/constants/banking-messages.constants';
import {sqlHiddenAccount, sqlPending} from '../bank-transaction-row-rules';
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
import type {CoverageOwner} from '../services/data-coverage.service';
import {type ReportOwner, ReportScopeService} from '../services/report-scope.service';
import {formatCents, sumCents} from '../summary/bank-transaction-summary';
import {addMonths, lastDayOfCalendarMonth} from '../summary/calendar';
import {type Report, monthPeriod} from '../summary/report-scope';
import {type ContinuationPair, findContinuationPairs} from './recurring-continuation';
import {RecurringContinuationUnlink} from './recurring-continuation-unlink.entity';
import {inferRecurringIdentities} from './recurring-payee-identity';
import {
	type DetectedRecurringSeries,
	type RecurringCandidate,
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
// apps/api/docs/banking-invariants.md, "Concurrency patterns used here": any change to detection output or `toPayload` raises this version.
export const RECURRING_DETECTION_RULES_VERSION = '19';
const UPCOMING_COUNT = 3;
const CHANGE_NOTES_FOLDED_AFTER = 32;
const HISTORY_VERSION_SQL = `md5(concat_ws('|',
	(SELECT string_agg(bank_account."id"::text || CASE WHEN ${sqlHiddenAccount('bank_account')} THEN ':hidden' ELSE '' END, ',' ORDER BY bank_account."id") FROM "bank_accounts" bank_account
		JOIN "bank_connections" connection ON connection."id" = bank_account."bankConnectionId"
		WHERE connection."accountId" = account."id"),
	(SELECT COALESCE(SUM(change."weight"), 0) FROM "bank_history_changes" change WHERE change."accountId" = account."id")))`;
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
		`(SELECT merchant."kind" FROM "merchants" merchant WHERE merchant."accountId" = "connection"."accountId"
			AND merchant."key" = ${SQL_MERCHANT_KEY_NAME})`,
		'merchantKind',
	],
];

const COUNTED_COLUMNS = CANDIDATE_COLUMNS.slice(0, 9);

export type RecurringBills = {
	transactionIds: string[];
	due: Array<{latestTransactionId: string; from: string}>;
	shown: DetectedRecurringSeries[];
	active: DetectedRecurringSeries[];
};

type Continuation = {
	linked: boolean;
	older: UndatedRecurringSeries;
	newer: UndatedRecurringSeries;
	saved: RecurringContinuationUnlink[];
};

// JSON: has no bigint.
const CENTS_FIELDS = ['usualMonthlyEquivalent', 'usualBaseAmount', 'paidMonthlyEquivalent'] as const;
type CentsField = (typeof CENTS_FIELDS)[number];
type StoredSeries = Omit<UndatedRecurringSeries, CentsField> & {[field in CentsField]: string | null} & {
	retail: boolean;
};
type SnapshotPayload = {
	series: StoredSeries[];
	pairs: {older: number; newer: number; joined: StoredSeries}[];
};

type Detection = {
	series: UndatedRecurringSeries[];
	pairs: ContinuationPair[];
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

	// apps/api/docs/banking-invariants.md, "Concurrency patterns used here": overlapping reads share one detection per history version.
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
		if (!scope) return this.readLists(owner, asOf, await this.countAllShown(owner, asOf));
		const {counted, described} = await this.countMonth(owner, asOf, scope);
		return {...(await this.readLists(owner, asOf, counted)), scope: described};
	}

	private async countMonth(owner: ReportOwner, asOf: string, scope: ReportScopeQuery) {
		const report = await this.reportScopeService.scoped(owner, scope, asOf);
		const month = monthPeriod(asOf.slice(0, 7));
		const lastMonthEnd = addDays(month.start, -1);
		return {
			counted: {
				bankAccountIds: report.bankAccountIds,
				through:
					report.count(month).through ??
					report.count({start: null, end: lastMonthEnd}).through ??
					lastMonthEnd,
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
		if (!scope) return this.readExpected(owner, query, await this.countAllShown(owner, query.asOf));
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
		{from, to}: RecurringExpectedQuery,
		counted: CountedThrough,
	): Promise<RecurringExpectedPayments> {
		const {detected, hidesBySeries, through} = await this.readCounted(owner, counted);
		const series = detected
			.filter((entry) => !isHiddenSeries(entry, hidesBySeries))
			.map((entry) => atDate(entry, through))
			.filter(({status}) => status === 'ACTIVE');
		const logos = await this.latestPaymentLogos(owner.id, series);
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

	private async readCounted(owner: ReportingOwner, counted: CountedThrough) {
		const read = await this.readState(owner.id);
		const [chosen, rows] = await Promise.all([
			this.paidLatestFrom(owner.id, read.detected, counted.bankAccountIds),
			this.countedRows(owner.id, read.detected, counted.through),
		]);
		return {...read, detected: countWithin(chosen, rows), through: counted.through};
	}

	async countedDay(owner: CoverageOwner, asOf: string): Promise<string> {
		const report = await this.reportScopeService.allShown(owner, asOf);
		return report.count({start: null, end: asOf}).through ?? asOf;
	}

	private async countAllShown(owner: CoverageOwner, asOf: string): Promise<CountedThrough> {
		return {bankAccountIds: undefined, through: await this.countedDay(owner, asOf)};
	}

	private async readLists(
		owner: ReportingOwner,
		asOf: string,
		counted: CountedThrough,
	): Promise<RecurringSeriesLists> {
		const {id: accountId} = owner;
		const baseCurrency = totalsCurrency(owner);
		const {through, ...state} = await this.readCounted(owner, counted);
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

	private async countedThrough(
		accountId: Account['id'],
		detected: readonly UndatedRecurringSeries[],
		through: string,
	): Promise<UndatedRecurringSeries[]> {
		return countWithin(detected, await this.countedRows(accountId, detected, through));
	}

	private async countedRows(
		accountId: Account['id'],
		detected: readonly UndatedRecurringSeries[],
		through: string,
	): Promise<Map<string, RecurringCandidate>> {
		const ids = detected.flatMap(({transactionIds}) => transactionIds);
		if (ids.length === 0) return new Map();
		const rows = await selectColumns(
			createOwnerScopedQuery(this.bankTransactionRepository, accountId)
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

	async findBills(accountId: Account['id'], judgedAt: string): Promise<RecurringBills> {
		const {detected, hidesBySeries} = await this.readState(accountId);
		const bills = detected.filter(({direction}) => direction === 'EXPENSE');
		const dated = (await this.countedThrough(accountId, bills, judgedAt)).map((entry) => atDate(entry, judgedAt));
		const shown = dated
			.filter((entry) => !isHiddenSeries(entry, hidesBySeries))
			.sort((a, b) => compareDescending(a.monthlyEquivalent, b.monthlyEquivalent) || a.key.localeCompare(b.key));
		return {
			transactionIds: bills.flatMap(({transactionIds}) => transactionIds),
			due: dated
				.filter(({status}) => status === 'ACTIVE')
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
		if (bankAccountIds.length === 0) return [];
		const rows = await createOwnerScopedQuery(this.bankTransactionRepository, accountId, bankAccountIds)
			.select('transaction.id', 'id')
			.andWhere('transaction.id = ANY(:ids)', {ids: series.map(({transactionIds}) => transactionIds.at(-1)!)})
			.getRawMany<{id: string}>();
		const latest = new Set(rows.map(({id}) => id));
		return series.filter(({transactionIds}) => latest.has(transactionIds.at(-1)!));
	}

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
		if (!scope) return this.summarize(owner, asOf, await this.countAllShown(owner, asOf));
		const {counted, described} = await this.countMonth(owner, asOf, scope);
		return {...(await this.summarize(owner, asOf, counted)), scope: described};
	}

	private async summarize(owner: ReportingOwner, asOf: string, month: CountedThrough): Promise<RecurringSummary> {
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
			await lockOwner(manager, accountId);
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

	async updateContinuation(accountId: Account['id'], seriesKey: string, linked: boolean) {
		const {continuationBySeries, unlinkIds} = await this.readState(accountId);
		const continuation = continuationBySeries.get(seriesKey);
		if (!continuation || continuation.linked === linked) {
			throw new NotFoundException(BANKING_RECURRING_SERIES_NOT_FOUND);
		}
		await this.unlinkRepository.manager.transaction(async (manager) => {
			await lockOwner(manager, accountId);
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
		owner: CoverageOwner,
		transactionId: BankTransaction['id'],
		asOf: string,
	): Promise<BankTransactionRecurring | null> {
		const {id: accountId} = owner;
		const [{detected, hidesBySeries}, judgedAt] = await Promise.all([
			this.readState(accountId),
			this.countedDay(owner, asOf),
		]);
		const series = detected.find((entry) => entry.transactionIds.includes(transactionId));
		if (!series) return null;
		const [counted] = await this.countedThrough(accountId, [series], judgedAt);
		if (!counted || isHiddenSeries(counted, hidesBySeries)) return null;
		const {key, cadence, status, nextExpectedDate} = atDate(counted, judgedAt);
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
		const {detected} = await this.readState(accountId);
		const series = detected.find((entry) => entry.key === seriesKey);
		if (!series) throw new NotFoundException(BANKING_RECURRING_SERIES_NOT_FOUND);
		return series.transactionIds;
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

	// apps/api/docs/banking-invariants.md, "Concurrency patterns used here": the leader computes and stores only after releasing its read connection.
	private async detect(accountId: Account['id']): Promise<Detection> {
		const reads = this.detecting.get(accountId) ?? {readers: 0, versions: new Map<string, Promise<Detection>>()};
		this.detecting.set(accountId, reads);
		reads.readers++;
		let leader: Promise<Detection> | undefined;
		let changeNotes = 0;
		const read: Promise<{cached: SnapshotPayload} | {pending: Promise<Detection>}> =
			this.bankTransactionRepository.manager.transaction('REPEATABLE READ', async (manager) => {
				const repository = manager.getRepository(BankTransaction);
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
				const inputVersion = history?.version ?? 'none';
				changeNotes = history?.changeNotes ?? 0;
				if (
					history?.storedInputVersion === inputVersion &&
					history.storedRulesVersion === RECURRING_DETECTION_RULES_VERSION
				)
					return {cached: history.storedPayload!};

				const shared = reads.versions.get(inputVersion);
				if (shared) return {pending: shared};
				const rows = selectColumns(
					this.candidateRows(accountId, repository),
					CANDIDATE_COLUMNS,
				).getRawMany<CandidateRow>();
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
			if (leader) return await leader;
			throw error;
		} finally {
			if (--reads.readers === 0) this.detecting.delete(accountId);
		}
	}

	async foldAllChangeNotes(): Promise<void> {
		const owners: Array<{accountId: string}> = await this.bankTransactionRepository.manager.query(
			'SELECT "accountId" FROM "bank_history_changes" GROUP BY "accountId" HAVING COUNT(*) > 1',
		);
		for (const {accountId} of owners) await this.foldChangeNotes(accountId);
	}

	// PostgreSQL: rows written by transactions still running are invisible to this one.
	private async foldChangeNotes(accountId: Account['id']): Promise<void> {
		try {
			await this.bankTransactionRepository.manager.query(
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
		const detection = {series, pairs, retail};
		await this.snapshotRepository.upsert(
			{accountId, inputVersion, rulesVersion: RECURRING_DETECTION_RULES_VERSION, payload: toPayload(detection)},
			['accountId'],
		);
		return detection;
	}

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

type MonthPayment = {date: string; cents: bigint | null};
type SeriesMonth = {paid: MonthPayment[]; due: (MonthPayment & {late: boolean})[]};
type PaidByMonth = {thisMonth: Map<string, MonthPayment[]>; nextMonth: Map<string, MonthPayment[]>};
type CountedThrough = {bankAccountIds: Report['bankAccountIds']; through: string};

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
	const amount = (cents: bigint | null) => (cents === null ? null : formatCents(cents));
	return {
		paid: paid.map(({date, cents}) => ({date, amount: amount(cents)})),
		due: due.map(({date, cents, late}) => ({date, amount: amount(cents), late})),
	};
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

// apps/api/docs/banking-invariants.md, "Concurrency patterns used here": a recurring decision locks the owner's account row, re-reads its state and answers 409 when it changed.
async function lockOwner(manager: EntityManager, accountId: Account['id']): Promise<void> {
	await manager.query('SELECT id FROM accounts WHERE id = $1 FOR UPDATE', [accountId]);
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
	if (linked ? entry === older || entry === newer : entry !== newer) return null;
	return {previousName: older.name, previousFirstDate: older.firstDate, previousLastDate: older.lastDate, linked};
}

function assignHides(
	detected: readonly UndatedRecurringSeries[],
	hides: readonly RecurringSeriesHide[],
): Map<string, RecurringSeriesHide[]> {
	const result = new Map<string, RecurringSeriesHide[]>();
	for (const hide of hides) {
		const hiddenSeries =
			detected.find(({key}) => key === hide.seriesKey) ?? seriesSharingMostPayments(detected, hide);
		if (!hiddenSeries) continue;
		const assigned = result.get(hiddenSeries.key) ?? [];
		assigned.push(hide);
		result.set(hiddenSeries.key, assigned);
	}
	return result;
}

function seriesSharingMostPayments(
	detected: readonly UndatedRecurringSeries[],
	hide: RecurringSeriesHide,
): UndatedRecurringSeries | undefined {
	const decided = new Set(hide.transactionIds);
	let best: UndatedRecurringSeries | undefined;
	let bestShared = 0;
	for (const series of detected) {
		const shared = series.transactionIds.filter((id) => decided.has(id)).length;
		const lowerKeyOnTie = shared === bestShared && shared > 0 && best && series.key < best.key;
		if (shared > bestShared || lowerKeyOnTie) {
			best = series;
			bestShared = shared;
		}
	}
	return best;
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
