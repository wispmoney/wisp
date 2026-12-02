import {
	IMPORT_REMINDER_FIRST_DAY,
	IMPORT_REMINDER_LAST_DAY,
	type ImportReminderUnsubscribe,
	type ImportReminderUpdate,
} from '@wisp/contracts';
import {IsInt, IsString, Matches, Max, Min, ValidateIf} from 'class-validator';

export class ImportReminderUpdateDto implements ImportReminderUpdate {
	@ValidateIf((_dto, value) => value !== null)
	@IsInt()
	@Min(IMPORT_REMINDER_FIRST_DAY)
	@Max(IMPORT_REMINDER_LAST_DAY)
	day: number | null;
}

export class ImportReminderUnsubscribeDto implements ImportReminderUnsubscribe {
	@IsString()
	@Matches(/^[A-Za-z0-9_-]{43}$/)
	token: string;
}
