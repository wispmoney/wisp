import {
	BANK_TRANSACTION_CATEGORIES,
	BANK_TRANSACTION_CATEGORIZATION_SOURCES,
	BANK_TRANSACTION_CATEGORIZATION_STATUSES,
	BANK_TRANSACTION_NOTE_MAX_LENGTH,
	type BankTransactionCategorizationSource,
	type BankTransactionCategorizationStatus,
	type BankTransactionCategory,
	type TestBankAccountInput,
	type TestBankDataRequest,
	type TestBankTransactionInput,
} from '@wisp/contracts';
import {Type} from 'class-transformer';
import {
	ArrayMaxSize,
	ArrayMinSize,
	IsArray,
	IsBoolean,
	IsEnum,
	IsOptional,
	IsString,
	Matches,
	MaxLength,
	ValidateIf,
	ValidateNested,
} from 'class-validator';

const AMOUNT = /^-?\d{1,12}(\.\d{1,8})?$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const CURRENCY = /^[A-Z]{3}$/;

class TestBankTransactionDto implements TestBankTransactionInput {
	@Matches(AMOUNT)
	amount: string;

	@ValidateIf(
		(transaction: TestBankTransactionDto) => transaction.bookingDate !== null || !transaction.transactionDate,
	)
	@Matches(DATE)
	bookingDate: string | null;

	@IsOptional()
	@Matches(DATE)
	transactionDate?: string;

	@IsOptional()
	@IsBoolean()
	pending?: boolean;

	@IsOptional()
	@Matches(CURRENCY)
	currency?: string;

	@IsOptional()
	@Matches(AMOUNT)
	instructedAmount?: string;

	@IsOptional()
	@Matches(CURRENCY)
	instructedCurrency?: string;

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

	@ValidateIf((_, value) => value !== undefined && value !== null)
	@IsEnum(BANK_TRANSACTION_CATEGORIES)
	category?: BankTransactionCategory | null;

	@IsOptional()
	@IsEnum(BANK_TRANSACTION_CATEGORIZATION_STATUSES)
	categoryStatus?: BankTransactionCategorizationStatus;

	@ValidateIf((_, value) => value !== undefined && value !== null)
	@IsEnum(BANK_TRANSACTION_CATEGORIZATION_SOURCES)
	categorySource?: BankTransactionCategorizationSource | null;

	@IsOptional()
	@IsArray()
	@ArrayMaxSize(3)
	@IsEnum(BANK_TRANSACTION_CATEGORIES, {each: true})
	categorySuggestions?: BankTransactionCategory[];

	@IsOptional()
	@Matches(DATE)
	categoryWaitingUntil?: string;

	@IsOptional()
	@IsString()
	@MaxLength(BANK_TRANSACTION_NOTE_MAX_LENGTH)
	note?: string;

	@IsOptional()
	@IsBoolean()
	leftOutOfTotals?: boolean;
}

class TestBankAccountDto implements TestBankAccountInput {
	@IsOptional()
	@IsString()
	@MaxLength(255)
	name?: string;

	@IsOptional()
	@IsString()
	@MaxLength(255)
	alias?: string;

	@IsOptional()
	@IsString()
	@MaxLength(34)
	iban?: string;

	@IsOptional()
	@IsBoolean()
	isActive?: boolean;

	@IsOptional()
	@IsArray()
	@ValidateNested({each: true})
	@Type(() => TestBankTransactionDto)
	transactions?: TestBankTransactionDto[];
}

export class TestBankDataDto implements TestBankDataRequest {
	@IsOptional()
	@IsString()
	@MaxLength(255)
	bankName?: string;

	@IsArray()
	@ArrayMinSize(1)
	@ValidateNested({each: true})
	@Type(() => TestBankAccountDto)
	accounts: TestBankAccountDto[];
}
