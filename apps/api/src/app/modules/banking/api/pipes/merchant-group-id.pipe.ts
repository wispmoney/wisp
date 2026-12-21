import {ArgumentMetadata, Injectable, PipeTransform} from '@nestjs/common';
import {MERCHANT_GROUP_ID_PATTERN} from '@wisp/contracts';

import {invalidRequest} from '@core/errors/wisp-error';

const PATTERN = new RegExp(MERCHANT_GROUP_ID_PATTERN);

@Injectable()
export class MerchantGroupIdPipe implements PipeTransform<string, string> {
	transform(value: string, {data}: ArgumentMetadata): string {
		if (!PATTERN.test(value))
			throw invalidRequest([
				{field: String(data), rule: 'Merchant id must be b_ or k_ followed by 32 lowercase hex characters.'},
			]);
		return value;
	}
}
