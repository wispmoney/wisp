import {type PipeTransform} from '@nestjs/common';
import type {z} from 'zod';

import {invalidRequest} from '@core/errors/wisp-error';

export class ZodValidationPipe<T extends z.ZodType> implements PipeTransform<unknown, z.output<T>> {
	constructor(private readonly schema: T) {}

	transform(value: unknown): z.output<T> {
		const result = this.schema.safeParse(value ?? {});
		if (!result.success)
			throw invalidRequest(
				result.error.issues.map(({path, message}) => ({field: path.map(String).join('.'), rule: message})),
			);
		return result.data;
	}
}
