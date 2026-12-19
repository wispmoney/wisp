import type {BankTransactionBulkLeftOutOfTotalsUpdate, BankTransactionLeftOutOfTotalsUpdate} from '@wisp/contracts';
import {IsBoolean} from 'class-validator';

import {BankTransactionBulkSelectionDto} from './bank-transaction-bulk-selection.dto';

export class BankTransactionLeftOutOfTotalsUpdateDto implements BankTransactionLeftOutOfTotalsUpdate {
	@IsBoolean()
	leftOutOfTotals: boolean;
}

export class BankTransactionBulkLeftOutOfTotalsUpdateDto
	extends BankTransactionBulkSelectionDto
	implements BankTransactionBulkLeftOutOfTotalsUpdate
{
	@IsBoolean()
	leftOutOfTotals: boolean;
}
