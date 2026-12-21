import {ArgumentMetadata, Injectable, PipeTransform} from '@nestjs/common';
import {MERCHANT_GROUP_ID_PATTERN} from '@wisp/contracts';

import {invalidRequest} from '@core/errors/wisp-error';

import {MERCHANT_GROUP_ID_INVALID} from '../constants/banking-messages.constants';

const PATTERN = new RegExp(MERCHANT_GROUP_ID_PATTERN);

@Injectable()
export class MerchantGroupIdPipe implements PipeTransform<string, string> {
	transform(value: string, {data}: ArgumentMetadata): string {
		if (!PATTERN.test(value)) throw invalidRequest([{field: String(data), rule: MERCHANT_GROUP_ID_INVALID}]);
		return value;
	}
}
