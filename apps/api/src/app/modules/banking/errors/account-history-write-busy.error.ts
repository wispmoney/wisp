import {ConflictException} from '@nestjs/common';

import {BANKING_SYNC_ALREADY_IN_PROGRESS} from '../api/constants/banking-messages.constants';

export class AccountHistoryWriteBusyError extends ConflictException {
	constructor() {
		super(BANKING_SYNC_ALREADY_IN_PROGRESS);
		this.name = 'AccountHistoryWriteBusyError';
	}
}
