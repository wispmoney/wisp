import {type ErrorResponse, INVALID_REQUEST_CODE, INVALID_REQUEST_MESSAGE, type InvalidField} from '@wisp/contracts';

export class WispError extends Error {
	constructor(
		readonly status: number,
		readonly code: string,
		message: string,
		readonly details: object = {},
	) {
		super(message);
		this.name = 'WispError';
	}

	body(): ErrorResponse<string> {
		return {...this.details, statusCode: this.status, code: this.code, message: this.message};
	}
}

export const invalidRequest = (fields: InvalidField[]) =>
	new WispError(400, INVALID_REQUEST_CODE, INVALID_REQUEST_MESSAGE, {fields});
