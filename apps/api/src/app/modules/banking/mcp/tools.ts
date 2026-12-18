import {McpServer} from '@modelcontextprotocol/sdk/server/mcp.js';
import type {CallToolResult} from '@modelcontextprotocol/sdk/types.js';
import {Logger} from '@nestjs/common';
import {
	BANK_TRANSACTION_OWNER_CATEGORY_DEFINITIONS,
	BANK_TRANSACTION_UNCATEGORIZED_DEFINITION,
	BREAKDOWN_DIMENSIONS,
	BREAKDOWN_INTERVALS,
	type BankBalanceTrend,
	type BankConnection,
	type BankTransaction,
	type BankTransactionBreakdown,
	type BankTransactionBreakdownQuery,
	type BankTransactionCashFlow,
	type BankTransactionCashFlowQuery,
	type BankTransactionReviewCounts,
	type BankTransactionSummary,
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
	type MerchantGroupPeriods,
	type MerchantGroupsQuery,
	type MerchantGroupsResponse,
	type MerchantRanking,
	type MerchantRankingQuery,
	type RecurringSeriesLists,
	type RecurringSeriesQuery,
	type RecurringSummary,
} from '@wisp/contracts';
import validator from 'validator';
import {z} from 'zod';

import {dateInTimeZone} from '@core/time/app-time-zone';

import {safeErrorStack} from '../bank-sync-failure';
import {BANK_DATA_NOTICE, wrapBankData} from './bank-data';
import {ToolReadError} from './errors';
import {filtersSchema, sortSchema} from './inputs';

export type PeriodInput = BankTransactionCashFlowQuery;

export type TransactionFilters = z.infer<typeof filtersSchema>;
export type TransactionSort = z.infer<typeof sortSchema>;

/** Operations return the public REST response shape, never persistence entities. */
export interface ToolReader {
	listAccounts(): Promise<BankConnection[]>;
	listRecurring(input: RecurringSeriesQuery): Promise<RecurringSeriesLists>;
	recurringSummary(input: RecurringSeriesQuery): Promise<RecurringSummary>;
	monthSummary(input: BankTransactionSummaryQuery): Promise<BankTransactionSummary>;
	cashFlow(input: PeriodInput): Promise<BankTransactionCashFlow>;
	balanceTrend(input: PeriodInput): Promise<BankBalanceTrend>;
	searchTransactions(input: {
		filters?: TransactionFilters;
		sort?: TransactionSort;
		page: number;
		pageSize: number;
	}): Promise<BankTransactionsResponse>;
	transactionTotals(input: {filters?: TransactionFilters}): Promise<BankTransactionTotals>;
	getTransaction(id: string): Promise<BankTransaction>;
	reviewCounts(): Promise<BankTransactionReviewCounts>;
	spendingBreakdown(input: BankTransactionBreakdownQuery): Promise<BankTransactionBreakdown>;
	listMerchants(input: MerchantGroupsQuery): Promise<MerchantGroupsResponse>;
	merchantRanking(input: MerchantRankingQuery): Promise<MerchantRanking>;
	getMerchant(id: string): Promise<MerchantGroup>;
	merchantPeriods(id: string, input: PeriodInput): Promise<MerchantGroupPeriods>;
}

const logger = new Logger('McpTools');
/** Merchants an assistant can read at once: each takes room in its context. */
const MAX_RANKED_MERCHANTS = 200;

const rangeLimits = (intervals: readonly (keyof typeof MAX_RANGE_PERIODS)[]) => {
	const limits = intervals.map((interval) => `${MAX_RANGE_PERIODS[interval]} ${interval}s`);
	const last = limits.pop();
	return `A range covers at most ${limits.join(', ')} or ${last}, and to must be on or before asOf.`;
};

/** What spending and income count, as `SQL_COUNTED_IN_TOTALS` and `SQL_SPENDING` define them. */
const SPENDING_RULES =
	'Spending and income leave out own transfers, currency exchanges, and transactions left out of totals or on hidden accounts. Refunds reduce spending.';

/**
 * The tools for one owner; an omitted `asOf` is today in `timeZone`, the owner's IANA time zone, at each call.
 */
