import {HttpStatus} from '@nestjs/common';
import {BANK_CONNECTION_ERROR_MESSAGES} from '@wisp/contracts';

import {WispError} from '@core/errors/wisp-error';

export class BankSyncNotEnabledException extends WispError {
	constructor() {
		super(HttpStatus.FORBIDDEN, 'bank_sync_not_enabled', BANK_CONNECTION_ERROR_MESSAGES.bank_sync_not_enabled);
	}
}
