import type {TestBankAccountInput, TestBankDataRequest, TestBankTransactionInput} from '@wisp/contracts';
import {Type} from 'class-transformer';
import {
	ArrayMinSize,
	IsArray,
	IsBoolean,
	IsOptional,
	IsString,
	Matches,
	MaxLength,
	ValidateNested,
} from 'class-validator';

class TestBankTransactionDto implements TestBankTransactionInput {
	@Matches(/^-?\d{1,12}(\.\d{1,8})?$/)
	amount: string;

	@Matches(/^\d{4}-\d{2}-\d{2}$/)
	bookingDate: string;

	@IsOptional()
	@IsBoolean()
	pending?: boolean;

	@IsOptional()
	@IsString()
	@MaxLength(500)
	description?: string;

	@IsOptional()
	@IsString()
	@MaxLength(255)
	counterpartyName?: string;

	@IsOptional()
	@IsString()
	@MaxLength(34)
	counterpartyIban?: string;
}

class TestBankAccountDto implements TestBankAccountInput {
	@IsOptional()
	@IsString()
	@MaxLength(255)
	name?: string;

	@IsOptional()
	@IsString()
	@MaxLength(34)
	iban?: string;

	@IsOptional()
	@IsArray()
	@ValidateNested({each: true})
	@Type(() => TestBankTransactionDto)
	transactions?: TestBankTransactionDto[];
}

export class TestBankDataDto implements TestBankDataRequest {
	@IsArray()
	@ArrayMinSize(1)
	@ValidateNested({each: true})
	@Type(() => TestBankAccountDto)
	accounts: TestBankAccountDto[];
}
