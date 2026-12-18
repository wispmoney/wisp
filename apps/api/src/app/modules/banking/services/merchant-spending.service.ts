import {BadRequestException, Injectable, NotFoundException} from '@nestjs/common';
import {InjectRepository} from '@nestjs/typeorm';
import {
	BANK_TRANSACTION_UNCATEGORIZED,
	type BankTransactionCategory,
	type BankTransactionCategoryFilterValue,
	type DateRange,
	MERCHANT_LIST_DEFAULT_LIMIT,
	MERCHANT_RANKING_DEFAULT_LIMIT,
	type MerchantGroup,
	type MerchantGroupKind,
	type MerchantGroupListItem,
	type MerchantGroupPeriod,
	type MerchantGroupPeriods,
	type MerchantGroupPeriodsQuery,
	type MerchantGroupVariant,
	type MerchantGroupsQuery,
	type MerchantGroupsResponse,
	type MerchantRanking,
	type MerchantRankingItem,
	type MerchantRankingQuery,
	type PeriodScopable,
	type ScopedMerchantGroupPeriods,
	type ScopedMerchantRanking,
} from '@wisp/contracts';
import {Repository} from 'typeorm';

import {
	MERCHANT_NOT_FOUND,
	MERCHANT_PERIODS_RANGE,
	MERCHANT_RANKING_FUTURE_PERIOD,
} from '../api/constants/banking-messages.constants';
import {CARD_PREFIX_PATTERN, normalizeBankTransactionText} from '../bank-transaction-display';
import {BankTransaction} from '../bank-transaction.entity';
import {addDays} from '../banking.utils';
import {getBankTransactionMerchantKey, getMerchantKeyName} from '../categorization/bank-transaction-merchant-key';
import {MerchantLogoService} from '../merchant-logos/merchant-logo.service';
import {MERCHANT_STATUSES} from '../merchant-logos/merchant.entity';
import {type ReportingOwner, totalsCurrency} from '../reporting-currency';
import {
	divideRounded,
	formatCents,
	periodStarts,
	periodWindows,
	windowsFrom,
} from '../summary/bank-transaction-summary';
import {CALENDAR_MONTHS, periodGrid} from '../summary/calendar';
import {type Report, compareReportPeriod, countWindow} from '../summary/report-scope';
import {type ComparedPeriod, addUpSpending, comparePeriod, compareSpending} from '../summary/spending-comparison';
import {
	SQL_BASE_AMOUNT,
	SQL_CATEGORY_KEY,
	SQL_INCOME,
	SQL_INTERNAL,
	SQL_MERCHANT_GROUP,
	SQL_MERCHANT_KEY_NAME,
	SQL_MISSING_BASE_AMOUNT,
	SQL_SPENDING,
	applyBankTransactionFilters,
	createOwnerScopedQuery,
	findFirstTransactionDate,
	selectPeriodStart,
	sqlMerchantGroupName,
} from './bank-transaction-filters';
import {DataCoverageService} from './data-coverage.service';
import {
	type PeriodKeys,
	type ReportOwner,
	ReportScopeService,
	askedPeriod,
	chartRange,
	reportCalendar,
} from './report-scope.service';

/** Each amount rounded to minor units before summing; monetary SQL results are never converted to Number. */
const CENTS = `ROUND(${SQL_BASE_AMOUNT} * 100)`;
const DEBIT = `"transaction"."creditDebitIndicator" = 'DBIT'`;
const CREDIT = `"transaction"."creditDebitIndicator" = 'CRDT'`;

type VariantRow = {
	groupId: string | null;
	key: string;
	name: string;
	paid: string;
	refunded: string;
	received: string;
	count: number;
	paymentCount: number;
	missingBaseAmount: number;
	firstDate: string | null;
	lastDate: string | null;
	firstPaymentDate: string | null;
	lastPaymentDate: string | null;
};

type SpendingRow = {key: string; date: string; category: BankTransactionCategoryFilterValue; cents: bigint};

