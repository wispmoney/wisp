import {BadRequestException, Injectable, PipeTransform} from '@nestjs/common';
import {RECURRING_SERIES_KEY_PATTERN} from '@wisp/contracts';

import {BANKING_RECURRING_SERIES_KEY_INVALID} from '../constants/banking-messages.constants';

const SERIES_KEY = new RegExp(RECURRING_SERIES_KEY_PATTERN);

@Injectable()
export class SeriesKeyPipe implements PipeTransform<string, string> {
	transform(value: string): string {
		if (!SERIES_KEY.test(value)) throw new BadRequestException(BANKING_RECURRING_SERIES_KEY_INVALID);
		return value;
	}
}
