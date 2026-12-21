import {Transform} from 'class-transformer';

function normalizeEmail(value: unknown): unknown {
	return typeof value === 'string' ? value.trim().toLowerCase() : value;
}

export function NormalizeEmail() {
	return Transform(({value}: {value: unknown}) => normalizeEmail(value));
}

export function bodyEmail(request: {body?: {email?: unknown}}): string {
	return String(normalizeEmail(request.body?.email));
}
