import {
	BANK_CONNECTION_STATUSES,
	BANK_SYNC_STATUSES,
	BANK_TRANSACTION_CATEGORIES,
	BANK_TRANSACTION_CATEGORIZATION_SOURCES,
	BANK_TRANSACTION_CATEGORIZATION_STATUSES,
	BANK_TRANSACTION_MAX_TAGS,
	BANK_TRANSACTION_NOTE_MAX_LENGTH,
	BANK_TRANSACTION_TYPES,
	type BankConnectionStatus,
	type BankSyncStatus,
	type BankTransactionCategorizationSource,
	type BankTransactionCategorizationStatus,
	type BankTransactionCategory,
	type BankTransactionType,
	TAG_COLORS,
	TAG_NAME_MAX_LENGTH,
	type TagColor,
	type TestBankAccountInput,
	type TestBankDataRequest,
	type TestBankTransactionInput,
	type TestMerchantInput,
	type TestTagInput,
} from '@wisp/contracts';
import {Type} from 'class-transformer';
import {
	ArrayMaxSize,
	ArrayMinSize,
	IsArray,
	IsBase64,
	IsBoolean,
	IsDateString,
	IsEnum,
	IsIn,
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
const RATE = /^\d{1,12}(\.\d{1,18})?$/;

class TestTagDto implements TestTagInput {
	@IsString()
	@MaxLength(TAG_NAME_MAX_LENGTH)
	name: string;

	@IsIn(TAG_COLORS)
	color: TagColor;
}

class TestMerchantDto implements TestMerchantInput {
	@IsString()
	@MaxLength(120)
	brand: string;

	@IsOptional()
	@IsBase64()
	@MaxLength(1_000_000)
	logo?: string;
}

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
	@Matches(RATE)
	exchangeRate?: string;

	@IsOptional()
	@Matches(CURRENCY)
	exchangeRateUnitCurrency?: string;

	@IsOptional()
	@IsString()
	@MaxLength(16)
	exchangeRateType?: string;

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

	@IsOptional()
	@IsString()
	@MaxLength(255)
	entryReference?: string;

	@IsOptional()
	@IsIn(BANK_TRANSACTION_TYPES)
	transactionType?: BankTransactionType;

	@IsOptional()
	@Matches(/^\d{4}$/)
	merchantCategoryCode?: string;

	@IsOptional()
	@IsString()
	@MaxLength(255)
	bankTransactionDescription?: string;

	@IsOptional()
	@Matches(AMOUNT)
	balanceAfterAmount?: string;

	@IsOptional()
	@Matches(CURRENCY)
	balanceAfterCurrency?: string;

	@IsOptional()
	@IsString()
	@MaxLength(255)
	referenceNumber?: string;

	@IsOptional()
	@IsString()
	@MaxLength(32)
	referenceNumberScheme?: string;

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

	@IsOptional()
	@IsArray()
	@ArrayMaxSize(BANK_TRANSACTION_MAX_TAGS)
	@ValidateNested({each: true})
	@Type(() => TestTagDto)
	tags?: TestTagDto[];

	@IsOptional()
	@ValidateNested()
	@Type(() => TestMerchantDto)
	merchant?: TestMerchantDto;
}

class TestBankAccountDto implements TestBankAccountInput {
	@IsOptional()
	@IsString()
	@MaxLength(255)
	name?: string;

	@IsOptional()
	@Matches(CURRENCY)
	currency?: string;

	@IsOptional()
	@Matches(/^[A-Z]{4}$/)
	cashAccountType?: string;

	@IsOptional()
	@Matches(DATE)
	syncCoveredFrom?: string;

	@IsOptional()
	@Matches(DATE)
	syncCoveredThrough?: string;

	@IsOptional()
	@Matches(DATE)
	transactionsFetchedThrough?: string;

	@IsOptional()
	@IsString()
	@MaxLength(255)
	alias?: string;

	@IsOptional()
	@IsString()
	@MaxLength(255)
	bankName?: string;

	@IsOptional()
	@IsString()
	@MaxLength(34)
	iban?: string;

	@IsOptional()
	@IsString()
	@MaxLength(255)
	maskedIdentifier?: string;

	@IsOptional()
	@IsBoolean()
	isActive?: boolean;

	@IsOptional()
	@Matches(AMOUNT)
	balance?: string;

	@IsOptional()
	@IsBoolean()
	hidden?: boolean;

	@IsOptional()
	@IsDateString({strict: true})
	importedAt?: string;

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

	@IsOptional()
	@Matches(/^[A-Z]{2}$/)
	bankCountry?: string;

	@IsOptional()
	@IsBoolean()
	statementFiles?: boolean;

	@IsOptional()
	@IsDateString({strict: true})
	syncedAt?: string | null;

	@IsOptional()
	@IsIn(BANK_CONNECTION_STATUSES)
	status?: BankConnectionStatus;

	@IsOptional()
	@IsIn(BANK_SYNC_STATUSES)
	syncStatus?: BankSyncStatus;

	@IsOptional()
	@IsDateString({strict: true})
	consentValidUntil?: string;

	@IsArray()
	@ArrayMinSize(1)
	@ValidateNested({each: true})
	@Type(() => TestBankAccountDto)
	accounts: TestBankAccountDto[];
}
