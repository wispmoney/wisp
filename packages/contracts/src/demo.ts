import {z} from 'zod';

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
