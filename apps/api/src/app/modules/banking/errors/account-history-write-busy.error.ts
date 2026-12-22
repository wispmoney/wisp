import {HttpStatus} from '@nestjs/common';
import {BANK_CONNECTION_ERROR_MESSAGES} from '@wisp/contracts';

import {WispError} from '@core/errors/wisp.error';

export class AccountHistoryWriteBusyError extends WispError {
	constructor() {
		super(HttpStatus.CONFLICT, 'sync_running', BANK_CONNECTION_ERROR_MESSAGES.sync_running);
		this.name = 'AccountHistoryWriteBusyError';
	}
}
