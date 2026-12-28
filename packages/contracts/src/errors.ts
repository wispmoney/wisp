/**
 * The body of every refused request. `ErrorResponse<Code>` is a refusal that names its cause in `code`: clients branch
 * on the code, never on `message`, and its named details, such as `fields` or `retryAt`, sit beside these fields. A bare
 * `ErrorResponse` may lack a code: it then has the framework's `error`. A 429 is a `TooManyRequestsError`; from bank
 * sync's cooldown, `rateLimitSource` says whose limit it hit.
 */
export type ErrorResponse<Code extends string = never> = {
	statusCode: number;
	/** The code's wording, the same for people and AI agents. */
	message: string;
	error?: string;
	rateLimitSource?: 'enable-banking';
	retryAfterSeconds?: number;
} & ([Code] extends [never] ? {code?: string} : {code: Code});

/** An error's wording in two parts: a title without a full stop, then the cause and what the person can do. */
export type ErrorCopy = {title: string; description: string};

/** `ErrorResponse.message` of an error worded in two parts. */
export function errorMessage({title, description}: ErrorCopy): string {
	return `${title}. ${description}`;
}

export function errorMessages<Code extends string>(copy: Readonly<Record<Code, ErrorCopy>>): Record<Code, string> {
	return Object.fromEntries(
		Object.entries<ErrorCopy>(copy).map(([code, parts]) => [code, errorMessage(parts)]),
	) as Record<Code, string>;
}

/** Why a request answered 400 before anything ran: a field is missing, has the wrong type or breaks a rule. */
export const INVALID_REQUEST_CODE = 'invalid_request';

/** A field of a malformed request, as a dotted path such as `filter.amount.max`, and the rule it breaks. */
export type InvalidField = {field: string; rule: string};

export type InvalidRequestError = ErrorResponse<typeof INVALID_REQUEST_CODE> & {fields: InvalidField[]};

export const INVALID_REQUEST_MESSAGE =
	"Can't accept this request. Each entry in fields names a field and the rule it breaks.";

/** Why a request answered 429: it went over a request limit. Every 429 carries `retryAfterSeconds`. */
export const TOO_MANY_REQUESTS_CODE = 'too_many_requests';

export type TooManyRequestsError = ErrorResponse<typeof TOO_MANY_REQUESTS_CODE> & {retryAfterSeconds: number};

export function tooManyRequestsCopy(retryAfterSeconds: number | null | undefined): ErrorCopy {
	return {title: 'Too many requests', description: formatRetryAfter(retryAfterSeconds)};
}

export function tooManyRequestsMessage(retryAfterSeconds: number | null | undefined): string {
	return errorMessage(tooManyRequestsCopy(retryAfterSeconds));
}

/** The same in one short line, for a place that holds no more: a row's label or the line above a button. */
export function tooManyRequestsLine(retryAfterSeconds: number | null | undefined): string {
	if (retryAfterSeconds === null || retryAfterSeconds === undefined)
		return 'Too many requests. Try again in a moment.';
	const {count, unit} = roundedWait(retryAfterSeconds);
	return `Too many requests. Wait ${count} ${unit}${count === 1 ? '' : 's'}.`;
}

export function formatRetryAfter(seconds: number | null | undefined): string {
	if (seconds === null || seconds === undefined) return 'Try again in a moment.';

	const {count, unit} = roundedWait(seconds);
	return `Try again in about ${count} ${unit}${count === 1 ? '' : 's'}.`;
}

function roundedWait(seconds: number): {count: number; unit: 'second' | 'minute' | 'hour'} {
	const roundedSeconds = Math.max(1, Math.ceil(seconds));
	if (roundedSeconds < 60) return {count: roundedSeconds, unit: 'second'};
	const roundedMinutes = Math.ceil(roundedSeconds / 60);
	if (roundedMinutes < 60) return {count: roundedMinutes, unit: 'minute'};
	return {count: Math.ceil(roundedMinutes / 60), unit: 'hour'};
}
