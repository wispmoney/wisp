import {z} from 'zod';

const DIGITS = /^\d+$/;

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
	typeof value === 'object' && value !== null && !Array.isArray(value);
const withoutNulls = (value: Record<string, unknown>) =>
	Object.fromEntries(Object.entries(value).filter(([, item]) => item !== null));

export function queryDecoded<T extends z.ZodObject>(schema: T) {
	const lists = new Set<string>();
	const flags = new Set<string>();
	for (const [key, field] of Object.entries(schema.shape)) {
		const value: unknown = field instanceof z.ZodOptional ? field.unwrap() : field;
		if (value instanceof z.ZodArray) lists.add(key);
		if (value instanceof z.ZodLiteral && value.values.has(true)) flags.add(key);
	}
	return z.preprocess((query) => {
		if (!isPlainObject(query)) return query;
		return Object.fromEntries(
			Object.entries(withoutNulls(query)).map(([key, value]) => {
				if (lists.has(key) && value !== undefined && !Array.isArray(value)) return [key, [value]];
				if (flags.has(key) && value === 'true') return [key, true];
				if (isPlainObject(value)) return [key, withoutNulls(value)];
				return [key, value];
			}),
		);
	}, schema);
}

export function queryNumber<T extends z.ZodType>(schema: T) {
	return z.preprocess((value) => (typeof value === 'string' && DIGITS.test(value) ? Number(value) : value), schema);
}
