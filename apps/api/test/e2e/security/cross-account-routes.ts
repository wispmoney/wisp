import {camt053} from '../../fixtures/statement-file.fixture';

/** What the cross-account suite knows of each seeded owner: the ids another owner tries, and its own sign-in. */
export type SeededOwner = {
	accountId: string;
	email: string;
	password: string;
	sessionId: string;
	pushEndpoint: string;
	tokenId: string;
	connectionId: string;
	bankAccountId: string;
	fileConnectionId: string;
	fileBankAccountId: string;
	transactionId: string;
	importId: string;
	doubtfulRowId: string;
	neverSentRowId: string;
	layoutId: string;
	proposalId: string;
	merchantGroupId: string;
	seriesKey: string;
	tagId: string;
	undoId: string;
	joinUndoId: string;
	exportId: string;
	/** `/merchant-logos/<logo id>/<version>`. */
	logoPath: string;
};

export type CrossAccountRequest = {
	/** The URL, query included. */
	path: string;
	/** A JSON body. */
	body?: object;
	/** Multipart fields, sent with `file` as `files`. */
	fields?: Record<string, string>;
	file?: Buffer;
	/** Sent with the caller's personal access token instead of its session. */
	bearer?: boolean;
};

/**
 * One request the other owner (`b`) makes against the owner's (`a`) data. `route` is the registered route,
 * `<method> <path template>`; `status` is the exact answer. Every call is also checked for the owner's data in the
 * reply, and the owner's rows are compared before and after all calls.
 */
export type CrossAccountCall = {
	route: string;
	request: (a: SeededOwner, b: SeededOwner) => CrossAccountRequest;
	status: number;
};

const AS_OF = 'asOf=2026-10-18';
const OWNER_ROW_TOOL_ARGUMENTS = {
	get_transaction: (a: SeededOwner) => ({id: a.transactionId}),
	get_merchant: (a: SeededOwner) => ({id: a.merchantGroupId}),
	merchant_periods: (a: SeededOwner) => ({
		id: a.merchantGroupId,
		interval: 'month',
		from: '2026-01-01',
		to: '2026-10-18',
	}),
};
const RANGE = `from=2026-01-01&to=2026-10-18&${AS_OF}`;
const reportScope = (a: SeededOwner) =>
	`scope[countThrough]=commonCoveredDay&scope[bankAccountIds][]=${a.bankAccountId}`;
/** A browser's Web Push keys, as the push tests send them. */
export const PUSH_KEYS = {
	p256dh: 'BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM',
	auth: 'tBHItJI5svbpez7KI4CCXg',
};
const UNKNOWN_ID = '00000000-0000-4000-8000-000000000000';

/**
 * Every route the API registers, in the order the suite calls them. A new route needs an entry here: the suite fails
 * on a registered route without one. Calls that end the caller's session or account come last.
 */
