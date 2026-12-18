import {
	BANK_TRANSACTION_CATEGORIES,
	BankTransactionCategory,
	type BankTransactionCategoryUpdate,
} from '@wisp/contracts';
import {ArrayMaxSize, IsArray, IsEnum, IsOptional, IsUUID} from 'class-validator';

import {MAX_MANUAL_CATEGORY_FOLLOW_UP_TRANSACTIONS} from '../../categorization/manual-category-follow-up';

export class BankTransactionCategoryUpdateDto implements BankTransactionCategoryUpdate {
	@IsEnum(BANK_TRANSACTION_CATEGORIES)
	category: BankTransactionCategory;

	@IsOptional()
	@IsArray()
	@ArrayMaxSize(MAX_MANUAL_CATEGORY_FOLLOW_UP_TRANSACTIONS)
	@IsUUID('4', {each: true})
	applyToTransactionIds?: string[];
}
