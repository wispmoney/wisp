import {HttpStatus} from '@nestjs/common';
import {BANK_CONNECTION_ERROR_MESSAGES} from '@wisp/contracts';

import {WispError} from '@core/errors/wisp-error';

export class BalanceFromBankException extends WispError {
	constructor() {
		super(HttpStatus.CONFLICT, 'balance_from_bank', BANK_CONNECTION_ERROR_MESSAGES.balance_from_bank);
	}
}
