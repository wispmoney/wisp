import {ValidationError, ValidationPipe} from '@nestjs/common';
import type {InvalidField} from '@wisp/contracts';

import {invalidRequest} from '@core/errors/wisp-error';

export const invalidFields = (errors: ValidationError[], parent?: string): InvalidField[] =>
	errors.flatMap(({property, constraints = {}, children = []}) => {
		const field = parent ? `${parent}.${property}` : property;
		return [...Object.values(constraints).map((rule) => ({field, rule})), ...invalidFields(children, field)];
	});

export const createValidationPipe = () =>
	new ValidationPipe({
		whitelist: true,
		transform: true,
		exceptionFactory: (errors) => invalidRequest(invalidFields(errors)),
	});