type Group = Omit<MerchantGroup, 'baseCurrency'> & {spentCents: bigint; logoColor: string | null};

/**
 * Money paid to and received from one merchant group: every merchant key identified with one company, or a single
 * merchant key such as a person. Rows count on the summary's definitions (`SQL_SPENDING`, `SQL_INCOME`), so a group's
 * totals reconcile with the transaction list filtered by `merchantGroup`.
 */
@Injectable()
export class MerchantSpendingService {
	constructor(
		@InjectRepository(BankTransaction)
		private readonly bankTransactionRepository: Repository<BankTransaction>,
		private readonly merchantLogoService: MerchantLogoService,
		private readonly dataCoverageService: DataCoverageService,
		private readonly reportScopeService: ReportScopeService,
	) {}

	async list(
		owner: ReportingOwner,
		{search, from, to, category, offset = 0, limit = MERCHANT_LIST_DEFAULT_LIMIT}: MerchantGroupsQuery,
	): Promise<MerchantGroupsResponse> {
		const {id: accountId} = owner;
		const baseCurrency = totalsCurrency(owner);
		const needle = search?.trim().toLocaleLowerCase();
		const groups = (await this.findGroups(accountId, undefined, {range: {from, to}, category}))
			.filter(
				(group) =>
					!needle ||
					[group.name, ...group.variants.flatMap(({key, name}) => [key, name])].some((text) =>
						text.toLocaleLowerCase().includes(needle),
					),
			)
			.sort(compareSpent);
		const page = await this.withLogos(accountId, groups.slice(offset, offset + limit));
		return {baseCurrency, merchants: page.map(toListItem), total: groups.length};
	}

	async get(owner: ReportingOwner, groupId: string): Promise<MerchantGroup> {
		const {id: accountId} = owner;
		const baseCurrency = totalsCurrency(owner);
		const [group] = await this.withLogos(accountId, await this.findGroups(accountId, [groupId]));
		if (!group) throw new NotFoundException(MERCHANT_NOT_FOUND);
		const {spentCents: _spentCents, logoColor: _logoColor, ...response} = group;
		return {...response, baseCurrency};
	}

	async findNamesAndLogos(
		accountId: string,
		groupIds: readonly string[],
	): Promise<Map<string, Pick<MerchantGroup, 'name' | 'logoUrl'>>> {
		const groups = await this.withLogos(accountId, await this.findGroups(accountId, groupIds));
		return new Map(groups.map(({id, name, logoUrl}) => [id, {name, logoUrl}]));
	}

