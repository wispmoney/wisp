import {ArgumentsHost, Catch} from '@nestjs/common';
import {type DemoStart, TOO_MANY_REQUESTS_CODE} from '@wisp/contracts';

import {WispExceptionFilter} from '@core/errors/wisp-exception.filter';
import {WispError} from '@core/errors/wisp.error';

@Catch()
export class DemoLimitFilter extends WispExceptionFilter {
	override catch(exception: unknown, host: ArgumentsHost) {
		if (exception instanceof WispError && exception.code === TOO_MANY_REQUESTS_CODE)
			return this.reply(host, {outcome: 'busy'} satisfies DemoStart, 200);
		return super.catch(exception, host);
	}
}
