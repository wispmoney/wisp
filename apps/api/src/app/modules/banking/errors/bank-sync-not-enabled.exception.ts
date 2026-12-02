import {ForbiddenException} from '@nestjs/common';
import type {BankConnectionErrorCode} from '@wisp/contracts';

import {Account} from '@modules/account/account.entity';

import {BANKING_BANK_SYNC_NOT_ENABLED} from '../api/constants/banking-messages.constants';

/** Connecting a bank, the bank list and refresh, for an account without the bank-sync capability. */
export class BankSyncNotEnabledException extends ForbiddenException {
	constructor() {
		const code: BankConnectionErrorCode = 'bank_sync_not_enabled';
		super({statusCode: 403, error: 'Forbidden', message: BANKING_BANK_SYNC_NOT_ENABLED, code});
	}
}

export function ensureBankSyncEnabled(account: Pick<Account, 'bankSyncEnabled'>): void {
	if (!account.bankSyncEnabled) throw new BankSyncNotEnabledException();
}