	async getPeriods(
		owner: ReportingOwner & ReportOwner,
		groupId: string,
		query: MerchantGroupPeriodsQuery & {scope?: undefined},
	): Promise<MerchantGroupPeriods>;
	async getPeriods(
		owner: ReportingOwner & ReportOwner,
		groupId: string,
		query: PeriodScopable<MerchantGroupPeriodsQuery, 'from' | 'to'>,
	): Promise<MerchantGroupPeriods | ScopedMerchantGroupPeriods>;
	async getPeriods(
		owner: ReportingOwner & ReportOwner,
		groupId: string,
		{scope, ...query}: PeriodScopable<MerchantGroupPeriodsQuery, 'from' | 'to'>,
	): Promise<MerchantGroupPeriods | ScopedMerchantGroupPeriods> {
		const {id: accountId} = owner;
		const {interval, asOf} = query;
		const baseCurrency = totalsCurrency(owner);
		const calendar = reportCalendar(owner, scope);
		const {from, to, first} = chartRange(query, scope, calendar);
		const starts = periodStarts(interval, from, to, asOf, calendar);
		if (!starts) throw new BadRequestException(MERCHANT_PERIODS_RANGE);
		const findTotals = async (
			days: DateRange,
			report?: Pick<Report, 'bankAccountIds' | 'calendar'>,
			repository = this.bankTransactionRepository,
		) => {
			const totalsQuery = createOwnerScopedQuery(repository, accountId, report?.bankAccountIds);
			applyBankTransactionFilters(totalsQuery, {date: days, merchantGroup: groupId});
			const rows = await selectPeriodStart(totalsQuery, interval, report?.calendar ?? CALENDAR_MONTHS)
				.addSelect(`COALESCE(SUM(-${CENTS}) FILTER (WHERE ${SQL_SPENDING}), 0)::text`, 'spent')
				.addSelect(`COALESCE(SUM(${CENTS}) FILTER (WHERE ${SQL_INCOME}), 0)::text`, 'received')
				.addSelect('COUNT(*)::int', 'count')
				.groupBy('1')
				.getRawMany<{start: string; spent: string; received: string; count: number}>();
			return new Map(rows.map((row) => [row.start, row]));
		};
		const amounts = (row: {spent: string; received: string} | undefined) => ({
			spent: formatCents(BigInt(row?.spent ?? '0')),
			received: formatCents(BigInt(row?.received ?? '0')),
		});

		if (!scope) {
			const [exists, firstTransactionDate] = await Promise.all([
				this.groupExists(accountId, groupId),
				findFirstTransactionDate(this.bankTransactionRepository, accountId),
			]);
			if (!exists) throw new NotFoundException(MERCHANT_NOT_FOUND);
			const totals = await findTotals({from: starts[0], to});
			const periods = periodWindows(interval, starts, to, asOf, firstTransactionDate).map(
				(window): MerchantGroupPeriod => {
					const row = totals.get(window.start);
					return {...window, ...amounts(row), count: row?.count ?? 0};
				},
			);
			return {baseCurrency, interval, periods};
		}

		const firstDay = first ?? starts[0];
		const {report, description, windows, totals, stored} = await this.bankTransactionRepository.manager.transaction(
			'REPEATABLE READ',
			async (manager) => {
				const repository = manager.getRepository(BankTransaction);
				if (!(await this.groupExists(accountId, groupId, repository))) {
					throw new NotFoundException(MERCHANT_NOT_FOUND);
				}
				const report = await this.reportScopeService.scoped(owner, scope, asOf, manager);
				const description = report.describe({start: firstDay, end: to});
				const windows = windowsFrom(periodWindows(interval, starts, to, asOf, starts[0], calendar), firstDay);
				const days = {from: firstDay, to: description.through ?? addDays(firstDay, -1)};
				const totals = await findTotals(days, report, repository);
				const stored = await this.reportScopeService.findStoredPeriods(
					accountId,
					report,
					windows.map((window) => ({from: window.from, to: window.end})),
					manager,
				);
				return {report, description, windows, totals, stored};
			},
		);
		return {
			baseCurrency,
			interval,
			periods: windows.map(({from: windowFrom, ...window}) => {
				const row = totals.get(window.start);
				const {known, ...counted} = countWindow(
					report,
					{...window, from: windowFrom},
					{interval, asOf},
					stored.has(windowFrom),
				);
				return {
					...window,
					...counted,
					start: windowFrom,
					...(known ? amounts(row) : {spent: null, received: null}),
					count: known ? (row?.count ?? 0) : 0,
				};
			}),
			scope: description,
		};
	}

