import {HttpStatus} from '@nestjs/common';
import {BANK_CONNECTION_ERROR_MESSAGES} from '@wisp/contracts';

import {WispError} from '@core/errors/wisp-error';

export class BankingSyncOwnershipLostError extends WispError {
	constructor() {
		super(HttpStatus.CONFLICT, 'connection_changed', BANK_CONNECTION_ERROR_MESSAGES.connection_changed);
		this.name = 'BankingSyncOwnershipLostError';
	}
}
