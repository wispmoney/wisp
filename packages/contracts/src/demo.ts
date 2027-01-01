import {z} from 'zod';

import type {AccountUpdateRequest} from './account.js';
import {type ErrorCopy, errorMessages} from './errors.js';

/** `POST /demo` starts a demo account, filled with the example account, and logs the browser in to it. */
export const demoStartRequestSchema = z.object({
	/** The browser's IANA time zone, which decides the demo's last day; a missing or unsupported one is `Europe/Amsterdam`. */
	timeZone: z.string().optional().catch(undefined),
	/** Whether the person agreed to leave the account they are logged in to. Without it a logged-in session is kept. */
	leavesAccount: z.boolean().optional(),
});
export type DemoStartRequest = z.output<typeof demoStartRequestSchema>;

/**
 * Always answered with 200. `started`: this browser is now in a new demo. `logged_in`: it is logged in already, to an
 * account or a demo, and stays so until the request sends `leavesAccount`. `busy`: too many demos were started from this
 * address or exist now. `closed`: the operator has the demo switched off.
 */
export type DemoStart = {outcome: 'started' | 'logged_in' | 'busy' | 'closed'};

/** Why a demo was refused something (403): only a real account may do it. */
export const DEMO_REFUSED_CODE = 'needs_real_account';

export const DEMO_ERROR_COPY: Record<typeof DEMO_REFUSED_CODE, ErrorCopy> = {
	needs_real_account: {
		title: 'This needs a real account',
		description: 'The demo leaves it out. Sign up to use it.',
	},
};

export const DEMO_ERROR_MESSAGES: Record<typeof DEMO_REFUSED_CODE, string> = errorMessages(DEMO_ERROR_COPY);

/** A request that changes something, as `METHOD /route`. */
export type ChangeRoute = `${'POST' | 'PUT' | 'PATCH' | 'DELETE'} /${string}`;

/**
 * Every change a demo may make. The API refuses a demo any other, and the web app says so where the
 * change starts.
 */
export const DEMO_CHANGES: ReadonlySet<ChangeRoute> = new Set<ChangeRoute>([
	'PATCH /accounts/me',
	'DELETE /accounts/me',
	'POST /auth/logout',
	'DELETE /auth/sessions',
	'DELETE /auth/sessions/:sessionId',
	'DELETE /bank-connections/:connectionId',
	'PATCH /bank-connections/:connectionId/accounts/:accountId',
	'DELETE /bank-connections/:connectionId/accounts/:accountId',
	'PUT /bank-connections/:connectionId/accounts/:accountId/balance',
	'DELETE /bank-imports/:importId',
	'PATCH /bank-transactions/:id/category',
	'PATCH /bank-transactions/:id/left-out-of-totals',
	'PATCH /bank-transactions/:id/note',
	'PATCH /bank-transactions/:id/own-transfer',
	'PUT /bank-transactions/:id/tags',
	'POST /bank-transactions/bulk-category/preview',
	'PATCH /bank-transactions/bulk-category',
	'PATCH /bank-transactions/bulk-left-out-of-totals',
	'PATCH /bank-transactions/bulk-tag',
	'POST /bank-transactions/undo/:undoId',
	'PUT /closed-tasks',
	'PATCH /notifications/preferences',
	'PUT /notifications/subscriptions',
	'DELETE /notifications/subscriptions',
	'PATCH /recurring-series/:key/cancelled',
	'PATCH /recurring-series/:key/continuation',
	'PATCH /recurring-series/:key/hidden',
	'PUT /reporting-currency',
	'POST /tags',
	'PATCH /tags/:id',
	'DELETE /tags/:id',
	'POST /tags/:id/merge',
	'POST /web-vitals',
]);

export const demoMayDo = (change: ChangeRoute): boolean => DEMO_CHANGES.has(change);

/** Whether a demo may save these settings: turning on AI needs a real account. */
export const demoMaySave = ({aiCategorizationEnabled}: AccountUpdateRequest): boolean => !aiCategorizationEnabled;