	/** Counted and compared like `BankTransactionSummaryService.getPeriodSpending`. */
	async getRanking(
		owner: ReportingOwner & ReportOwner,
		query: MerchantRankingQuery & {scope?: undefined},
	): Promise<MerchantRanking>;
	async getRanking(
		owner: ReportingOwner & ReportOwner,
		query: PeriodScopable<MerchantRankingQuery, PeriodKeys>,
	): Promise<MerchantRanking | ScopedMerchantRanking>;
	async getRanking(
		owner: ReportingOwner & ReportOwner,
		{scope, ...own}: PeriodScopable<MerchantRankingQuery, PeriodKeys>,
	): Promise<MerchantRanking | ScopedMerchantRanking> {
		const query = askedPeriod(own, scope);
		const {period, asOf} = query;
		const grid = periodGrid(query, reportCalendar(owner, scope));
		if (grid.startOf(period) > asOf) throw new BadRequestException(MERCHANT_RANKING_FUTURE_PERIOD);
		if (!scope) {
			const coveredDays = await this.dataCoverageService.findCoveredDays(owner, asOf);
			return (await this.rank(owner, comparePeriod({grid, period, asOf}, coveredDays), query.limit)).ranking;
		}

		const report = await this.reportScopeService.scoped(owner, scope, asOf);
		const {known, ...compared} = await compareReportPeriod(report, {grid, period, asOf}, (periods) =>
			this.reportScopeService.findStoredPeriods(owner.id, report, periods),
		);
		const {bankAccountIds} = report;
		const {ranking, current, earlier} = await this.rank(owner, compared, query.limit, bankAccountIds);
		const unspent = [...earlier].filter(
			([groupId, byPeriod]) => !current.get(groupId) && [...byPeriod.values()].some((cents) => cents > 0n),
		);
		const groups = await this.withLogos(
			owner.id,
			await this.findGroups(
				owner.id,
				unspent.map(([groupId]) => groupId),
				{bankAccountIds},
			),
		);
		const byId = new Map(groups.map((group) => [group.id, group]));
		return {
			...ranking,
			spending: known ? ranking.spending : null,
			unspentMerchants: unspent.flatMap(([groupId, byPeriod]) => {
				const group = byId.get(groupId);
				if (!group) return [];
				const {id, name, kind, logoUrl} = group;
				return [{id, name, kind, logoUrl, ...compareSpending(0n, compared.periods, byPeriod)}];
			}),
			scope: report.describe({start: compared.start, end: compared.end}, compared.from),
		};
	}

	private async rank(
		owner: ReportingOwner,
		compared: ComparedPeriod,
		limit = MERCHANT_RANKING_DEFAULT_LIMIT,
		bankAccountIds?: Report['bankAccountIds'],
	) {
		const {id: accountId} = owner;
		const {interval, start, end, through, periods} = compared;
		const rows = through ? await this.findSpending(accountId, compared.from, through, bankAccountIds) : [];
		const {current, earlier} = addUpSpending(compared, rows);

		const ranked = [...current.entries()]
			.filter(([, cents]) => cents > 0n)
			.sort(([leftId, left], [rightId, right]) => {
				if (left !== right) return left > right ? -1 : 1;
				return leftId < rightId ? -1 : 1;
			});
		const shown = ranked.slice(0, limit);
		const shownIds = shown.map(([groupId]) => groupId);
		const [groups, counts] = await Promise.all([
			this.findGroups(accountId, shownIds, {bankAccountIds}).then((found) => this.withLogos(accountId, found)),
			this.countRows(accountId, shownIds, start, through ?? start, bankAccountIds),
		]);
		const byId = new Map(groups.map((group) => [group.id, group]));
		const mainCategories = findMainCategories(rows.filter(({date}) => date >= start));
		const merchants = shown.flatMap(([groupId, spending]): MerchantRankingItem[] => {
			const group = byId.get(groupId);
			if (!group) return [];
			return [
				{
					id: groupId,
					name: group.name,
					kind: group.kind,
					logoUrl: group.logoUrl,
					logoColor: group.logoColor,
					count: counts.get(groupId) ?? 0,
					mainCategory: mainCategories.get(groupId) ?? null,
					isNew: group.firstPaymentDate !== null && group.firstPaymentDate >= start,
					...compareSpending(spending, periods, earlier.get(groupId)),
				},
			];
		});

		const ranking: MerchantRanking = {
			baseCurrency: totalsCurrency(owner),
			interval,
			start,
			end,
			through,
			comparedPeriods: periods,
			spending: formatCents(ranked.reduce((sum, [, cents]) => sum + cents, 0n)),
			merchants,
			total: ranked.length,
		};
		return {ranking, current, earlier};
	}

