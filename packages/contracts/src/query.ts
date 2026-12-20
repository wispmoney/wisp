import {z} from 'zod';

const DIGITS = /^\d+$/;

/**
 * Reads an object sent as query parameters into the shape its schema checks: a single value of a list field becomes a
 * one-item list, and `'true'` becomes true in a field that only takes true. Every other value reaches the schema as sent.
 */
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

/** A number sent as a query string's decimal digits becomes that number; any other text reaches the schema as sent. */
export function queryNumber<T extends z.ZodType>(schema: T) {
	return z.preprocess((value) => (typeof value === 'string' && DIGITS.test(value) ? Number(value) : value), schema);
}
