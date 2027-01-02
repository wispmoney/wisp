import {Injectable} from '@nestjs/common';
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
	type MerchantGroupPeriodsQuery,
	type MerchantGroupVariant,
	type MerchantGroupsQuery,
	type MerchantGroupsResponse,
	type MerchantRanking,
	type MerchantRankingItem,
	type MerchantRankingQuery,
	type PeriodScopable,
	type ReportScopeQuery,
	type ScopedMerchantGroupPeriods,
	type ScopedMerchantGroupsResponse,
	type ScopedMerchantRanking,
} from '@wisp/contracts';
import {type EntityManager, Repository} from 'typeorm';

import {addDays} from '@core/time/days';

import {type ReportingOwner, totalsCurrency} from '../amount-conversion/reporting-currency';
import {CARD_PREFIX_PATTERN} from '../bank-text/abn-amro';
import {BankTransaction} from '../bank-transaction.entity';
import {normalizeBankTransactionText} from '../banking.utils';
import {
	getBankTransactionMerchantKey,
	getMerchantKeyName,
	stripTillCode,
} from '../categorization/bank-transaction-merchant-key';
import {merchantError} from '../errors/banking.error';
import {MerchantLogoService} from '../merchant-logos/merchant-logo.service';
import {MERCHANT_STATUSES, Merchant} from '../merchant-logos/merchant.entity';
import {
	SQL_BASE_AMOUNT_CENTS,
	SQL_CATEGORY_KEY,
	SQL_COUNTED_IN_TOTALS,
	SQL_HAS_BASE_AMOUNT,
	SQL_HIDDEN_ACCOUNT,
	SQL_INCOME,
	SQL_INTERNAL,
	SQL_MERCHANT_GROUP,
	SQL_MERCHANT_KEY_NAME,
	SQL_MISSING_BASE_AMOUNT,
	SQL_SPENDING,
	applyBankTransactionFilters,
	createOwnerScopedQuery,
	selectPeriodStart,
	sqlBrandGroupId,
	sqlMerchantGroupId,
	sqlMerchantGroupName,
} from '../transactions/bank-transaction-filters';
import {
	addTo,
	divideRounded,
	formatCents,
	periodStarts,
	periodWindows,
	sumCents,
	windowsFrom,
} from './bank-transaction-summary';
import {type OneReading, fromOneReading} from './one-reading';
import {type Report, type ScopedReport, countWindow} from './report-scope';
import {
	type PeriodKeys,
	type ReportOwner,
	ReportScopeService,
	chartRange,
	listedDays,
	rangeRefusal,
	reportCalendar,
} from './report-scope.service';
import {type ComparedPeriod, addUpSpending, compareSpending} from './spending-comparison';

const DEBIT = `"transaction"."creditDebitIndicator" = 'DBIT'`;
const CREDIT = `"transaction"."creditDebitIndicator" = 'CRDT'`;
const COUNTED = `${SQL_COUNTED_IN_TOTALS} AND ${SQL_HAS_BASE_AMOUNT}`;
const COUNTED_PAYMENT = `${COUNTED} AND ${DEBIT}`;
const sqlDays = (condition: string) =>
	`array_remove(ARRAY[to_char(MIN("transaction"."date") FILTER (WHERE ${condition}), 'YYYY-MM-DD'), to_char(MAX("transaction"."date") FILTER (WHERE ${condition}), 'YYYY-MM-DD')], NULL)`;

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
	leftOutOrHidden: number;
	counted: number;
	firstDate: string | null;
	lastDate: string | null;
	firstPaymentDate: string | null;
	lastPaymentDate: string | null;
	countedPaymentDays: string[];
	countedDays: string[];
};

type SpendingRow = {key: string; date: string; cents: bigint};
type CategoryAmount = {key: string; category: BankTransactionCategoryFilterValue; cents: bigint};

type GroupScope = {
	range?: {from?: string; to?: string};
	category?: BankTransactionCategoryFilterValue;
	bankAccountIds?: Report['bankAccountIds'];
	shownAccountsOnly?: boolean;
};

type Group = Omit<MerchantGroup, 'baseCurrency'> & {spentCents: bigint; logoColor: string | null};

@Injectable()
export class MerchantSpendingService {
	constructor(
		@InjectRepository(BankTransaction)
		private readonly bankTransactionRepository: Repository<BankTransaction>,
		private readonly merchantLogoService: MerchantLogoService,
		private readonly reportScopeService: ReportScopeService,
	) {}