	/** Spending by merchant group, day and category. */
	private async findSpending(
		accountId: string,
		from: string,
		to: string,
		bankAccountIds?: Report['bankAccountIds'],
	): Promise<SpendingRow[]> {
		const query = createOwnerScopedQuery(this.bankTransactionRepository, accountId, bankAccountIds);
		applyBankTransactionFilters(query, {date: {from, to}, baseAmount: 'PRESENT', cashFlows: ['SPENDING']});
		const rows = await query
			.select(SQL_MERCHANT_GROUP, 'key')
			.addSelect(`to_char("transaction"."date", 'YYYY-MM-DD')`, 'date')
			.addSelect(SQL_CATEGORY_KEY, 'category')
			.addSelect(`SUM(-${CENTS})::text`, 'spent')
			.andWhere('"transaction"."merchantKey" IS NOT NULL')
			.groupBy('1')
			.addGroupBy('2')
			.addGroupBy('3')
			.getRawMany<{
				key: string | null;
				date: string;
				category: BankTransactionCategoryFilterValue;
				spent: string;
			}>();
		return rows.flatMap(({key, date, category, spent}) =>
			key === null ? [] : [{key, date, category, cents: BigInt(spent)}],
		);
	}

	/**
	 * Rows are totalled per merchant key first and the few keys are then mapped to their groups, so the brand lookup
	 * runs once per key rather than once per row.
	 */
	private async findGroups(
		accountId: string,
		groupIds?: readonly string[],
		{
			range,
			category,
			bankAccountIds,
		}: {
			range?: {from?: string; to?: string};
			category?: BankTransactionCategoryFilterValue;
			bankAccountIds?: Report['bankAccountIds'];
		} = {},
	): Promise<Group[]> {
		if (groupIds?.length === 0) return [];
		// Byte order groups exactly like the database's deterministic collation and sorts the history much faster.
		const variants = createOwnerScopedQuery(this.bankTransactionRepository, accountId, bankAccountIds)
			.select(`${SQL_MERCHANT_KEY_NAME} COLLATE "C"`, 'key')
			.addSelect(
				`(array_agg("transaction"."displayDescription" ORDER BY "transaction"."date" DESC NULLS FIRST, "transaction"."createdAt" DESC))[1]`,
				'name',
			)
			.addSelect(`COALESCE(SUM(-${CENTS}) FILTER (WHERE ${SQL_SPENDING} AND ${DEBIT}), 0)::text`, 'paid')
			.addSelect(`COALESCE(SUM(${CENTS}) FILTER (WHERE ${SQL_SPENDING} AND ${CREDIT}), 0)::text`, 'refunded')
			.addSelect(`COALESCE(SUM(${CENTS}) FILTER (WHERE ${SQL_INCOME}), 0)::text`, 'received')
			.addSelect('COUNT(*)::int', 'count')
			.addSelect(
				`COUNT(*) FILTER (WHERE ${SQL_SPENDING} AND ${DEBIT} AND ${SQL_BASE_AMOUNT} IS NOT NULL)::int`,
				'paymentCount',
			)
			.addSelect(`COUNT(*) FILTER (WHERE ${SQL_MISSING_BASE_AMOUNT})::int`, 'missingBaseAmount')
			.addSelect(`to_char(MIN("transaction"."date"), 'YYYY-MM-DD')`, 'firstDate')
			.addSelect(`to_char(MAX("transaction"."date"), 'YYYY-MM-DD')`, 'lastDate')
			.addSelect(
				`to_char(MIN("transaction"."date") FILTER (WHERE ${SQL_SPENDING} AND ${DEBIT}), 'YYYY-MM-DD')`,
				'firstPaymentDate',
			)
			.addSelect(
				`to_char(MAX("transaction"."date") FILTER (WHERE ${SQL_SPENDING} AND ${DEBIT}), 'YYYY-MM-DD')`,
				'lastPaymentDate',
			)
			.andWhere(`"transaction"."merchantKey" IS NOT NULL AND NOT ${SQL_INTERNAL}`)
			.groupBy('1');
		const filters = {date: range, categories: category ? [category] : undefined};
		applyBankTransactionFilters(variants, filters);
		// A card line names the merchant itself. A display name that isn't the whole description is the payee the bank
		// put in the text (a SEPA "Naam:" field, a business a processor collected for).
		const displayName = `NULLIF("transaction"."displayDescription", btrim(regexp_replace(COALESCE("transaction"."description", ''), '${JS_WHITESPACE}+', ' ', 'g')))`;
		const payees = createOwnerScopedQuery(this.bankTransactionRepository, accountId, bankAccountIds)
			.select(`${SQL_MERCHANT_KEY_NAME} COLLATE "C"`, 'key')
			.addSelect('"transaction"."counterpartyName"', 'payee')
			.addSelect(displayName, 'displayName')
			.addSelect('COUNT(*)::int', 'count')
			.andWhere(`"transaction"."merchantKey" IS NOT NULL AND NOT ${SQL_INTERNAL}`)
			.andWhere(`("transaction"."counterpartyName" IS NOT NULL OR ${displayName} IS NOT NULL)`)
			.andWhere(
				`regexp_replace(COALESCE("transaction"."description", ''), '^${JS_WHITESPACE}+', '') !~* :cardLine`,
				{
					cardLine: CARD_PREFIX_PATTERN.source,
				},
			)
			.groupBy('1')
			.addGroupBy('2')
			.addGroupBy('3');
		applyBankTransactionFilters(payees, filters);
		const [variantSql, parameters]: [string, unknown[]] = variants.getQueryAndParameters();
		// The same group as SQL_MERCHANT_GROUP gives each of the key's rows; the default collation keeps the key index.
		const groupId = `CASE WHEN variant."key" = '' THEN NULL ELSE COALESCE((SELECT 'b_' || md5(lower(${sqlMerchantGroupName('merchant')})) FROM "merchants" merchant WHERE merchant."accountId" = $${parameters.length + 1} AND merchant."key" = variant."key" COLLATE "default" AND merchant."status" = '${MERCHANT_STATUSES.IDENTIFIED}' AND btrim(merchant."brand") <> ''), 'k_' || md5(variant."key")) END`;
		const filter = groupIds ? `WHERE grouped."groupId" = ANY($${parameters.length + 2}::text[])` : '';
		const [rows, brandNames, payeeRows]: [VariantRow[], Map<string, string>, PayeeRow[]] = await Promise.all([
			this.bankTransactionRepository.manager.query<VariantRow[]>(
				`SELECT grouped.* FROM (SELECT ${groupId} AS "groupId", variant.* FROM (${variantSql}) variant) grouped ${filter}`,
				[...parameters, accountId, ...(groupIds ? [groupIds] : [])],
			),
			this.findBrandNames(accountId),
			payees.getRawMany<PayeeRow>(),
		]);
		const payeeNames = countPayeeNames(payeeRows);

		const variantsByGroup = new Map<string, VariantRow[]>();
		for (const row of rows) {
			if (!row.groupId) continue;
			const variants = variantsByGroup.get(row.groupId) ?? [];
			variants.push(row);
			variantsByGroup.set(row.groupId, variants);
		}
		return [...variantsByGroup.entries()].map(([id, rows]) => toGroup(id, rows, brandNames.get(id), payeeNames));
	}

