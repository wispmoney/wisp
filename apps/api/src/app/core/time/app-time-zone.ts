/**
 * The default account time zone: accounts keep it until signup or Settings stores another. Sync windows also use it
 * for "today" (bank dates, where the fetch overlap makes the zone irrelevant).
 */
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
	return SUPPORTED_TIME_ZONES.has(resolved) ? resolved : null;
}

export function dateInTimeZone(instant: Date, timeZone: string): string {
	let format = dateFormats.get(timeZone);
	if (!format) {
		format = new Intl.DateTimeFormat('en-CA', {timeZone, year: 'numeric', month: '2-digit', day: '2-digit'});
		dateFormats.set(timeZone, format);
	}
	return format.format(instant);
}

const hourFormats = new Map<string, Intl.DateTimeFormat>();

/** The hour of the day, 0 to 23, that `instant` falls in on clocks in `timeZone`. */
export function hourInTimeZone(instant: Date, timeZone: string): number {
	let format = hourFormats.get(timeZone);
	if (!format) {
		format = new Intl.DateTimeFormat('en-GB', {timeZone, hour: '2-digit', hourCycle: 'h23'});
		hourFormats.set(timeZone, format);
	}
	return Number(format.format(instant));
}

export function dateInAppTimeZone(instant: Date): string {
	return dateInTimeZone(instant, APP_TIME_ZONE);
}