export function createToolServer(reader: ToolReader, timeZone: string, now: () => Date = () => new Date()): McpServer {
	const server = new McpServer(
		{name: 'wisp', version: '0.1.0'},
		{
			instructions: `Combined money figures are in the response's baseCurrency, the owner's main currency. When baseCurrency is null, the owner has no main currency yet or Wisp is still converting amounts into a new one. Do not present those figures as totals. Amounts with their own currency field are always in that currency. ${BANK_DATA_NOTICE}`,
		},
	);
	const annotations = {readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true};
	const read = async (operation: () => Promise<unknown>): Promise<CallToolResult> => {
		try {
			return {content: [{type: 'text', text: wrapBankData(JSON.stringify(await operation()))}]};
		} catch (error) {
			// Like REST's exception filter, log unexpected failures; name and stack frames only, never the message.
			if (!(error instanceof ToolReadError))
				logger.error(`MCP tool read failed unexpectedly: ${safeErrorStack(error)}`);
			return {
				isError: true,
				content: [
					{
						type: 'text',
						text: error instanceof ToolReadError ? error.message : new ToolReadError(500).message,
					},
				],
			};
		}
	};
	const today = () => dateInTimeZone(now(), timeZone);
	const asOfDefault = `asOf defaults to today in the owner's time zone, ${timeZone}.`;
	server.registerTool(
		'list_recurring',
		{
			description: `Read recurring bills and income, each list with its monthly total. unconvertedCount is the number of recurring payments left out of monthlyTotal because one of their payments isn't converted into the main currency yet. ${asOfDefault} ${BANK_DATA_NOTICE}`,
			inputSchema: z.strictObject({asOf: z.iso.date().optional()}),
			annotations,
		},
		async ({asOf}) => read(() => reader.listRecurring({asOf: asOf ?? today()})),
	);
	server.registerTool(
		'recurring_summary',
		{
			description: `Read the monthly totals of recurring bills and income. expenseUnconvertedCount and incomeUnconvertedCount are the number of recurring payments left out of those monthly totals because one of their payments isn't converted into the main currency yet. upcoming lists up to three upcoming or overdue payments, soonest first. flagged lists the bills that are late or higher than usual. ${asOfDefault} ${BANK_DATA_NOTICE}`,
			inputSchema: z.strictObject({asOf: z.iso.date().optional()}),
			annotations,
		},
		async ({asOf}) => read(() => reader.recurringSummary({asOf: asOf ?? today()})),
	);
	server.registerTool(
		'month_summary',
		{
			description: `Read one month's spending and income, counted up to through, which is the last day the owner's data covers or the month's end. It is compared with the owner's usual, which is the average of up to six complete months before it. Until the month has ended and its data is complete, those months count up to the same day. The usual is empty with fewer than two complete months. When through is null, no data has come in for the month, so its zeros do not mean nothing was spent. ${asOfDefault} ${BANK_DATA_NOTICE}`,
			inputSchema: z.strictObject({
				month: z.string().regex(/^(19|20)\d{2}-(0[1-9]|1[0-2])$/),
				asOf: z.iso.date().optional(),
			}),
			annotations,
		},
		async ({month, asOf}) => read(() => reader.monthSummary({month, asOf: asOf ?? today()})),
	);
	for (const [name, operation, summary] of [
		[
			'cash_flow',
			'cashFlow',
			"Read spending, income and what was left over per week, month, quarter or year. covered is whole, part or none, after how much of each period the owner's data covers. With none, zeros do not mean nothing was spent.",
		],
		[
			'balance_trend',
			'balanceTrend',
			"Read the combined balance of the shown accounts, and each account's balance, at the end of each week, month, quarter or year. A period still running ends on to and is marked incomplete.",
		],
	] as const) {
		server.registerTool(
			name,
			{
				description: `${summary} ${asOfDefault} ${rangeLimits(CASH_FLOW_INTERVALS)} ${BANK_DATA_NOTICE}`,
				inputSchema: z.strictObject({
					interval: z.enum(CASH_FLOW_INTERVALS),
					from: z.iso.date(),
					to: z.iso.date(),
					asOf: z.iso.date().optional(),
				}),
				annotations,
			},
			async ({interval, from, to, asOf}) =>
				read(() => reader[operation]({interval, from, to, asOf: asOf ?? today()})),
		);
	}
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
	server.registerTool(
		'search_transactions',
		{
			description: `Search one page of transactions. page is zero-based. Use transaction_totals with the same filters for sums across all matches; never sum a page as a full total. ${BANK_DATA_NOTICE}`,
			inputSchema: z.strictObject({
				filters: filtersSchema.optional(),
				sort: sortSchema.optional(),
				page: z.int().min(0).default(0),
				pageSize: z
					.union([
						z.literal(5),
						z.literal(10),
						z.literal(20),
						z.literal(30),
						z.literal(40),
						z.literal(50),
						z.literal(100),
					])
					.default(10),
			}),
			annotations,
		},
		async ({filters, sort, page, pageSize}) =>
			read(() => reader.searchTransactions({filters, sort, page, pageSize})),
	);
	server.registerTool(
		'transaction_totals',
		{
			description: `Read exact spending, income and what was left over, as decimal strings, across all matching transactions, not a sum of one page. Totals are in the main currency. count is the number of matches. excluded.missingBaseAmount counts the matches that would count in these totals but have no amount in the main currency yet, so they are left out. ${SPENDING_RULES} ${BANK_DATA_NOTICE}`,
			inputSchema: z.strictObject({filters: filtersSchema.optional()}),
			annotations,
		},
		async ({filters}) => read(() => reader.transactionTotals({filters})),
	);
	server.registerTool(
		'get_transaction',
		{
			description: `Read one of the owner's transactions by its UUIDv4 id. ${BANK_DATA_NOTICE}`,
			inputSchema: z.strictObject({id: z.uuidv4()}),
			annotations,
		},
		async ({id}) => read(() => reader.getTransaction(id)),
	);
	server.registerTool(
		'review_counts',
		{
			description: `Read counts of uncategorized transactions and of those still waiting for a category. ${BANK_DATA_NOTICE}`,
			inputSchema: z.strictObject({}),
			annotations,
		},
		async () => read(() => reader.reviewCounts()),
	);
	server.registerTool(
		'spending_breakdown',
		{
			description: `With by: category, read spending per category, net of refunds. With by: source, read income per source. Both work per week, month, quarter or year, and each period's total equals cash_flow's. With by: allCategories, count every transaction by its category in either direction. ${asOfDefault} ${rangeLimits(BREAKDOWN_INTERVALS)} ${BANK_DATA_NOTICE}`,
			inputSchema: z.strictObject({
				interval: z.enum(BREAKDOWN_INTERVALS),
				by: z.enum(BREAKDOWN_DIMENSIONS),
				from: z.iso.date(),
				to: z.iso.date(),
				asOf: z.iso.date().optional(),
			}),
			annotations,
		},
		async ({interval, by, from, to, asOf}) =>
			read(() => reader.spendingBreakdown({interval, by, from, to, asOf: asOf ?? today()})),
	);
	server.registerTool(
		'list_merchants',
		{
			description: `List merchants with all-time spent, received and count, most spent first. A merchant is anyone the owner pays or is paid by, such as a brand or a person. The names it goes by on statements make one merchant. limit sets the page size, at most ${MERCHANT_LIST_MAX_LIMIT} and ${MERCHANT_LIST_DEFAULT_LIMIT} by default. offset is the number of merchants to skip, so the next page starts at offset plus limit. total is the number of merchants that match. Use it to find merchant ids by name. ${BANK_DATA_NOTICE}`,
			inputSchema: z.strictObject({
				search: z
					.string()
					.refine(
						(value) => validator.isLength(value, {max: MERCHANT_SEARCH_MAX_LENGTH}),
						`Search must contain at most ${MERCHANT_SEARCH_MAX_LENGTH} characters.`,
					)
					.optional(),
				offset: z.int().min(0).optional(),
				limit: z.int().min(1).max(MERCHANT_LIST_MAX_LIMIT).optional(),
			}),
			annotations,
		},
		async ({search, offset, limit}) => read(() => reader.listMerchants({search, offset, limit})),
	);
	server.registerTool(
		'merchant_ranking',
		{
			description: `Read the top merchants by net spending in the week, month, quarter or year that contains period, counted up to through, which is the last day the owner's data covers or the period's end. Each is compared with its usual, which averages up to six complete weeks, six complete months, four complete quarters or three complete years before it. Each is also compared with the period just before and, for a month or quarter, with the same one a year earlier. Until the period has ended and its data is complete, the earlier ones count as many days, or for a year up to the same date. usual is null with fewer than two complete periods, and the others when that period isn't complete. mainCategory is the category most of the merchant's spending in the period went to. isNew means nothing was paid to it before the period. When through is null, no data has come in for the period, so an empty list does not mean nothing was spent. ${SPENDING_RULES} ${asOfDefault} ${BANK_DATA_NOTICE}`,
			inputSchema: z.strictObject({
				interval: z.enum(CASH_FLOW_INTERVALS),
				period: z.iso.date(),
				asOf: z.iso.date().optional(),
				limit: z.int().min(1).max(MAX_RANKED_MERCHANTS).optional(),
			}),
			annotations,
		},
		async ({interval, period, asOf, limit}) =>
			read(() => reader.merchantRanking({interval, period, asOf: asOf ?? today(), limit})),
	);
	const merchantId = z.string().regex(new RegExp(MERCHANT_GROUP_ID_PATTERN));
	server.registerTool(
		'get_merchant',
		{
			description: `Read one merchant's all-time figures: what was paid and refunded, the average payment, and the first and last dates. variants lists the names the merchant goes by on statements. Pass an id from list_merchants, merchant_ranking or a transaction's merchantGroupId. ${BANK_DATA_NOTICE}`,
			inputSchema: z.strictObject({id: merchantId}),
			annotations,
		},
		async ({id}) => read(() => reader.getMerchant(id)),
	);
	server.registerTool(
		'merchant_periods',
		{
			description: `Read how much the owner spent at and received from one merchant per week, month, quarter or year. The id comes from list_merchants, merchant_ranking or a transaction's merchantGroupId. ${SPENDING_RULES} ${asOfDefault} ${rangeLimits(CASH_FLOW_INTERVALS)} ${BANK_DATA_NOTICE}`,
			inputSchema: z.strictObject({
				id: merchantId,
				interval: z.enum(CASH_FLOW_INTERVALS),
				from: z.iso.date(),
				to: z.iso.date(),
				asOf: z.iso.date().optional(),
			}),
			annotations,
		},
		async ({id, interval, from, to, asOf}) =>
			read(() => reader.merchantPeriods(id, {interval, from, to, asOf: asOf ?? today()})),
	);
	server.registerTool(
		'list_accounts',
		{
			description: `List bank connections, accounts, balances, the main currency and when each connection last synced. ${BANK_DATA_NOTICE}`,
			inputSchema: z.strictObject({}),
			annotations,
		},
		async () => read(() => reader.listAccounts()),
	);
	return server;
}
