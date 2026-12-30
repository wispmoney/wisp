import type {NestExpressApplication} from '@nestjs/platform-express';
import {parse} from 'qs';

import {invalidRequest} from '@core/errors/wisp.error';

export const MAX_QUERY_VALUES = 300;
const MAX_HEADER_BYTES = 80 * 1024;

export function readLongAddresses(app: NestExpressApplication): void {
	app.set('query parser', parseWholeQuery);
	Object.assign(app.getHttpServer(), {maxHeaderSize: MAX_HEADER_BYTES});
}

function parseWholeQuery(query: string) {
	try {
		return parse(query, {
			allowPrototypes: true,
			parameterLimit: MAX_QUERY_VALUES,
			arrayLimit: MAX_QUERY_VALUES,
			throwOnLimitExceeded: true,
		});
	} catch (error) {
		if (error instanceof RangeError)
			throw invalidRequest([{field: 'query', rule: `Takes at most ${MAX_QUERY_VALUES} values.`}]);
		throw error;
	}
}