	async list(owner: ReportingOwner, query: MerchantGroupsQuery): Promise<MerchantGroupsResponse> {
		const {totalWithSpending: _totalWithSpending, ...page} = await this.findPage(owner, query);
		return page;
	}

	private async findPage(
		owner: ReportingOwner,
		{search, from, to, category, offset = 0, limit = MERCHANT_LIST_DEFAULT_LIMIT}: MerchantGroupsQuery,
		bankAccountIds?: Report['bankAccountIds'],
	): Promise<Omit<ScopedMerchantGroupsResponse, 'scope'>> {
		const {id: accountId} = owner;
		const baseCurrency = totalsCurrency(owner);
		const needle = search?.trim().toLocaleLowerCase();
		const {manager} = this.bankTransactionRepository;
		const scope: GroupScope = {range: {from, to}, category, bankAccountIds, shownAccountsOnly: true};
		const groups = (await this.findGroups(accountId, manager, undefined, scope))
			.filter(
				(group) =>
					!needle ||
					[group.name, ...group.variants.flatMap(({key, name}) => [key, name])].some((text) =>
						text.toLocaleLowerCase().includes(needle),
					),
			)
			.sort(compareSpent);
		const page = groups.slice(offset, offset + limit);
		await Promise.all([
			this.withLogos(accountId, page, manager),
			this.withMainCategories(accountId, page, manager, scope),
		]);
		return {
			baseCurrency,
			merchants: page.map(toListItem),
			total: groups.length,
			totalWithSpending: groups.filter(({spentCents}) => spentCents > 0n).length,
		};
	}

	async listScoped(
		owner: ReportingOwner & ReportOwner,
		query: MerchantGroupsQuery,
		scope: ReportScopeQuery,
		asOf: string,
	): Promise<ScopedMerchantGroupsResponse> {
		const {manager} = this.bankTransactionRepository;
		const report = await this.reportScopeService.scoped(owner, scope, asOf, manager);
		const {dates, scope: described} = listedDays(report, scope, query, asOf);
		const page = dates
			? await this.findPage(owner, {...query, ...dates}, report.bankAccountIds)
			: {baseCurrency: totalsCurrency(owner), merchants: [], total: 0, totalWithSpending: 0};
		return {...page, scope: described};
	}

	async get(owner: ReportingOwner, groupId: string): Promise<MerchantGroup> {
		const {id: accountId} = owner;
		const baseCurrency = totalsCurrency(owner);
		const {manager} = this.bankTransactionRepository;
		const groups = await this.findGroups(accountId, manager, [groupId]);
		const [group] = groups;
		if (!group) throw merchantError(404, 'merchant_not_found');
		await Promise.all([
			this.withLogos(accountId, groups, manager),
			this.withMainCategories(accountId, groups, manager),
		]);
		const {spentCents: _spentCents, logoColor: _logoColor, ...response} = group;
		return {...response, baseCurrency};
	}

	async findNamesAndLogos(
		accountId: string,
		groupIds: readonly string[],
		reading: OneReading,
	): Promise<Map<string, Pick<MerchantGroup, 'name' | 'logoUrl'>>> {
		const groups = await this.withLogos(accountId, await this.findGroups(accountId, reading, groupIds), reading);
		return new Map(groups.map(({id, name, logoUrl}) => [id, {name, logoUrl}]));
	}

