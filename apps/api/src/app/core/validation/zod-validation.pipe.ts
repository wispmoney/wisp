import {type PipeTransform} from '@nestjs/common';
import type {z} from 'zod';

import {invalidRequest} from '@core/errors/wisp.error';

export const invalidSchemaRequest = ({issues}: z.ZodError, parent: string[] = []) =>
	invalidRequest(
		issues.map(({path, message}) => ({field: [...parent, ...path.map(String)].join('.'), rule: message})),
	);

export class ZodValidationPipe<T extends z.ZodType> implements PipeTransform<unknown, z.output<T>> {
	constructor(private readonly schema: T) {}

	transform(value: unknown): z.output<T> {
		const result = this.schema.safeParse(value ?? {});
		if (!result.success) throw invalidSchemaRequest(result.error);
		return result.data;
	}
}
