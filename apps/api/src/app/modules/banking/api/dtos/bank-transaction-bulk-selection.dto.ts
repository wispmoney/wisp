import {BadRequestException} from '@nestjs/common';
import {BANK_TRANSACTION_BULK_MAX_IDS, type BankTransactionBulkSelection} from '@wisp/contracts';
import {Type} from 'class-transformer';
import {ArrayMaxSize, ArrayMinSize, IsArray, IsObject, IsOptional, IsUUID, ValidateNested} from 'class-validator';

import {BankTransactionFilterQueryDto} from './bank-transaction-query.dto';

export type BulkSelection = {transactionIds: readonly string[]} | {filter: BankTransactionFilterQueryDto};

export class BankTransactionBulkSelectionDto implements BankTransactionBulkSelection {
	@IsOptional()
	@IsArray()
	@ArrayMinSize(1)
	@ArrayMaxSize(BANK_TRANSACTION_BULK_MAX_IDS)
	@IsUUID('4', {each: true})
	transactionIds?: string[];

	@IsOptional()
	@IsObject()
	@ValidateNested()
	@Type(() => BankTransactionFilterQueryDto)
	filter?: BankTransactionFilterQueryDto;
}

export function toBulkSelection(dto: BankTransactionBulkSelectionDto): BulkSelection {
	if (dto.transactionIds && !dto.filter) return {transactionIds: dto.transactionIds};
	if (dto.filter && !dto.transactionIds) return {filter: dto.filter};
	throw new BadRequestException(['Send either transactionIds or filter']);
}