	private async withLogos(accountId: string, groups: Group[]): Promise<Group[]> {
		if (groups.length === 0) return groups;
		const logos = await this.merchantLogoService.getLogos(
			accountId,
			groups.map((group) => ({
				id: group.id,
				// Any of the group's keys finds its brand's logo; the direction is dropped before the lookup.
				merchantKey: `EXPENSE:${group.variants[0].key}`,
				ownTransferEvidence: null,
				financialEventType: null,
			})),
		);
		for (const group of groups) {
			const logo = logos.get(group.id);
			group.logoUrl = logo?.url ?? null;
			group.logoColor = logo?.color ?? null;
		}
		return groups;
	}

	private async findBrandNames(accountId: string): Promise<Map<string, string>> {
		const rows: Array<{id: string; name: string}> = await this.bankTransactionRepository.manager.query(
			`SELECT 'b_' || md5(lower(${sqlMerchantGroupName('merchant')})) AS "id", mode() WITHIN GROUP (ORDER BY ${sqlMerchantGroupName('merchant')}) AS "name"
			FROM "merchants" merchant
			WHERE "accountId" = $1 AND "status" = $2 AND btrim("brand") <> ''
			GROUP BY 1`,
			[accountId, MERCHANT_STATUSES.IDENTIFIED],
		);
		return new Map(rows.map((row) => [row.id, row.name]));
	}