export const CROSS_ACCOUNT_CALLS: CrossAccountCall[] = [
	{route: 'get /health', request: () => ({path: '/health'}), status: 200},
	{route: 'get /support-banner', request: () => ({path: '/support-banner'}), status: 200},
	{route: 'get /error-tracking', request: () => ({path: '/error-tracking'}), status: 200},
	{route: 'get /accounts/me', request: () => ({path: '/accounts/me'}), status: 200},
	{route: 'get /accounts/me/ai-allowance', request: () => ({path: '/accounts/me/ai-allowance'}), status: 200},
	{
		route: 'patch /accounts/me',
		request: () => ({path: '/accounts/me', body: {timeZone: 'Europe/Amsterdam'}}),
		status: 200,
	},

	// Sessions and tokens
	{route: 'get /auth/sessions', request: () => ({path: '/auth/sessions'}), status: 200},
	{
		route: 'delete /auth/sessions/:sessionId',
		request: (a) => ({path: `/auth/sessions/${a.sessionId}`}),
		status: 404,
	},
	{route: 'get /personal-access-tokens', request: () => ({path: '/personal-access-tokens'}), status: 200},
	{
		route: 'post /personal-access-tokens',
		request: (_a, b) => ({
			path: '/personal-access-tokens',
			body: {name: 'Example second client', password: b.password},
		}),
		status: 201,
	},
	{
		route: 'delete /personal-access-tokens/:id',
		request: (a) => ({path: `/personal-access-tokens/${a.tokenId}`}),
		status: 404,
	},

	// The hosted MCP endpoint, with the caller's token, asking for the owner's rows by id.
	...(['get_transaction', 'get_merchant', 'merchant_periods'] as const).map((tool): CrossAccountCall => ({
		route: 'post /mcp',
		request: (a) => ({
			path: '/mcp',
			bearer: true,
			body: {
				jsonrpc: '2.0',
				id: 1,
				method: 'tools/call',
				params: {
					name: tool,
					arguments: OWNER_ROW_TOOL_ARGUMENTS[tool](a),
				},
			},
		}),
		status: 200,
	})),
	{route: 'get /mcp', request: () => ({path: '/mcp', bearer: true}), status: 405},
	{route: 'delete /mcp', request: () => ({path: '/mcp', bearer: true}), status: 405},

	// Email and password
	{
		route: 'post /auth/change-email/request',
		request: (a, b) => ({
			path: '/auth/change-email/request',
			body: {newEmail: a.email, currentPassword: b.password},
		}),
		status: 200,
	},
	{route: 'get /auth/change-email', request: () => ({path: '/auth/change-email'}), status: 200},
	{route: 'delete /auth/change-email', request: () => ({path: '/auth/change-email'}), status: 204},
	{
		route: 'post /auth/change-email/verify',
		request: (a) => ({path: '/auth/change-email/verify', body: {token: UNKNOWN_ID, email: a.email}}),
		status: 400,
	},
	{
		route: 'post /auth/change-password',
		request: (_a, b) => ({
			path: '/auth/change-password',
			body: {currentPassword: b.password, newPassword: b.password},
		}),
		status: 200,
	},

	// Two-factor authentication, on the caller's own account.
	{
		route: 'post /auth/two-factor/setup',
		request: (_a, b) => ({path: '/auth/two-factor/setup', body: {password: b.password}}),
		status: 201,
	},
	{
		route: 'post /auth/two-factor/enable',
		request: () => ({path: '/auth/two-factor/enable', body: {code: '000000'}}),
		status: 400,
	},
	{
		route: 'post /auth/two-factor/disable',
		request: (_a, b) => ({path: '/auth/two-factor/disable', body: {password: b.password}}),
		status: 200,
	},

	// Operator pages refuse every other account
	{route: 'get /operator/stats', request: () => ({path: '/operator/stats'}), status: 403},
	{route: 'get /operator/web-vitals', request: () => ({path: '/operator/web-vitals'}), status: 403},
	{route: 'get /operator/ai-spend', request: () => ({path: '/operator/ai-spend'}), status: 403},
	{route: 'get /operator/banks', request: () => ({path: '/operator/banks'}), status: 403},
	{route: 'get /operator/settings', request: () => ({path: '/operator/settings'}), status: 403},
	{
		route: 'patch /operator/settings',
		request: () => ({path: '/operator/settings', body: {supportBanner: 'Example takeover', signUpDailyLimit: 0}}),
		status: 403,
	},
	{
		route: 'put /operator/not-counted',
		request: (a) => ({path: '/operator/not-counted', body: {email: a.email, notCounted: true}}),
		status: 403,
	},
	{route: 'get /operator/changes', request: () => ({path: '/operator/changes'}), status: 403},

	// Speed samples belong to no account
	{
		route: 'post /web-vitals',
		request: () => ({path: '/web-vitals', body: {route: '/transactions', samples: [{metric: 'LCP', value: 900}]}}),
		status: 204,
	},

	// Bank connections and accounts
	{route: 'get /bank-connections', request: () => ({path: '/bank-connections'}), status: 200},
	{
		route: 'get /bank-connections/coverage',
		request: () => ({path: `/bank-connections/coverage?${AS_OF}`}),
		status: 200,
	},
	{route: 'get /bank-connections/aspsps', request: () => ({path: '/bank-connections/aspsps'}), status: 200},
	{
		route: 'get /bank-connections/aspsps/logos/:country/:name',
		request: () => ({path: '/bank-connections/aspsps/logos/NL/Example%20Bank'}),
		status: 404,
	},
	{
		route: 'get /bank-connections/aspsps/logos/:country/:name/:algorithm/:hash',
		request: () => ({path: `/bank-connections/aspsps/logos/NL/Example%20Bank/colour-v2/${'a'.repeat(64)}`}),
		status: 404,
	},
	{
		route: 'post /bank-connections/authorize',
		request: () => ({path: '/bank-connections/authorize', body: {aspspName: 'Example Bank', aspspCountry: 'NL'}}),
		status: 201,
	},
	{
		route: 'get /bank-connections/callback',
		request: () => ({path: `/bank-connections/callback?state=${'c'.repeat(64)}&code=example-code`}),
		status: 302,
	},
	{
		route: 'get /bank-connections/:connectionId/transactions',
		request: (a) => ({path: `/bank-connections/${a.connectionId}/transactions`}),
		status: 404,
	},
	{
		route: 'post /bank-connections/:connectionId/refresh',
		request: (a) => ({path: `/bank-connections/${a.connectionId}/refresh`}),
		status: 404,
	},
	{
		route: 'put /bank-connections/:connectionId/accounts/:accountId/balance',
		request: (a) => ({
			path: `/bank-connections/${a.fileConnectionId}/accounts/${a.fileBankAccountId}/balance`,
			body: {amount: '1.00'},
		}),
		status: 404,
	},
	{
		route: 'patch /bank-connections/:connectionId/accounts/:accountId',
		request: (a) => ({
			path: `/bank-connections/${a.connectionId}/accounts/${a.bankAccountId}`,
			body: {alias: 'Example alias', isHidden: true},
		}),
		status: 404,
	},
	{
		route: 'get /bank-connections/join-candidates',
		request: () => ({path: '/bank-connections/join-candidates'}),
		status: 200,
	},
	{
		route: 'post /bank-connections/join',
		request: (a) => ({
			path: '/bank-connections/join',
			body: {join: [{importedAccountId: a.fileBankAccountId, syncedAccountId: a.bankAccountId}], keepApart: []},
		}),
		status: 404,
	},
	{
		route: 'post /bank-connections/join',
		request: (a, b) => ({
			path: '/bank-connections/join',
			body: {join: [], keepApart: [{importedAccountId: b.fileBankAccountId, syncedAccountId: a.bankAccountId}]},
		}),
		status: 404,
	},
	{
		route: 'post /bank-connections/join',
		request: (a, b) => ({
			path: '/bank-connections/join',
			body: {join: [{importedAccountId: a.fileBankAccountId, syncedAccountId: b.bankAccountId}], keepApart: []},
		}),
		status: 404,
	},
	{
		route: 'post /bank-connections/join/undo/:undoId',
		request: (a) => ({path: `/bank-connections/join/undo/${a.joinUndoId}`}),
		status: 404,
	},
	{
		route: 'delete /bank-connections/:connectionId/accounts/:accountId',
		request: (a) => ({
			path: `/bank-connections/${a.fileConnectionId}/accounts/${a.fileBankAccountId}`,
			body: {confirmation: 'DELETE'},
		}),
		status: 404,
	},
	{
		route: 'delete /bank-connections/:connectionId',
		request: (a) => ({path: `/bank-connections/${a.connectionId}`, body: {confirmation: 'DELETE'}}),
		status: 404,
	},

	// Transactions
	{route: 'get /bank-transactions', request: () => ({path: '/bank-transactions'}), status: 200},
	{
		route: 'get /bank-transactions',
		request: (a) => ({path: `/bank-transactions?${AS_OF}&${reportScope(a)}`}),
		status: 404,
	},
	{
		route: 'get /bank-transactions/summary',
		request: (a) => ({path: `/bank-transactions/summary?month=2026-10&${AS_OF}&${reportScope(a)}`}),
		status: 404,
	},
	{
		route: 'get /bank-transactions/spending-pace',
		request: (a) => ({path: `/bank-transactions/spending-pace?${AS_OF}&${reportScope(a)}`}),
		status: 404,
	},
	{
		route: 'get /bank-transactions/breakdown',
		request: (a) => ({
			path: `/bank-transactions/breakdown?interval=year&by=category&${RANGE}&${reportScope(a)}`,
		}),
		status: 404,
	},
	...(
		[
			['get /bank-transactions/cash-flow', `/bank-transactions/cash-flow?interval=month&${RANGE}`],
			['get /bank-transactions/balance-trend', `/bank-transactions/balance-trend?interval=month&${RANGE}`],
			[
				'get /bank-transactions/period-spending',
				`/bank-transactions/period-spending?interval=month&period=2026-10-01&${AS_OF}`,
			],
			['get /bank-transactions/stands-out', `/bank-transactions/stands-out?${AS_OF}`],
			[
				'get /bank-transactions/one-off-purchases',
				`/bank-transactions/one-off-purchases?interval=year&period=2026-10-01&${AS_OF}`,
			],
			['get /merchants/ranking', `/merchants/ranking?interval=month&period=2026-10-01&${AS_OF}`],
			['get /tags/spending', `/tags/spending?interval=month&period=2026-10-01&${AS_OF}`],
			['get /recurring-series', `/recurring-series?${AS_OF}`],
			['get /recurring-series/summary', `/recurring-series/summary?${AS_OF}`],
			['get /recurring-series/expected', `/recurring-series/expected?from=2026-10-18&to=2026-11-17&${AS_OF}`],
		] as const
	).map(([route, path]): CrossAccountCall => ({
		route,
		request: (a) => ({path: `${path}&${reportScope(a)}`}),
		status: 404,
	})),
	{route: 'get /bank-transactions/totals', request: () => ({path: '/bank-transactions/totals'}), status: 200},
	{route: 'get /bank-transactions/export', request: () => ({path: '/bank-transactions/export'}), status: 200},
	{
		route: 'get /bank-transactions/export',
		request: (a) => ({path: `/bank-transactions/export?filter[bankAccountIds][]=${a.bankAccountId}`}),
		status: 200,
	},
	{route: 'get /bank-transactions/day-totals', request: () => ({path: '/bank-transactions/day-totals'}), status: 200},
	{
		route: 'get /bank-transactions/summary',
		request: () => ({path: `/bank-transactions/summary?month=2026-10&${AS_OF}`}),
		status: 200,
	},
	{
		route: 'get /bank-transactions/period-spending',
		request: () => ({path: `/bank-transactions/period-spending?interval=month&period=2026-10-01&${AS_OF}`}),
		status: 200,
	},
	{
		route: 'get /bank-transactions/spending-pace',
		request: () => ({path: `/bank-transactions/spending-pace?${AS_OF}`}),
		status: 200,
	},
	{
		route: 'get /bank-transactions/stands-out',
		request: () => ({path: `/bank-transactions/stands-out?${AS_OF}`}),
		status: 200,
	},
	{
		route: 'get /bank-transactions/one-off-purchases',
		request: () => ({path: `/bank-transactions/one-off-purchases?interval=year&period=2026-10-01&${AS_OF}`}),
		status: 200,
	},
	{
		route: 'get /bank-transactions/cash-flow',
		request: () => ({path: `/bank-transactions/cash-flow?interval=month&${RANGE}`}),
		status: 200,
	},
	{
		route: 'get /bank-transactions/balance-trend',
		request: () => ({path: `/bank-transactions/balance-trend?interval=month&${RANGE}`}),
		status: 200,
	},
	{
		route: 'get /bank-transactions/breakdown',
		request: () => ({path: `/bank-transactions/breakdown?interval=year&by=category&${RANGE}`}),
		status: 200,
	},
	{
		route: 'get /bank-transactions/review-counts',
		request: () => ({path: '/bank-transactions/review-counts'}),
		status: 200,
	},
	{route: 'get /bank-transactions/counts', request: () => ({path: '/bank-transactions/counts'}), status: 200},
	{
		route: 'get /bank-transactions/:id',
		request: (a) => ({path: `/bank-transactions/${a.transactionId}`}),
		status: 404,
	},
	{
		route: 'get /bank-transactions/:id/recurring',
		request: (a) => ({path: `/bank-transactions/${a.transactionId}/recurring?${AS_OF}`}),
		status: 404,
	},
	{
		route: 'get /bank-transactions/:id/category-impact',
		request: (a) => ({path: `/bank-transactions/${a.transactionId}/category-impact?category=TRAVEL`}),
		status: 404,
	},
	{
		route: 'patch /bank-transactions/:id/category',
		request: (a) => ({path: `/bank-transactions/${a.transactionId}/category`, body: {category: 'TRAVEL'}}),
		status: 404,
	},
	{
		route: 'patch /bank-transactions/:id/category',
		request: (a, b) => ({
			path: `/bank-transactions/${b.transactionId}/category`,
			body: {category: 'TRAVEL', applyToTransactionIds: [a.transactionId]},
		}),
		status: 200,
	},
	{
		route: 'patch /bank-transactions/:id/left-out-of-totals',
		request: (a) => ({
			path: `/bank-transactions/${a.transactionId}/left-out-of-totals`,
			body: {leftOutOfTotals: true},
		}),
		status: 404,
	},
	{
		route: 'patch /bank-transactions/:id/own-transfer',
		request: (a) => ({path: `/bank-transactions/${a.transactionId}/own-transfer`, body: {override: null}}),
		status: 404,
	},
	{
		route: 'post /bank-transactions/bulk-category/preview',
		request: (a) => ({
			path: '/bank-transactions/bulk-category/preview',
			body: {transactionIds: [a.transactionId], category: 'TRAVEL'},
		}),
		status: 404,
	},
	{
		route: 'patch /bank-transactions/bulk-category',
		request: (a) => ({
			path: '/bank-transactions/bulk-category',
			body: {transactionIds: [a.transactionId], category: 'TRAVEL', scope: 'SELECTED'},
		}),
		status: 404,
	},
	{
		route: 'patch /bank-transactions/bulk-left-out-of-totals',
		request: (a) => ({
			path: '/bank-transactions/bulk-left-out-of-totals',
			body: {transactionIds: [a.transactionId], leftOutOfTotals: true},
		}),
		status: 404,
	},
	{
		route: 'get /bank-transactions',
		request: (a) => ({path: `/bank-transactions?filter[tagIds][]=${a.tagId}`}),
		status: 200,
	},
	{
		route: 'patch /bank-transactions/:id/note',
		request: (a) => ({path: `/bank-transactions/${a.transactionId}/note`, body: {note: 'Example note'}}),
		status: 404,
	},
	{
		route: 'put /bank-transactions/:id/tags',
		request: (a, b) => ({path: `/bank-transactions/${a.transactionId}/tags`, body: {tagIds: [b.tagId]}}),
		status: 404,
	},
	{
		route: 'put /bank-transactions/:id/tags',
		request: (a, b) => ({path: `/bank-transactions/${b.transactionId}/tags`, body: {tagIds: [a.tagId]}}),
		status: 404,
	},
	{
		route: 'patch /bank-transactions/bulk-tag',
		request: (a, b) => ({
			path: '/bank-transactions/bulk-tag',
			body: {transactionIds: [a.transactionId], tagId: b.tagId},
		}),
		status: 404,
	},
	{
		route: 'patch /bank-transactions/bulk-tag',
		request: (a, b) => ({
			path: '/bank-transactions/bulk-tag',
			body: {transactionIds: [b.transactionId], tagId: a.tagId},
		}),
		status: 404,
	},
	{
		route: 'post /bank-transactions/undo/:undoId',
		request: (a) => ({path: `/bank-transactions/undo/${a.undoId}`}),
		status: 404,
	},

	// Your data
	{route: 'get /data-exports/latest', request: () => ({path: '/data-exports/latest'}), status: 200},
	{route: 'get /data-exports/:id/file', request: (a) => ({path: `/data-exports/${a.exportId}/file`}), status: 404},
	{
		route: 'post /data-exports',
		request: (_a, b) => ({path: '/data-exports', body: {password: b.password}}),
		status: 202,
	},

	// Tags
	{route: 'get /tags', request: () => ({path: '/tags'}), status: 200},
	{route: 'post /tags', request: () => ({path: '/tags', body: {name: 'Example second tag'}}), status: 201},
	{route: 'patch /tags/:id', request: (a) => ({path: `/tags/${a.tagId}`, body: {name: 'Example tag'}}), status: 404},
	{route: 'delete /tags/:id', request: (a) => ({path: `/tags/${a.tagId}`}), status: 404},
	{
		route: 'post /tags/:id/merge',
		request: (a, b) => ({path: `/tags/${a.tagId}/merge`, body: {intoTagId: b.tagId}}),
		status: 404,
	},
	{
		route: 'post /tags/:id/merge',
		request: (a, b) => ({path: `/tags/${b.tagId}/merge`, body: {intoTagId: a.tagId}}),
		status: 404,
	},
	{
		route: 'get /tags/spending',
		request: () => ({path: `/tags/spending?interval=month&period=2026-10-01&${AS_OF}`}),
		status: 200,
	},

	// Merchants and recurring payments
	{route: 'get /merchants', request: () => ({path: '/merchants'}), status: 200},
	{
		route: 'get /merchants/ranking',
		request: () => ({path: `/merchants/ranking?interval=month&period=2026-10-01&${AS_OF}`}),
		status: 200,
	},
	{route: 'get /merchants/:id', request: (a) => ({path: `/merchants/${a.merchantGroupId}`}), status: 404},
	{
		route: 'get /merchants/:id/periods',
		request: (a) => ({path: `/merchants/${a.merchantGroupId}/periods?interval=month&${RANGE}`}),
		status: 404,
	},
	{route: 'get /merchant-logos/:logoId/:version', request: (a) => ({path: a.logoPath}), status: 404},
	{
		route: 'get /merchant-logos/:logoId/:version/:algorithm',
		request: (a) => ({path: `${a.logoPath}/mask-v3`}),
		status: 404,
	},
	{route: 'get /recurring-series', request: () => ({path: `/recurring-series?${AS_OF}`}), status: 200},
	{
		route: 'get /recurring-series/summary',
		request: () => ({path: `/recurring-series/summary?${AS_OF}`}),
		status: 200,
	},
	{
		route: 'get /recurring-series/expected',
		request: () => ({path: `/recurring-series/expected?from=2026-10-18&to=2026-11-17&${AS_OF}`}),
		status: 200,
	},
	{
		route: 'get /recurring-series/changes',
		request: () => ({path: `/recurring-series/changes?month=2026-10&${AS_OF}`}),
		status: 200,
	},
	{
		route: 'patch /recurring-series/:key/hidden',
		request: (a) => ({path: `/recurring-series/${a.seriesKey}/hidden`, body: {hidden: false}}),
		status: 404,
	},
	{
		route: 'patch /recurring-series/:key/continuation',
		request: (a) => ({path: `/recurring-series/${a.seriesKey}/continuation`, body: {linked: true}}),
		status: 404,
	},
	{route: 'get /reporting-currency', request: () => ({path: '/reporting-currency'}), status: 200},
	{
		route: 'put /reporting-currency',
		request: () => ({path: '/reporting-currency', body: {currency: 'EUR'}}),
		status: 200,
	},

	// File imports
	{route: 'get /bank-imports', request: () => ({path: '/bank-imports'}), status: 200},
	{
		route: 'post /bank-imports',
		request: (a) => ({path: '/bank-imports', fields: {bankAccountId: a.fileBankAccountId}, file: statementFile()}),
		status: 422,
	},
	{
		route: 'post /bank-imports/preview',
		request: (a) => ({
			path: '/bank-imports/preview',
			fields: {bankAccountId: a.fileBankAccountId},
			file: statementFile(),
		}),
		status: 422,
	},
	{
		route: 'delete /bank-imports/:importId',
		request: (a) => ({path: `/bank-imports/${a.importId}`}),
		status: 404,
	},
	{
		route: 'get /bank-imports/:importId/doubtful-rows',
		request: (a) => ({path: `/bank-imports/${a.importId}/doubtful-rows`}),
		status: 404,
	},
	{
		route: 'get /bank-imports/:importId/decided-rows',
		request: (a) => ({path: `/bank-imports/${a.importId}/decided-rows`}),
		status: 404,
	},
	{
		route: 'post /bank-imports/:importId/doubtful-rows/:rowId/resolve',
		request: (a) => ({
			path: `/bank-imports/${a.importId}/doubtful-rows/${a.doubtfulRowId}/resolve`,
			body: {decision: 'new'},
		}),
		status: 404,
	},
	{
		route: 'get /bank-imports/:importId/never-sent-rows',
		request: (a) => ({path: `/bank-imports/${a.importId}/never-sent-rows`}),
		status: 404,
	},
	{
		route: 'post /bank-imports/:importId/never-sent-rows/add',
		request: (a) => ({path: `/bank-imports/${a.importId}/never-sent-rows/add`, body: {rowIds: [a.neverSentRowId]}}),
		status: 404,
	},
	{route: 'get /bank-imports/layouts', request: () => ({path: '/bank-imports/layouts'}), status: 200},
	{
		route: 'delete /bank-imports/layouts/:layoutId',
		request: (a) => ({path: `/bank-imports/layouts/${a.layoutId}`}),
		status: 404,
	},
	{
		route: 'post /bank-imports/layout-proposals',
		request: () => ({path: '/bank-imports/layout-proposals', fields: {}, file: layoutFile('Example second file')}),
		status: 201,
	},
	{
		route: 'get /bank-imports/layout-proposals/:proposalId/banks',
		request: (a) => ({path: `/bank-imports/layout-proposals/${a.proposalId}/banks`}),
		status: 404,
	},
	{
		route: 'post /bank-imports/layout-proposals/:proposalId/confirm',
		request: (a) => ({
			path: `/bank-imports/layout-proposals/${a.proposalId}/confirm`,
			body: {bankName: 'Example Bank', currency: 'EUR'},
		}),
		status: 404,
	},
	{
		route: 'post /bank-imports/layout-proposals/:proposalId/correct',
		request: (a) => ({
			path: `/bank-imports/layout-proposals/${a.proposalId}/correct`,
			fields: {
				mapping: JSON.stringify({
					columns: [
						{field: 'date', column: 1},
						{field: 'amount', column: 4},
					],
					amount: 'signed',
					direction: null,
					balance: null,
					accountLine: null,
					dateFormat: 'DD/MM/YYYY',
				}),
			},
			file: layoutFile('Example second file'),
		}),
		status: 404,
	},
	{
		route: 'post /bank-imports/layout-proposals/:proposalId/reject',
		request: (a) => ({path: `/bank-imports/layout-proposals/${a.proposalId}/reject`}),
		status: 404,
	},
	{
		route: 'post /bank-imports/bank-requests',
		request: () => ({
			path: '/bank-imports/bank-requests',
			body: {bankName: 'Example Bank', country: 'NL', fileTypes: ['csv']},
		}),
		status: 204,
	},

	// Notifications
	{route: 'get /notifications', request: () => ({path: '/notifications'}), status: 200},
	{
		route: 'patch /notifications/preferences',
		request: () => ({path: '/notifications/preferences', body: {bankConnections: true}}),
		status: 200,
	},
	{
		route: 'put /notifications/subscriptions',
		request: (_a, b) => ({path: '/notifications/subscriptions', body: {endpoint: b.pushEndpoint, keys: PUSH_KEYS}}),
		status: 204,
	},
	{
		route: 'delete /notifications/subscriptions',
		request: (a) => ({path: '/notifications/subscriptions', body: {endpoint: a.pushEndpoint}}),
		status: 204,
	},
	{route: 'get /import-reminders', request: () => ({path: '/import-reminders'}), status: 200},
	{
		route: 'put /import-reminders/:bankAccountId',
		request: (a) => ({path: `/import-reminders/${a.fileBankAccountId}`, body: {day: null}}),
		status: 404,
	},
	{
		// The owner's reminder is on, but only the code in its email turns it off.
		route: 'post /import-reminders/unsubscribe',
		request: () => ({path: '/import-reminders/unsubscribe', body: {token: 'A'.repeat(43)}}),
		status: 404,
	},

	// Signed-out routes, naming the owner's address.
	{
		route: 'post /auth/signup',
		request: (a) => ({
			path: '/auth/signup',
			body: {email: a.email, password: 'example-password'},
		}),
		status: 202,
	},
	{
		route: 'post /auth/signup/resend',
		request: (a) => ({path: '/auth/signup/resend', body: {email: a.email}}),
		status: 200,
	},
	{
		route: 'post /auth/signup/verify',
		request: (a) => ({
			path: '/auth/signup/verify',
			body: {email: a.email, code: '000000', password: 'example-password'},
		}),
		status: 400,
	},
	{
		route: 'post /auth/login',
		request: (a) => ({path: '/auth/login', body: {email: a.email, password: 'example-wrong-password'}}),
		status: 401,
	},
	{
		route: 'post /auth/reset-password/request',
		request: (a) => ({path: '/auth/reset-password/request', body: {email: a.email}}),
		status: 200,
	},
	{
		route: 'post /auth/reset-password/verify',
		request: () => ({
			path: '/auth/reset-password/verify',
			body: {token: UNKNOWN_ID, newPassword: 'example-password'},
		}),
		status: 400,
	},

	// Calls that end the caller's sessions or account.
	{route: 'delete /auth/sessions', request: () => ({path: '/auth/sessions'}), status: 200},
	{route: 'post /auth/logout', request: () => ({path: '/auth/logout'}), status: 200},
	{
		route: 'delete /accounts/me',
		request: (_a, b) => ({path: '/accounts/me', body: {password: b.password}}),
		status: 200,
	},
];

/** A one-entry camt.053 statement. */
function statementFile(): Buffer {
	return Buffer.from(camt053([{entries: [{amount: '5.00', indicator: 'DBIT', bookingDate: '2026-10-08'}]}]));
}

/** A CSV the column mapper is asked about; `description` makes its hash differ from another's. */
export function layoutFile(description: string): Buffer {
	return Buffer.from(
		['Date,Description,Type,Amount,Balance', `02/03/2026,${description},DEB,-4.50,995.50`, ''].join('\n'),
	);
}
