import {
	BANK_TRANSACTION_MAX_TAGS,
	BANK_TRANSACTION_NOTE_MAX_LENGTH,
	type BankTransactionBulkTagUpdate,
	type BankTransactionNoteUpdate,
	type BankTransactionTagsUpdate,
	TAG_COLORS,
	TAG_NAME_MAX_LENGTH,
	type TagColor,
	type TagMergeRequest,
	type TagMonthlyTotalsQuery,
	type TagSaveRequest,
	type TagUpdateRequest,
} from '@wisp/contracts';
import {Transform} from 'class-transformer';
import {ArrayMaxSize, IsArray, IsIn, IsString, IsUUID, Length, MaxLength, ValidateIf} from 'class-validator';

import {IsCalendarDate} from '@core/validation/is-calendar-date';

import {BankTransactionBulkSelectionDto} from './bank-transaction-bulk-selection.dto';

const trim = ({value}: {value: unknown}) => (typeof value === 'string' ? value.trim() : value);

export class BankTransactionNoteUpdateDto implements BankTransactionNoteUpdate {
	/** An empty note, once trimmed, is stored as none. */
	@Transform(({value}: {value: unknown}) => (typeof value === 'string' ? value.trim() || null : value))
	@ValidateIf((_dto, value) => value !== null)
	@IsString()
	@MaxLength(BANK_TRANSACTION_NOTE_MAX_LENGTH)
	note: string | null;
}

export class TagSaveDto implements TagSaveRequest {
	@Transform(trim)
	@IsString()
	@Length(1, TAG_NAME_MAX_LENGTH)
	name: string;

	@ValidateIf((dto: TagSaveDto) => dto.color !== undefined)
	@IsIn(TAG_COLORS)
	color?: TagColor;
}

/** A new name, a new colour, or both; a body with neither is refused. */
export class TagUpdateDto implements TagUpdateRequest {
	@ValidateIf((dto: TagUpdateDto) => dto.name !== undefined || dto.color === undefined)
	@Transform(trim)
	@IsString()
	@Length(1, TAG_NAME_MAX_LENGTH)
	name?: string;

	@ValidateIf((dto: TagUpdateDto) => dto.color !== undefined)
	@IsIn(TAG_COLORS)
	color?: TagColor;
}

export class TagMergeDto implements TagMergeRequest {
	@IsUUID('4')
	intoTagId: string;
}

export class TagMonthlyTotalsQueryDto implements TagMonthlyTotalsQuery {
	@IsCalendarDate()
	from: string;

	@IsCalendarDate()
	to: string;
}

export class BankTransactionTagsUpdateDto implements BankTransactionTagsUpdate {
	@IsArray()
	@ArrayMaxSize(BANK_TRANSACTION_MAX_TAGS)
	@IsUUID('4', {each: true})
	tagIds: string[];
}

export class BankTransactionBulkTagUpdateDto
	extends BankTransactionBulkSelectionDto
	implements BankTransactionBulkTagUpdate
{
	@IsUUID('4')
	tagId: string;
}
