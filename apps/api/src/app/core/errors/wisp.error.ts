import {
	AUTH_ERROR_MESSAGES,
	type ErrorResponse,
	INVALID_REQUEST_CODE,
	INVALID_REQUEST_MESSAGE,
	type InvalidField,
	TOO_MANY_REQUESTS_CODE,
	tooManyRequestsMessage,
} from '@wisp/contracts';

export class WispError extends Error {
	protected constructor(
		readonly status: number,
		readonly code: string,
		message: string,
		readonly details: object = {},
	) {
		super(message);
		this.name = 'WispError';
	}

	static family<Code extends string>(messages: Readonly<Record<Code, string>>) {
		return (status: number, code: Code, details: object = {}) =>
			new WispError(status, code, messages[code], details);
	}

	static tooManyRequests(retryAfterSeconds: number, details: object = {}) {
		return new WispError(429, TOO_MANY_REQUESTS_CODE, tooManyRequestsMessage(retryAfterSeconds), {
			...details,
			retryAfterSeconds,
		});
	}

	body(): ErrorResponse<string> {
		return {...this.details, statusCode: this.status, code: this.code, message: this.message};
	}
}

export const authError = WispError.family(AUTH_ERROR_MESSAGES);

const malformed = WispError.family({[INVALID_REQUEST_CODE]: INVALID_REQUEST_MESSAGE});

export const invalidRequest = (fields: InvalidField[]) => malformed(400, INVALID_REQUEST_CODE, {fields});
