import {
	BANK_TRANSACTION_AMOUNT_FILTER_PATTERN,
	BANK_TRANSACTION_BASE_AMOUNT_FILTER_VALUES,
	BANK_TRANSACTION_CASH_FLOW_FILTER_VALUES,
	BANK_TRANSACTION_CATEGORIZATION_SOURCES,
	BANK_TRANSACTION_CATEGORY_FILTER_VALUES,
	BANK_TRANSACTION_CATEGORY_STATUS_FILTER_VALUES,
	BANK_TRANSACTION_FINANCIAL_EVENT_FILTER_VALUES,
	BANK_TRANSACTION_PAGE_SIZE_OPTIONS,
	BANK_TRANSACTION_SEARCH_MAX_LENGTH,
	BANK_TRANSACTION_SORT_FIELDS,
	type BankTransactionBaseAmountFilterValue,
	type BankTransactionCashFlowFilterValue,
	type BankTransactionCategorizationSource,
	type BankTransactionCategoryFilterValue,
	type BankTransactionCategoryStatusFilterValue,
	type BankTransactionFilter,
	type BankTransactionFinancialEventFilterValue,
	type BankTransactionSortField,
	type BankTransactionTotalsQuery,
	type BankTransactionsQuery,
	MERCHANT_GROUP_ID_PATTERN,
	SORT_ORDERS,
	type SortOrder,
} from '@wisp/contracts';
import {Transform, Type} from 'class-transformer';
import {
	IsArray,
	IsEnum,
	IsIn,
	IsInt,
	IsOptional,
	IsString,
	IsUUID,
	Matches,
	MaxLength,
	Min,
	Validate,
	ValidateNested,
	type ValidationArguments,
	ValidatorConstraint,
	type ValidatorConstraintInterface,
} from 'class-validator';

import {DEFAULT_PAGE_INDEX, DEFAULT_PAGE_SIZE} from '@core/pagination/pagination.constants';
import {transformStrictDecimalInteger} from '@core/pagination/pagination.transform';
import {IsCalendarDate} from '@core/validation/is-calendar-date';

import {SERIES_KEY_PATTERN} from '../pipes/series-key.pipe';

export const DEFAULT_BANK_TRANSACTION_PAGE_INDEX = DEFAULT_PAGE_INDEX;
export const DEFAULT_BANK_TRANSACTION_PAGE_SIZE = DEFAULT_PAGE_SIZE;

export class BankTransactionPaginationQueryDto implements NonNullable<BankTransactionsQuery['pagination']> {
	@IsOptional()
	@Transform(transformStrictDecimalInteger)
	@IsInt()
	@Min(0)
	pageIndex: number = DEFAULT_BANK_TRANSACTION_PAGE_INDEX;

	@IsOptional()
	@Transform(transformStrictDecimalInteger)
	@IsInt()
	@Min(1)
	@IsIn(BANK_TRANSACTION_PAGE_SIZE_OPTIONS)
	pageSize: number = DEFAULT_BANK_TRANSACTION_PAGE_SIZE;
}

export class BankTransactionSortQueryDto implements NonNullable<BankTransactionsQuery['sort']> {
	// Older clients sort by `bookingDate`.
	@Transform(({value}: {value: unknown}) => (value === 'bookingDate' ? 'date' : value))
	@IsIn(BANK_TRANSACTION_SORT_FIELDS)
	by: BankTransactionSortField;

	@IsIn(SORT_ORDERS)
	order: SortOrder;
}

export class BankTransactionDateFilterDto implements NonNullable<BankTransactionFilter['date']> {
	@IsOptional()
	@IsCalendarDate()
	from?: string;

	@IsOptional()
	@IsCalendarDate()
	to?: string;
}

@ValidatorConstraint({name: 'notBelowMin'})
class NotBelowMin implements ValidatorConstraintInterface {
	validate(max: string, {object}: ValidationArguments): boolean {
		const {min} = object as BankTransactionAmountFilterDto;
		return min === undefined || Number(min) <= Number(max);
	}

	defaultMessage(): string {
		return 'max must not be below min';
	}
}

export class BankTransactionAmountFilterDto implements NonNullable<BankTransactionFilter['amount']> {
	@IsOptional()
	@Matches(new RegExp(BANK_TRANSACTION_AMOUNT_FILTER_PATTERN))
	min?: string;

