import {HttpStatus} from '@nestjs/common';
import {BANK_ACCOUNT_JOIN_UNDO_ERROR_MESSAGES, type BankAccountJoinUndoErrorCode} from '@wisp/contracts';

import {WispError} from '@core/errors/wisp-error';

export class JoinUndoRefusedException extends WispError {
	constructor(code: BankAccountJoinUndoErrorCode) {
		super(HttpStatus.GONE, code, BANK_ACCOUNT_JOIN_UNDO_ERROR_MESSAGES[code]);
	}
}
