import {McpServer} from '@modelcontextprotocol/sdk/server/mcp.js';
import type {ToolCallback} from '@modelcontextprotocol/sdk/server/mcp.js';
import type {CallToolResult} from '@modelcontextprotocol/sdk/types.js';
import {Logger} from '@nestjs/common';
import {
	BANK_TRANSACTION_OWNER_CATEGORY_DEFINITIONS,
	BANK_TRANSACTION_PAGE_SIZE_OPTIONS,
	BANK_TRANSACTION_UNCATEGORIZED_DEFINITION,
	BREAKDOWN_DIMENSIONS,
	type BankConnection,
	type BankTransaction,
	type BankTransactionBreakdown,
	type BankTransactionBreakdownQuery,
	type BankTransactionCashFlowQuery,
	type BankTransactionReviewCounts,
	type BankTransactionSummaryQuery,
	type BankTransactionTotals,
	type BankTransactionsResponse,
	CASH_FLOW_INTERVALS,
	MAX_RANGE_PERIODS,
	MERCHANT_GROUP_ID_PATTERN,
	MERCHANT_LIST_DEFAULT_LIMIT,
	MERCHANT_LIST_MAX_LIMIT,
	MERCHANT_SEARCH_MAX_LENGTH,
	type MerchantGroup,
	type MerchantGroupsQuery,
	type MerchantGroupsResponse,
	type MerchantRankingQuery,
	type RecurringSeriesLists,
	type RecurringSeriesQuery,
	type RecurringSummary,
	type ScopedBankBalanceTrend,
	type ScopedBankTransactionBreakdown,
	type ScopedBankTransactionCashFlow,
	type ScopedBankTransactionSummary,
	type ScopedMerchantGroupPeriods,
	type ScopedMerchantRanking,
	searchText,
} from '@wisp/contracts';
import {z} from 'zod';

import {DEFAULT_PAGE_SIZE} from '@core/pagination/pagination.constants';
import {dateInTimeZone} from '@core/time/app-time-zone';

import {safeErrorStack} from '../sync/bank-sync-failure';
import {BANK_DATA_NOTICE, wrapBankData} from './bank-data';
import {filtersSchema, sortSchema} from './inputs';
import {ToolReadError} from './tool-read.error';

type TransactionFilters = z.infer<typeof filtersSchema>;
type TransactionSort = z.infer<typeof sortSchema>;

export interface ToolReader {
	listAccounts(): Promise<BankConnection[]>;
	listRecurring(input: RecurringSeriesQuery): Promise<RecurringSeriesLists>;
	recurringSummary(input: RecurringSeriesQuery): Promise<RecurringSummary>;
	monthSummary(input: BankTransactionSummaryQuery): Promise<ScopedBankTransactionSummary>;
	cashFlow(input: BankTransactionCashFlowQuery): Promise<ScopedBankTransactionCashFlow>;
	balanceTrend(input: BankTransactionCashFlowQuery): Promise<ScopedBankBalanceTrend>;
	searchTransactions(input: {
		filters?: TransactionFilters;
		sort?: TransactionSort;
		page: number;
		pageSize: number;
	}): Promise<BankTransactionsResponse>;
	transactionTotals(input: {filters?: TransactionFilters}): Promise<BankTransactionTotals>;
	getTransaction(id: string): Promise<BankTransaction>;
	reviewCounts(): Promise<BankTransactionReviewCounts>;
	spendingBreakdown(
		input: BankTransactionBreakdownQuery,
	): Promise<BankTransactionBreakdown | ScopedBankTransactionBreakdown>;
	listMerchants(input: MerchantGroupsQuery): Promise<MerchantGroupsResponse>;
	merchantRanking(input: MerchantRankingQuery): Promise<ScopedMerchantRanking>;
	getMerchant(id: string): Promise<MerchantGroup>;
	merchantPeriods(id: string, input: BankTransactionCashFlowQuery): Promise<ScopedMerchantGroupPeriods>;
}