	private async countRows(
		accountId: string,
		groupIds: string[],
		from: string,
		to: string,
		bankAccountIds?: Report['bankAccountIds'],
	) {
		if (groupIds.length === 0) return new Map<string, number>();
		const rows = await createOwnerScopedQuery(this.bankTransactionRepository, accountId, bankAccountIds)
			.select(SQL_MERCHANT_GROUP, 'groupId')
			.addSelect('COUNT(*)::int', 'count')
			.andWhere('"transaction"."date" BETWEEN :from AND :to', {from, to})
			.andWhere(`${SQL_MERCHANT_GROUP} IN (:...groupIds)`, {groupIds})
			.groupBy('1')
			.getRawMany<{groupId: string; count: number}>();
		return new Map(rows.map((row) => [row.groupId, row.count]));
	}

	private async groupExists(
		accountId: string,
		groupId: string,
		repository = this.bankTransactionRepository,
	): Promise<boolean> {
		const row = await createOwnerScopedQuery(repository, accountId)
			.select('1', 'found')
			.andWhere(`${SQL_MERCHANT_GROUP} = :groupId`, {groupId})
			.limit(1)
			.getRawOne<{found: number}>();
		return Boolean(row);
	}
}

function toGroup(
	id: string,
	rows: VariantRow[],
	brandName: string | undefined,
	payeeNames: Map<string, Map<string, number>>,
): Group {
	const sum = (pick: (row: VariantRow) => bigint) => rows.reduce((total, row) => total + pick(row), 0n);
	const count = (pick: (row: VariantRow) => number) => rows.reduce((total, row) => total + pick(row), 0);
	const variants = rows
		.map((row): MerchantGroupVariant & {spentCents: bigint} => ({
			key: row.key,
			name: row.name,
			spentCents: BigInt(row.paid) - BigInt(row.refunded),
			spent: formatCents(BigInt(row.paid) - BigInt(row.refunded)),
			received: formatCents(BigInt(row.received)),
			count: row.count,
			lastDate: row.lastDate,
		}))
		.sort((left, right) => {
			if (left.spentCents !== right.spentCents) return left.spentCents > right.spentCents ? -1 : 1;
			return (right.lastDate ?? '').localeCompare(left.lastDate ?? '');
		});
	const paid = sum((row) => BigInt(row.paid));
	const refunded = sum((row) => BigInt(row.refunded));
	const paymentCount = count((row) => row.paymentCount);
	const dates = (pick: (row: VariantRow) => string | null) =>
		rows
			.map(pick)
			.filter((date): date is string => date !== null)
			.sort();
	const firstDates = dates((row) => row.firstDate);
	const lastDates = dates((row) => row.lastDate);
	const firstPaymentDates = dates((row) => row.firstPaymentDate);
	const lastPaymentDates = dates((row) => row.lastPaymentDate);
	const kind: MerchantGroupKind = id.startsWith('b_') ? 'BRAND' : 'MERCHANT';
	const latest = [...variants].sort((left, right) => (right.lastDate ?? '').localeCompare(left.lastDate ?? ''))[0];
	return {
		id,
		name:
			(kind === 'BRAND' && brandName) ||
			mostFrequentPayeeName(rows.map((row) => payeeNames.get(row.key))) ||
			latest.name,
		kind,
		logoUrl: null,
		logoColor: null,
		spentCents: paid - refunded,
		spent: formatCents(paid - refunded),
		received: formatCents(sum((row) => BigInt(row.received))),
		count: count((row) => row.count),
		lastDate: lastDates.at(-1) ?? null,
		paid: formatCents(paid),
		refunded: formatCents(refunded),
		paymentCount,
		averagePayment: paymentCount > 0 ? formatCents(divideRounded(paid, BigInt(paymentCount))) : null,
		firstDate: firstDates[0] ?? null,
		firstPaymentDate: firstPaymentDates[0] ?? null,
		lastPaymentDate: lastPaymentDates.at(-1) ?? null,
		excluded: {
			missingBaseAmount: count((row) => row.missingBaseAmount),
		},
		variants: variants.map(({spentCents: _spentCents, ...variant}) => variant),
	};
}

