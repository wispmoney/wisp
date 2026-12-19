import {CURRENT_TIME_ZONE_NAMES} from '@wisp/contracts';

export const APP_TIME_ZONE = 'Europe/Amsterdam';

const SUPPORTED_TIME_ZONES = new Set([...Intl.supportedValuesOf('timeZone'), 'UTC']);

const dateFormats = new Map<string, Intl.DateTimeFormat>();

export function supportedTimeZone(value: unknown): string | null {
	if (typeof value !== 'string' || value.length === 0 || value.length > 64) return null;
	let resolved: string;
	try {
		resolved = new Intl.DateTimeFormat('en-US', {timeZone: value}).resolvedOptions().timeZone;
	} catch {
		return null;
	}
	if (!SUPPORTED_TIME_ZONES.has(resolved)) return null;
	return CURRENT_TIME_ZONE_NAMES.get(resolved) ?? resolved;
}

export function dateInTimeZone(instant: Date, timeZone: string): string {
	let format = dateFormats.get(timeZone);
	if (!format) {
		format = new Intl.DateTimeFormat('en-CA', {timeZone, year: 'numeric', month: '2-digit', day: '2-digit'});
		dateFormats.set(timeZone, format);
	}
	return format.format(instant);
}

export function dateInAppTimeZone(instant: Date): string {
	return dateInTimeZone(instant, APP_TIME_ZONE);
}
