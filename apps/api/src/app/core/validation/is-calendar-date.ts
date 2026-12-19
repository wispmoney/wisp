import {applyDecorators} from '@nestjs/common';
import {IsDateString, Matches} from 'class-validator';

export function IsCalendarDate() {
	// TypeScript: stacked decorators apply bottom-up.
	return applyDecorators(Matches(/^\d{4}-\d{2}-\d{2}$/), IsDateString({strict: true}));
}
