import {
	BANK_TRANSACTION_BULK_MAX_IDS,
	type BankTransactionBulkSelection,
	type BankTransactionFilter,
	bankTransactionFilterQuerySchema,
} from '@wisp/contracts';
import {ArrayMaxSize, ArrayMinSize, IsArray, IsObject, IsOptional, IsUUID} from 'class-validator';
import {z} from 'zod';

import {invalidRequest} from '@core/errors/wisp-error';
import {ZodValidationPipe} from '@core/validation/zod-validation.pipe';

export type BulkSelection = {transactionIds: readonly string[]} | {filter: BankTransactionFilter};

const FILTER = new ZodValidationPipe(z.object({filter: bankTransactionFilterQuerySchema}));

export class BankTransactionBulkSelectionDto implements BankTransactionBulkSelection {
	@IsOptional()
	@IsArray()
	@ArrayMinSize(1)
	@ArrayMaxSize(BANK_TRANSACTION_BULK_MAX_IDS)
	@IsUUID('4', {each: true})
	transactionIds?: string[];

	@IsOptional()
	@IsObject()
	filter?: BankTransactionFilter;
}

export function toBulkSelection(dto: BankTransactionBulkSelectionDto): BulkSelection {
	if (dto.transactionIds && !dto.filter) return {transactionIds: dto.transactionIds};
	if (dto.filter && !dto.transactionIds) return FILTER.transform({filter: dto.filter});
	throw invalidRequest([{field: 'transactionIds', rule: 'Send either transactionIds or filter'}]);
}
