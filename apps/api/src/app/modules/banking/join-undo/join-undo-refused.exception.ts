import {HttpException, HttpStatus} from '@nestjs/common';
import type {BankAccountJoinUndoError, BankAccountJoinUndoErrorCode} from '@wisp/contracts';

const MESSAGES: Record<BankAccountJoinUndoErrorCode, string> = {
	undo_expired: 'A join can be undone for one hour. That hour has passed.',
	undo_changed: "This account's transactions changed since the join, so it can't be undone.",
};

/** Nothing was written. */
export class JoinUndoRefusedException extends HttpException {
	constructor(readonly code: BankAccountJoinUndoErrorCode) {
		super(
			{statusCode: HttpStatus.GONE, message: MESSAGES[code], code} satisfies BankAccountJoinUndoError,
			HttpStatus.GONE,
		);
	}
}
