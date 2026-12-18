import {ConflictException} from '@nestjs/common';

import {BANKING_SYNC_CONNECTION_CHANGED} from '../api/constants/banking-messages.constants';

export class BankingSyncOwnershipLostError extends ConflictException {
	constructor() {
		super(BANKING_SYNC_CONNECTION_CHANGED);
		this.name = 'BankingSyncOwnershipLostError';
	}
}