// JavaScript's \\s, which normalizeBankTransactionText uses for the stored display description; PostgreSQL's \\s leaves
// the non-ASCII spaces in place.
const JS_WHITESPACE = '[\\s\\u00a0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000\\ufeff]';

type PayeeRow = {key: string; payee: string | null; displayName: string | null; count: number};

/** A description can carry the payer's own note ("food To Example"), so it never names a group over a payee. */
function countPayeeNames(rows: PayeeRow[]): Map<string, Map<string, number>> {
	const byKey = new Map<string, Map<string, number>>();
	for (const row of rows) {
		const payee = getPayeeName(row);
		if (!payee) continue;
		const counts = byKey.get(row.key) ?? new Map<string, number>();
		counts.set(payee, (counts.get(payee) ?? 0) + row.count);
		byKey.set(row.key, counts);
	}
	return byKey;
}

/**
 * The payee field can hold someone other than the merchant (a processor collecting for a business), so it counts only
 * when it makes the group's key. A name the bank put in the text is the one that keyed the row.
 */
function getPayeeName(row: PayeeRow): string | null {
	const counterparty = normalizeBankTransactionText(row.payee);
	const key =
		counterparty && getBankTransactionMerchantKey({counterpartyName: counterparty, creditDebitIndicator: 'DBIT'});
	if (counterparty && getMerchantKeyName(key) === row.key) return counterparty;
	return normalizeBankTransactionText(row.displayName);
}

function mostFrequentPayeeName(countsPerKey: Array<Map<string, number> | undefined>): string | null {
	const totals = new Map<string, number>();
	for (const counts of countsPerKey) {
		for (const [name, count] of counts ?? []) totals.set(name, (totals.get(name) ?? 0) + count);
	}
	const [best] = [...totals].sort(
		([leftName, left], [rightName, right]) => right - left || leftName.localeCompare(rightName),
	);
	return best?.[0] ?? null;
}

function toListItem(group: Group): MerchantGroupListItem {
	const {id, name, kind, logoUrl, spent, received, count, lastDate} = group;
	return {id, name, kind, logoUrl, spent, received, count, lastDate};
}

function compareSpent(left: Group, right: Group): number {
	if (left.spentCents !== right.spentCents) return left.spentCents > right.spentCents ? -1 : 1;
	return left.name.localeCompare(right.name);
}

/** The category most of each group's spending went to; spending without a category doesn't vote. */
function findMainCategories(rows: readonly SpendingRow[]): Map<string, BankTransactionCategory> {
	const totals = new Map<string, Map<BankTransactionCategory, bigint>>();
	for (const {key, category, cents} of rows) {
		if (category === BANK_TRANSACTION_UNCATEGORIZED) continue;
		const byCategory = totals.get(key) ?? new Map<BankTransactionCategory, bigint>();
		totals.set(key, byCategory.set(category, (byCategory.get(category) ?? 0n) + cents));
	}
	const main = new Map<string, BankTransactionCategory>();
	for (const [key, byCategory] of totals) {
		const [best] = [...byCategory]
			.filter(([, cents]) => cents > 0n)
			.sort(([leftName, left], [rightName, right]) => {
				if (left !== right) return left > right ? -1 : 1;
				return leftName < rightName ? -1 : 1;
			});
		if (best) main.set(key, best[0]);
	}
	return main;
}
