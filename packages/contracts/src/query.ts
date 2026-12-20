import {z} from 'zod';

const DIGITS = /^\d+$/;

export function queryDecoded<T extends z.ZodObject>(schema: T) {
	const lists = new Set<string>();
	const flags = new Set<string>();
	for (const [key, field] of Object.entries(schema.shape)) {
		const value = field instanceof z.ZodOptional ? field.unwrap() : field;
		if (value instanceof z.ZodArray) lists.add(key);
		if (value instanceof z.ZodLiteral && value.values.has(true)) flags.add(key);
	}
	return z.preprocess((query) => {
		if (typeof query !== 'object' || query === null || Array.isArray(query)) return query;
		return Object.fromEntries(
			Object.entries(query).map(([key, value]) => {
				if (lists.has(key) && value !== undefined && !Array.isArray(value)) return [key, [value]];
				if (flags.has(key) && value === 'true') return [key, true];
				return [key, value];
			}),
		);
	}, schema);
}

export function queryNumber<T extends z.ZodType>(schema: T) {
	return z.preprocess((value) => (typeof value === 'string' && DIGITS.test(value) ? Number(value) : value), schema);
}
