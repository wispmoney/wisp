import {z} from 'zod';

import {calendarDate} from './request-fields.js';

const instant = () => z.iso.datetime();

/**
 * `PUT /closed-tasks` body: a task of the To do panel its owner closes, with the state they saw. Answered with the
 * {@link ClosedTask}, and 404 for a bank or bank account that isn't the owner's. Closing it again replaces the state
 * and the time. The import reminder isn't among them: `Account.importReminderStep` holds it.
 */
export const closedTaskSchema = z.discriminatedUnion('kind', [
	/** A bank's access ends soon or has ended; `until` is the connection's `consentValidUntil`. */
	z.strictObject({
		kind: z.literal('bankAccess'),
		bankConnectionId: z.uuidv4(),
		status: z.enum(['ending', 'ended']),
		until: instant().nullable(),
	}),
	/** A bank no longer syncs; the connection's `lastSuccessfulSyncAt`. */
	z.strictObject({
		kind: z.literal('syncFailing'),
		bankConnectionId: z.uuidv4(),
		lastSuccessfulSyncAt: instant().nullable(),
	}),
	/** An imported-files account needs a newer statement; `holdsBack` when it holds the totals back. */
	z.strictObject({
		kind: z.literal('statement'),
		bankAccountId: z.uuidv4(),
		coveredThrough: calendarDate().nullable(),
		holdsBack: z.boolean(),
	}),
	/** Categories to choose; `newestAt` is `BankTransactionReviewCounts.uncategorizedNewestAt`. */
	z.strictObject({kind: z.literal('uncategorized'), newestAt: instant()}),
	/** Transactions past the AI allowance; `last` is `BankTransactionReviewCounts.waitingLast`. */
	z.strictObject({kind: z.literal('waiting'), last: calendarDate()}),
	/** Adding Wisp to the Home Screen. */
	z.strictObject({kind: z.literal('homeScreen')}),
]);
export type ClosedTaskRequest = z.output<typeof closedTaskSchema>;
export type ClosedTask = ClosedTaskRequest & {closedAt: string};

/**
 * `GET /closed-tasks`: every task the owner closed, also one that has changed since. The web app decides which of them
 * show again.
 */
export type ClosedTaskList = {tasks: ClosedTask[]};
