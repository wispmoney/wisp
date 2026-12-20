import type {ErrorResponse} from '@wisp/contracts';

const MESSAGES: Record<number, string> = {
	401: 'Wisp refused this access token. It may have expired.',
	403: "This access token can't read this. Check the token's scope and the account's access.",
	404: "Wisp couldn't find this, or this access token can't read it.",
	429: 'Too many requests. Try again later.',
};

export class ToolReadError extends Error {
	constructor(status: number, body?: ErrorResponse<string>) {
		const message =
			MESSAGES[status] ??
			(status >= 500
				? "Wisp couldn't read this data. Try again later."
				: 'Wisp refused this request. Check the tool input.');
		super(`Wisp API HTTP ${status}: ${body ? JSON.stringify(body) : message}`);
	}
}
