import {HttpStatus} from '@nestjs/common';
import {BANK_TRANSACTION_UNDO_ERROR_MESSAGES, type BankTransactionUndoErrorCode} from '@wisp/contracts';

import {WispError} from '@core/errors/wisp-error';

export class CorrectionUndoRefusedException extends WispError {
	constructor(code: BankTransactionUndoErrorCode) {
		super(HttpStatus.GONE, code, BANK_TRANSACTION_UNDO_ERROR_MESSAGES[code]);
	}
}