	async getPeriods(
		owner: ReportingOwner & ReportOwner,
		groupId: string,
		{scope, ...query}: PeriodScopable<MerchantGroupPeriodsQuery, 'from' | 'to'>,
	): Promise<ScopedMerchantGroupPeriods> {
		const {id: accountId} = owner;
		const {interval, asOf} = query;
		const baseCurrency = totalsCurrency(owner);
		const calendar = reportCalendar(owner, scope);
		const {from, to, first} = chartRange(query, scope, calendar);
		const starts = periodStarts(interval, from, to, asOf, calendar);
		if (!starts) throw rangeRefusal(scope, {interval, from, to, asOf});
		const findTotals = async (
			days: DateRange,
			{bankAccountIds, calendar: months}: Pick<Report, 'bankAccountIds' | 'calendar'>,
			reading: OneReading,
		) => {
			const transactions = reading.getRepository(BankTransaction);
			const totalsQuery = createOwnerScopedQuery(transactions, accountId, bankAccountIds);
			applyBankTransactionFilters(totalsQuery, {date: days, merchantGroup: groupId});
			const rows = await selectPeriodStart(totalsQuery, interval, months)
				.addSelect(`COALESCE(SUM(-${SQL_BASE_AMOUNT_CENTS}) FILTER (WHERE ${SQL_SPENDING}), 0)::text`, 'spent')
				.addSelect(`COALESCE(SUM(${SQL_BASE_AMOUNT_CENTS}) FILTER (WHERE ${SQL_INCOME}), 0)::text`, 'received')
				.addSelect('COUNT(*)::int', 'count')
				.groupBy('1')
				.getRawMany<{start: string; spent: string; received: string; count: number}>();
			return new Map(rows.map((row) => [row.start, row]));
		};
		const amounts = (row: {spent: string; received: string} | undefined) => ({
			spent: formatCents(BigInt(row?.spent ?? '0')),
			received: formatCents(BigInt(row?.received ?? '0')),
		});

		const firstDay = first ?? starts[0];
		const {report, description, windows, totals, stored} = await fromOneReading(
			this.bankTransactionRepository.manager,
			async (reading) => {
				if (!(await this.groupExists(accountId, groupId, reading))) {
					throw merchantError(404, 'merchant_not_found');
				}
				const report = await this.reportScopeService.scoped(owner, scope, asOf, reading);
				const description = report.describe({start: firstDay, end: to});
				const windows = windowsFrom(periodWindows(interval, starts, to, asOf, starts[0], calendar), firstDay);
				const days = {from: firstDay, to: description.through ?? addDays(firstDay, -1)};
				const totals = await findTotals(days, report, reading);
				const stored = await this.reportScopeService.findStoredPeriods(
					accountId,
					report,
					windows.map((window) => ({from: window.from, to: window.end})),
					reading,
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

	async getRanking(
		owner: ReportingOwner & ReportOwner,
		{limit, ...query}: PeriodScopable<MerchantRankingQuery, PeriodKeys>,
	): Promise<ScopedMerchantRanking> {
		const {period, compared, ranked} = await fromOneReading(
			this.bankTransactionRepository.manager,
			async (reading) => {
				const period = await this.reportScopeService.askedPeriod(
					owner,
					query,
					reading,
					"The ranked period can't start after the given date.",
				);
				const compared = await period.compare();
				const ranked = await this.rank(owner, compared, limit, period.bankAccountIds, reading);
				return {period, compared, ranked};
			},
		);
		const {ranking, unspent, byId} = ranked;
		return {
			...ranking,
			spending: compared.through && ranking.spending,
			unspentMerchants: unspent.flatMap(([groupId, byPeriod]) => {
				const group = byId.get(groupId);
				if (!group) return [];
				const {id, name, kind, logoUrl} = group;
				return [{id, name, kind, logoUrl, ...compareSpending(0n, compared.periods, byPeriod)}];
			}),
			scope: period.describe(compared.from),
		};
	}

	private async rank(
		owner: ReportingOwner,
		compared: ComparedPeriod,
		limit: number | undefined,
		bankAccountIds: ScopedReport['bankAccountIds'],
		reading: OneReading,
	) {
		const {id: accountId} = owner;
		const {interval, start, end, through, periods} = compared;
		const rows = through ? await this.findSpending(accountId, compared.from, through, bankAccountIds, reading) : [];
		const {current, earlier} = addUpSpending(compared, rows);
		const unspent = [...earlier].filter(
			([groupId, byPeriod]) => !current.get(groupId) && [...byPeriod.values()].some((cents) => cents > 0n),
		);

		const ranked = [...current.entries()]
			.filter(([, cents]) => cents > 0n)
			.sort(([leftId, left], [rightId, right]) => {
				if (left !== right) return left > right ? -1 : 1;
				return leftId < rightId ? -1 : 1;
			});
		const shown = ranked.slice(0, limit ?? MERCHANT_RANKING_DEFAULT_LIMIT);
		const shownIds = shown.map(([groupId]) => groupId);
		const namedIds = [...shownIds, ...unspent.map(([groupId]) => groupId)];
		const groups = await this.findGroups(accountId, reading, namedIds, {bankAccountIds});
		await this.withLogos(accountId, groups, reading);
		const counts = await this.countRows(accountId, shownIds, start, through ?? start, bankAccountIds, reading);
		const byId = new Map(groups.map((group) => [group.id, group]));
		await this.withMainCategories(
			accountId,
			shownIds.flatMap((groupId) => byId.get(groupId) ?? []),
			reading,
			{range: {from: start, to: through ?? start}, bankAccountIds},
		);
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
					mainCategory: group.mainCategory,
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
			spending: formatCents(sumCents(ranked.map(([, cents]) => cents))),
			merchants,
			total: ranked.length,
		};
		return {ranking, unspent, byId};
	}

	private async findSpending(
		accountId: string,
		from: string,
		to: string,
		bankAccountIds: Report['bankAccountIds'],
		reading: OneReading,
	): Promise<SpendingRow[]> {
		const query = createOwnerScopedQuery(reading.getRepository(BankTransaction), accountId, bankAccountIds);
		applyBankTransactionFilters(query, {date: {from, to}, baseAmount: 'PRESENT', cashFlows: ['SPENDING']});
		const rows = await query
			.select(SQL_MERCHANT_GROUP, 'key')
			.addSelect(`to_char("transaction"."date", 'YYYY-MM-DD')`, 'date')
			.addSelect(`SUM(-${SQL_BASE_AMOUNT_CENTS})::text`, 'spent')
			.andWhere('"transaction"."merchantKey" IS NOT NULL')
			.groupBy('1')
			.addGroupBy('2')
			.getRawMany<{key: string | null; date: string; spent: string}>();
		return rows.flatMap(({key, date, spent}) => (key === null ? [] : [{key, date, cents: BigInt(spent)}]));
	}

	private async findGroups(
		accountId: string,
		manager: EntityManager,
		groupIds?: readonly string[],
		scope: GroupScope = {},
	): Promise<Group[]> {
		if (groupIds?.length === 0) return [];
		// PostgreSQL: COLLATE "C" groups exactly like the deterministic default collation and sorts much faster.
		const variants = this.queryRows(accountId, scope, manager)
			.select(`${SQL_MERCHANT_KEY_NAME} COLLATE "C"`, 'key')
			.addSelect(
				`(array_agg("transaction"."displayDescription" ORDER BY "transaction"."date" DESC NULLS FIRST, "transaction"."createdAt" DESC))[1]`,
				'name',
			)
			.addSelect(
				`COALESCE(SUM(-${SQL_BASE_AMOUNT_CENTS}) FILTER (WHERE ${SQL_SPENDING} AND ${DEBIT}), 0)::text`,
				'paid',
			)
			.addSelect(
				`COALESCE(SUM(${SQL_BASE_AMOUNT_CENTS}) FILTER (WHERE ${SQL_SPENDING} AND ${CREDIT}), 0)::text`,
				'refunded',
			)
			.addSelect(`COALESCE(SUM(${SQL_BASE_AMOUNT_CENTS}) FILTER (WHERE ${SQL_INCOME}), 0)::text`, 'received')
			.addSelect('COUNT(*)::int', 'count')
			.addSelect(`COUNT(*) FILTER (WHERE ${COUNTED_PAYMENT})::int`, 'paymentCount')
			.addSelect(`COUNT(*) FILTER (WHERE ${SQL_MISSING_BASE_AMOUNT})::int`, 'missingBaseAmount')
			.addSelect(`COUNT(*) FILTER (WHERE NOT ${SQL_COUNTED_IN_TOTALS})::int`, 'leftOutOrHidden')
			.addSelect(`COUNT(*) FILTER (WHERE ${COUNTED})::int`, 'counted')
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
			.addSelect(sqlDays(COUNTED_PAYMENT), 'countedPaymentDays')
			.addSelect(sqlDays(COUNTED), 'countedDays')
			.andWhere(`"transaction"."merchantKey" IS NOT NULL AND NOT ${SQL_INTERNAL}`)
			.groupBy('1');
		// apps/api/docs/totals-and-reports.md, "Totals and financial events": a display name that isn't the whole description is a payee the bank put in the text.
		const displayName = `NULLIF("transaction"."displayDescription", btrim(regexp_replace(COALESCE("transaction"."description", ''), '${JS_WHITESPACE}+', ' ', 'g')))`;
		const payees = this.queryRows(accountId, scope, manager)
			.select(`${SQL_MERCHANT_KEY_NAME} COLLATE "C"`, 'key')
			.addSelect('"transaction"."counterpartyName"', 'payee')
			.addSelect(displayName, 'displayName')
			.addSelect('"transaction"."transactionType"', 'transactionType')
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
			.addGroupBy('3')
			.addGroupBy('4');
		// PostgreSQL: a key compared in the default collation can use the merchants key index.
		const groupId = `CASE WHEN variant."key" = '' THEN NULL ELSE ${sqlMerchantGroupId('variant."key" COLLATE "default"', ':accountId')} END`;
		const grouped = manager
			.createQueryBuilder()
			.select('grouped.*')
			.from(
				(query) =>
					query.select(groupId, 'groupId').addSelect('variant.*').from(`(${variants.getQuery()})`, 'variant'),
				'grouped',
			)
			.setParameters({...variants.getParameters(), accountId});
		if (groupIds) grouped.where('grouped."groupId" = ANY(:groupIds::text[])', {groupIds});
		const [rows, brandNames, everyPayee] = await Promise.all([
			grouped.getRawMany<VariantRow>(),
			this.findBrandNames(accountId, manager),
			groupIds ? null : payees.getRawMany<PayeeRow>(),
		]);
		const unbrandedKeys = rows.filter(({groupId}) => groupId && !brandNames.get(groupId)).map(({key}) => key);
		const payeeRows =
			everyPayee ??
			(await payees
				.andWhere(`${SQL_MERCHANT_KEY_NAME} = ANY(:unbrandedKeys::text[])`, {unbrandedKeys})
				.getRawMany<PayeeRow>());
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

	private queryRows(
		accountId: string,
		{range, category, bankAccountIds, shownAccountsOnly = false}: GroupScope,
		manager: EntityManager,
	) {
		const query = createOwnerScopedQuery(manager.getRepository(BankTransaction), accountId, bankAccountIds);
		applyBankTransactionFilters(query, {date: range, categories: category ? [category] : undefined});
		return shownAccountsOnly ? query.andWhere(`NOT ${SQL_HIDDEN_ACCOUNT}`) : query;
	}

	private async withMainCategories(
		accountId: string,
		groups: Group[],
		manager: EntityManager,
		scope: GroupScope = {},
	): Promise<void> {
		const groupOfKey = new Map(groups.flatMap(({id, variants}) => variants.map(({key}) => [key, id] as const)));
		if (groupOfKey.size === 0) return;
		const rows = await this.queryRows(accountId, scope, manager)
			.select(SQL_MERCHANT_KEY_NAME, 'key')
			.addSelect(SQL_CATEGORY_KEY, 'category')
			.addSelect(`COALESCE(SUM(-${SQL_BASE_AMOUNT_CENTS}) FILTER (WHERE ${SQL_SPENDING}), 0)::text`, 'spent')
			.addSelect(`COALESCE(SUM(${SQL_BASE_AMOUNT_CENTS}) FILTER (WHERE ${SQL_INCOME}), 0)::text`, 'received')
			.andWhere(`${SQL_MERCHANT_KEY_NAME} = ANY(:keys::text[])`, {keys: [...groupOfKey.keys()]})
			.groupBy('1')
			.addGroupBy('2')
			.getRawMany<{key: string; category: BankTransactionCategoryFilterValue; spent: string; received: string}>();
		const amounts = (flow: 'spent' | 'received') =>
			rows.map((row) => ({key: groupOfKey.get(row.key)!, category: row.category, cents: BigInt(row[flow])}));
		const bySpending = findMainCategories(amounts('spent'));
		const byIncome = findMainCategories(amounts('received'));
		for (const group of groups) {
			group.mainCategory = bySpending.get(group.id) ?? byIncome.get(group.id) ?? null;
		}
	}

	private async withLogos(accountId: string, groups: Group[], manager: EntityManager): Promise<Group[]> {
		if (groups.length === 0) return groups;
		const logos = await this.merchantLogoService.getLogos(
			accountId,
			groups.map((group) => ({
				id: group.id,
				merchantKey: `EXPENSE:${group.variants[0].key}`,
				ownTransferEvidence: null,
				financialEventType: null,
			})),
			manager,
		);
		for (const group of groups) {
			const logo = logos.get(group.id);
			group.logoUrl = logo?.url ?? null;
			group.logoColor = logo?.color ?? null;
		}
		return groups;
	}

	private async findBrandNames(accountId: string, manager: EntityManager): Promise<Map<string, string>> {
		const rows = await manager
			.getRepository(Merchant)
			.createQueryBuilder('merchant')
			.select(sqlBrandGroupId('merchant'), 'id')
			.addSelect(`mode() WITHIN GROUP (ORDER BY ${sqlMerchantGroupName('merchant')})`, 'name')
			.where('merchant.accountId = :accountId', {accountId})
			.andWhere('merchant.status = :status', {status: MERCHANT_STATUSES.IDENTIFIED})
			.andWhere(`btrim(merchant."brand") <> ''`)
			.groupBy('1')
			.getRawMany<{id: string; name: string}>();
		return new Map(rows.map((row) => [row.id, row.name]));
	}

	private async countRows(
		accountId: string,
		groupIds: string[],
		from: string,
		to: string,
		bankAccountIds: Report['bankAccountIds'],
		reading: OneReading,
	) {
		if (groupIds.length === 0) return new Map<string, number>();
		const query = createOwnerScopedQuery(reading.getRepository(BankTransaction), accountId, bankAccountIds);
		applyBankTransactionFilters(query, {date: {from, to}});
		const rows = await query
			.select(SQL_MERCHANT_GROUP, 'groupId')
			.addSelect('COUNT(*)::int', 'count')
			.andWhere(`${SQL_MERCHANT_GROUP} IN (:...groupIds)`, {groupIds})
			.groupBy('1')
			.getRawMany<{groupId: string; count: number}>();
		return new Map(rows.map((row) => [row.groupId, row.count]));
	}

	private async groupExists(accountId: string, groupId: string, reading: OneReading): Promise<boolean> {
		const row = await createOwnerScopedQuery(reading.getRepository(BankTransaction), accountId)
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
		.map((row): MerchantGroupVariant & {spentCents: bigint} => {
			const spentCents = BigInt(row.paid) - BigInt(row.refunded);
			return {
				key: row.key,
				name: row.name,
				spentCents,
				spent: formatCents(spentCents),
				received: formatCents(BigInt(row.received)),
				count: row.count,
				counted: row.counted,
				lastDate: row.lastDate,
			};
		})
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
	const countedDays = rows.flatMap((row) => (paymentCount > 0 ? row.countedPaymentDays : row.countedDays)).sort();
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
		mainCategory: null,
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
		firstCountedDate: countedDays[0] ?? null,
		lastCountedDate: countedDays.at(-1) ?? null,
		excluded: {
			missingBaseAmount: count((row) => row.missingBaseAmount),
			leftOutOrHidden: count((row) => row.leftOutOrHidden),
		},
		variants: variants.map(({spentCents: _spentCents, ...variant}) => variant),
	};
}

// JavaScript: `\s` matches these spaces; PostgreSQL's `\s` doesn't.
const JS_WHITESPACE = '[\\s\\u00a0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000\\ufeff]';

type PayeeRow = {
	key: string;
	payee: string | null;
	displayName: string | null;
	transactionType: string | null;
	count: number;
};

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

function getPayeeName(row: PayeeRow): string | null {
	const counterparty = normalizeBankTransactionText(row.payee);
	const key =
		counterparty &&
		getBankTransactionMerchantKey({
			counterpartyName: counterparty,
			transactionType: row.transactionType,
			creditDebitIndicator: 'DBIT',
		});
	if (counterparty && getMerchantKeyName(key) === row.key)
		return stripTillCode(counterparty, {transactionType: row.transactionType});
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
	const {id, name, kind, logoUrl, mainCategory, spent, received, count, lastDate} = group;
	return {id, name, kind, logoUrl, mainCategory, spent, received, count, lastDate};
}

function compareSpent(left: Group, right: Group): number {
	if (left.spentCents !== right.spentCents) return left.spentCents > right.spentCents ? -1 : 1;
	return left.name.localeCompare(right.name);
}

function findMainCategories(rows: readonly CategoryAmount[]): Map<string, BankTransactionCategory> {
	const totals = new Map<string, Map<BankTransactionCategory, bigint>>();
	for (const {key, category, cents} of rows) {
		if (category === BANK_TRANSACTION_UNCATEGORIZED) continue;
		const byCategory = totals.get(key) ?? new Map<BankTransactionCategory, bigint>();
		totals.set(key, addTo(byCategory, category, cents));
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
