import {HttpException, HttpStatus} from '@nestjs/common';
import type {BankTransactionUndoError, BankTransactionUndoErrorCode} from '@wisp/contracts';

const MESSAGES: Record<BankTransactionUndoErrorCode, string> = {
	undo_replaced: "You've made another change since, so this one can't be undone.",
	undo_expired: 'A change can be undone for one hour. That hour has passed.',
};

/** Nothing was written. */
export class CorrectionUndoRefusedException extends HttpException {
	constructor(readonly code: BankTransactionUndoErrorCode) {
		super(
			{statusCode: HttpStatus.GONE, message: MESSAGES[code], code} satisfies BankTransactionUndoError,
			HttpStatus.GONE,
		);
	}
}