const logger = new Logger('McpTools');
const MAX_RANKED_MERCHANTS = 200;

const rangeLimits = (intervals: readonly (keyof typeof MAX_RANGE_PERIODS)[]) => {
	const limits = intervals.map((interval) => `${MAX_RANGE_PERIODS[interval]} ${interval}s`);
	const last = limits.pop();
	return `A range covers at most ${limits.join(', ')} or ${last}, and to must be on or before asOf.`;
};

const COUNTED_DAYS =
	"Every figure counts the shown accounts up to the last day they all cover, so a bank that updates late doesn't look like days without spending. scope names the accounts counted and the ones that end the count early. A period no data has come in for has null totals, because they are unknown.";

const SPENDING_RULES =
	'Spending and income leave out own transfers, currency exchanges, and transactions left out of totals or on hidden accounts. Refunds reduce spending.';

export function createToolServer(reader: ToolReader, timeZone: string, now: () => Date = () => new Date()): McpServer {
	const server = new McpServer(
		{name: 'wisp', version: '0.1.0'},
		{
			instructions: `Combined money figures are in the response's baseCurrency, the owner's main currency. When baseCurrency is null, the owner has no main currency yet or amounts are still being converted into a new one. Do not present those figures as totals. Amounts with their own currency field are always in that currency. ${BANK_DATA_NOTICE}`,
		},
	);
	const annotations = {readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true};
	const read = async (operation: () => Promise<unknown>): Promise<CallToolResult> => {
		try {
			return {content: [{type: 'text', text: wrapBankData(JSON.stringify(await operation()))}]};
		} catch (error) {
			const readError = error instanceof ToolReadError ? error : new ToolReadError();
			if (readError !== error) logger.error(`MCP tool read failed unexpectedly: ${safeErrorStack(error)}`);
			return {isError: true, content: [{type: 'text', text: readError.message}]};
		}
	};
	const dataTool = <Input extends z.ZodObject>(
		name: string,
		description: string,
		inputSchema: Input,
		run: (input: z.output<Input>) => Promise<unknown>,
	) =>
		server.registerTool(name, {description: `${description} ${BANK_DATA_NOTICE}`, inputSchema, annotations}, ((
			input: z.output<Input>,
		) => read(() => run(input))) as ToolCallback<Input>);
	const today = () => dateInTimeZone(now(), timeZone);
	const asOfDefault = `asOf defaults to today in the owner's time zone, ${timeZone}.`;
	const asOfInput = z.iso.date().optional();
	const periodInput = {
		interval: z.enum(CASH_FLOW_INTERVALS),
		from: z.iso.date(),
		to: z.iso.date(),
		asOf: asOfInput,
	};
	const merchantId = z.string().regex(new RegExp(MERCHANT_GROUP_ID_PATTERN));
	dataTool(
		'list_recurring',
		`Read recurring bills and income, each list with its monthly and yearly total. Both count a payment that varies at its usual amount, and thisMonth has what was paid this month. unconvertedCount is the number of recurring payments left out of both totals because one of their payments isn't converted into the main currency yet. cancellation is set for a bill the owner says they cancelled, which counts as ended. Its paidSince lists the payments still taken after that day. ${asOfDefault}`,
		z.strictObject({asOf: asOfInput}),
		({asOf}) => reader.listRecurring({asOf: asOf ?? today()}),
	);
	dataTool(
		'recurring_summary',
		`Read the monthly totals of recurring bills and income, which count a payment that varies at its usual amount. expenseUnconvertedCount and incomeUnconvertedCount are the number of recurring payments left out of those monthly totals because one of their payments isn't converted into the main currency yet. upcoming lists up to three upcoming or late payments, soonest first. flagged lists the bills that are late or higher than usual. ${asOfDefault}`,
		z.strictObject({asOf: asOfInput}),
		({asOf}) => reader.recurringSummary({asOf: asOf ?? today()}),
	);
	dataTool(
		'month_summary',
		`Read one month's spending and income, counted up to through, which is the month's end or the last day the shown accounts all cover. It is compared with the owner's usual, which is the average of up to six complete months before it. Until the month has ended and its data is complete, those months count up to the same day. The usual is empty with fewer than two complete months. When through is null, no data has come in for the month. ${COUNTED_DAYS} ${asOfDefault}`,
		z.strictObject({month: z.string().regex(/^(19|20)\d{2}-(0[1-9]|1[0-2])$/), asOf: asOfInput}),
		({month, asOf}) => reader.monthSummary({month, asOf: asOf ?? today()}),
	);
	for (const [name, operation, summary] of [
		[
			'cash_flow',
			'cashFlow',
			`Read spending, income and what was left over per week, month, quarter or year. Each period ends on its last day or the last day counted, and complete means it is counted through its last day. covered is whole, part or none, after how much of each period the owner's data covers. ${COUNTED_DAYS}`,
		],
		[
			'balance_trend',
			'balanceTrend',
			"Read the combined balance of the shown accounts, and each account's balance, at the end of each week, month, quarter or year. A period ends on its last day, or on the last day the shown accounts all cover when that is earlier, and is marked incomplete until it is counted through its last day. No period starts after that day. A null balance or total means it is not known for that day, never that it is zero.",
		],
	] as const)
		dataTool(
			name,
			`${summary} ${asOfDefault} ${rangeLimits(CASH_FLOW_INTERVALS)}`,
			z.strictObject(periodInput),
			({interval, from, to, asOf}) => reader[operation]({interval, from, to, asOf: asOf ?? today()}),
		);
	server.registerTool(
		'list_categories',
		{
			description: 'List the category values and their descriptions, including the UNCATEGORIZED filter.',
			inputSchema: z.strictObject({}),
			annotations,
		},
		() => ({
			content: [
				{
					type: 'text',
					text: JSON.stringify([
						...BANK_TRANSACTION_OWNER_CATEGORY_DEFINITIONS,
						BANK_TRANSACTION_UNCATEGORIZED_DEFINITION,
					]),
				},
			],
		}),
	);
	dataTool(
		'search_transactions',
		'Search one page of transactions. page is zero-based. Use transaction_totals with the same filters for sums across all matches; never sum a page as a full total.',
		z.strictObject({
			filters: filtersSchema.optional(),
			sort: sortSchema.optional(),
			page: z.int().min(0).default(0),
			pageSize: z
				.union(BANK_TRANSACTION_PAGE_SIZE_OPTIONS.map((size) => z.literal(size)))
				.default(DEFAULT_PAGE_SIZE),
		}),
		({filters, sort, page, pageSize}) => reader.searchTransactions({filters, sort, page, pageSize}),
	);
	dataTool(
		'transaction_totals',
		`Read exact spending, income and what was left over, as decimal strings, across all matching transactions, not a sum of one page. Totals are in the main currency. count is the number of matches. excluded.missingBaseAmount counts the matches that would count in these totals but have no amount in the main currency yet, so they are left out. ${SPENDING_RULES}`,
		z.strictObject({filters: filtersSchema.optional()}),
		({filters}) => reader.transactionTotals({filters}),
	);
	dataTool(
		'get_transaction',
		"Read one of the owner's transactions by its UUIDv4 id.",
		z.strictObject({id: z.uuidv4()}),
		({id}) => reader.getTransaction(id),
	);
	dataTool(
		'review_counts',
		'Read counts of uncategorized transactions and of those still waiting for a category.',
		z.strictObject({}),
		() => reader.reviewCounts(),
	);
	dataTool(
		'spending_breakdown',
		`With by: category, read spending per category, net of refunds. With by: source, read income per source. Both work per week, month, quarter or year, and each period's total equals cash_flow's. ${COUNTED_DAYS} With by: allCategories, count every transaction by its category in either direction, as the transaction list's category filter does. That count takes every account, hidden ones too, up to to, and has no scope. ${asOfDefault} ${rangeLimits(CASH_FLOW_INTERVALS)}`,
		z.strictObject({
			interval: z.enum(CASH_FLOW_INTERVALS),
			by: z.enum(BREAKDOWN_DIMENSIONS),
			from: z.iso.date(),
			to: z.iso.date(),
			asOf: asOfInput,
		}),
		({interval, by, from, to, asOf}) => reader.spendingBreakdown({interval, by, from, to, asOf: asOf ?? today()}),
	);
	dataTool(
		'list_merchants',
		`List merchants with all-time spent, received and count, most spent first. A merchant is anyone the owner pays or is paid by, such as a brand or a person. The names it goes by on statements make one merchant. limit sets the page size, at most ${MERCHANT_LIST_MAX_LIMIT} and ${MERCHANT_LIST_DEFAULT_LIMIT} by default. offset is the number of merchants to skip, so the next page starts at offset plus limit. total is the number of merchants that match. Use it to find merchant ids by name.`,
		z.strictObject({
			search: searchText(MERCHANT_SEARCH_MAX_LENGTH).optional(),
			offset: z.int().min(0).optional(),
			limit: z.int().min(1).max(MERCHANT_LIST_MAX_LIMIT).optional(),
		}),
		({search, offset, limit}) => reader.listMerchants({search, offset, limit}),
	);
	dataTool(
		'merchant_ranking',
		`Read the top merchants by net spending in the week, month, quarter or year that contains period, counted up to through, which is the period's end or the last day the shown accounts all cover. Each is compared with its usual, which averages up to six complete weeks, six complete months, four complete quarters or three complete years before it. Each is also compared with the period just before and, for a month or quarter, with the same one a year earlier. Until the period has ended and its data is complete, the earlier ones count as many days, or for a year up to the same date. usual is null with fewer than two complete periods, and the others when that period isn't complete. mainCategory is the category most of the merchant's spending in the period went to or, without categorized spending, the one most of the money received from it is in. isNew means nothing was paid to it before the period. When through is null, no data has come in for the period, so an empty list does not mean nothing was spent. ${COUNTED_DAYS} ${SPENDING_RULES} ${asOfDefault}`,
		z.strictObject({
			interval: z.enum(CASH_FLOW_INTERVALS),
			period: z.iso.date(),
			asOf: asOfInput,
			limit: z.int().min(1).max(MAX_RANKED_MERCHANTS).optional(),
		}),
		({interval, period, asOf, limit}) => reader.merchantRanking({interval, period, asOf: asOf ?? today(), limit}),
	);
	dataTool(
		'get_merchant',
		"Read one merchant's all-time figures: what was paid and refunded, the average payment, and the first and last dates. count is the number of transactions with the merchant. These figures leave some of them out. excluded.leftOutOrHidden is the number left out of totals or on a hidden account. excluded.missingBaseAmount is the number with no amount in the main currency yet. variants lists the names the merchant goes by on statements. For each name, counted is the number of transactions these figures include. Pass an id from list_merchants, merchant_ranking or a transaction's merchantGroupId.",
		z.strictObject({id: merchantId}),
		({id}) => reader.getMerchant(id),
	);
	dataTool(
		'merchant_periods',
		`Read how much the owner spent at and received from one merchant per week, month, quarter or year. The id comes from list_merchants, merchant_ranking or a transaction's merchantGroupId. ${COUNTED_DAYS} ${SPENDING_RULES} ${asOfDefault} ${rangeLimits(CASH_FLOW_INTERVALS)}`,
		z.strictObject({id: merchantId, ...periodInput}),
		({id, interval, from, to, asOf}) => reader.merchantPeriods(id, {interval, from, to, asOf: asOf ?? today()}),
	);
	dataTool(
		'list_accounts',
		'List bank connections, accounts, balances, the main currency and when each connection last synced.',
		z.strictObject({}),
		() => reader.listAccounts(),
	);
	return server;
}
