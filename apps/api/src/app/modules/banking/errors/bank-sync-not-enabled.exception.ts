import {ForbiddenException} from '@nestjs/common';
import type {BankConnectionErrorCode} from '@wisp/contracts';

import {codedErrorBody} from '@core/errors/coded-exception';

import {BANKING_BANK_SYNC_NOT_ENABLED} from '../api/constants/banking-messages.constants';

/** Connecting a bank, the bank list and refresh, for an account without the bank-sync capability. */
export class BankSyncNotEnabledException extends ForbiddenException {
	constructor() {
		super(codedErrorBody<BankConnectionErrorCode>(403, 'bank_sync_not_enabled', BANKING_BANK_SYNC_NOT_ENABLED));
	}
}