	@IsOptional()
	@Matches(new RegExp(BANK_TRANSACTION_AMOUNT_FILTER_PATTERN))
	@Validate(NotBelowMin)
	max?: string;
}

export class BankTransactionFilterQueryDto implements BankTransactionFilter {
	@IsOptional()
	@ValidateNested()
	@Type(() => BankTransactionDateFilterDto)
	date?: BankTransactionDateFilterDto;

	@IsOptional()
	@ValidateNested()
	@Type(() => BankTransactionDateFilterDto)
	bookingDate?: BankTransactionDateFilterDto;

	@IsOptional()
	@IsArray()
	@IsUUID('4', {each: true})
	bankAccountIds?: string[];

	@IsOptional()
	@IsString()
	@MaxLength(BANK_TRANSACTION_SEARCH_MAX_LENGTH)
	search?: string;

	@IsOptional()
	@IsArray()
	@IsEnum(BANK_TRANSACTION_CATEGORY_FILTER_VALUES, {each: true})
	categories?: BankTransactionCategoryFilterValue[];

	@IsOptional()
	@IsArray()
	@IsEnum(BANK_TRANSACTION_CATEGORIZATION_SOURCES, {each: true})
	categorySources?: BankTransactionCategorizationSource[];

	@IsOptional()
	@IsArray()
	@IsIn(BANK_TRANSACTION_FINANCIAL_EVENT_FILTER_VALUES, {each: true})
	financialEventTypes?: BankTransactionFinancialEventFilterValue[];

	@IsOptional()
	@IsArray()
	@IsIn(BANK_TRANSACTION_CASH_FLOW_FILTER_VALUES, {each: true})
	cashFlows?: BankTransactionCashFlowFilterValue[];

	@IsOptional()
	@IsIn(BANK_TRANSACTION_BASE_AMOUNT_FILTER_VALUES)
	baseAmount?: BankTransactionBaseAmountFilterValue;

	@IsOptional()
	@ValidateNested()
	@Type(() => BankTransactionAmountFilterDto)
	amount?: BankTransactionAmountFilterDto;

	@IsOptional()
	@IsArray()
	@IsIn(BANK_TRANSACTION_CATEGORY_STATUS_FILTER_VALUES, {each: true})
	categoryStatuses?: BankTransactionCategoryStatusFilterValue[];

	@IsOptional()
	@Matches(SERIES_KEY_PATTERN)
	recurringSeriesKey?: string;

	@IsOptional()
	@Matches(new RegExp(MERCHANT_GROUP_ID_PATTERN))
	merchantGroup?: string;

	@IsOptional()
	@IsString()
	@MaxLength(BANK_TRANSACTION_SEARCH_MAX_LENGTH)
	incomeSource?: string;

	/** Only the rows the review counts count as uncategorized; sent as `true`. */
	@IsOptional()
	@Transform(({value}: {value: unknown}) => (value === 'true' ? true : value))
	@IsIn([true])
	uncategorized?: true;

	/** Older links' name for `uncategorized`. */
	@IsOptional()
	@Transform(({value}: {value: unknown}) => (value === 'true' ? true : value))
	@IsIn([true])
	needsAttention?: true;

	/** Only the rows the review counts count as waiting; sent as `true`. */
	@IsOptional()
	@Transform(({value}: {value: unknown}) => (value === 'true' ? true : value))
	@IsIn([true])
	waiting?: true;

	@IsOptional()
	@IsArray()
	@IsUUID('4', {each: true})
	tagIds?: string[];
}

export class BankTransactionTotalsQueryDto implements BankTransactionTotalsQuery {
	@IsOptional()
	@ValidateNested()
	@Type(() => BankTransactionFilterQueryDto)
	filter?: BankTransactionFilterQueryDto;
}

export class BankTransactionQueryDto extends BankTransactionTotalsQueryDto implements BankTransactionsQuery {
	@IsOptional()
	@ValidateNested()
	@Type(() => BankTransactionPaginationQueryDto)
	pagination?: BankTransactionPaginationQueryDto;

	@IsOptional()
	@ValidateNested()
	@Type(() => BankTransactionSortQueryDto)
	sort?: BankTransactionSortQueryDto;
}
