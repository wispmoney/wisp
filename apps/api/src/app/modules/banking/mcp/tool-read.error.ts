import type {ErrorResponse} from '@wisp/contracts';

export class ToolReadError extends Error {
	constructor(body?: ErrorResponse<string>) {
		super(
			body
				? `Wisp API HTTP ${body.statusCode}: ${JSON.stringify(body)}`
				: "Wisp API HTTP 500: Couldn't read this data. Try again in a moment.",
		);
	}
}
