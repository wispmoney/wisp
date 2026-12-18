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

const dateTimeFormats = new Map<string, Intl.DateTimeFormat>();

/** The instant `timeZone`'s clock shows `time` (`HH:MM`) on `date`; a time a clock change skips or repeats is off by that change. */
export function instantInTimeZone(date: string, time: string, timeZone: string): Date {
	let format = dateTimeFormats.get(timeZone);
	if (!format) {
		format = new Intl.DateTimeFormat('en-CA', {
			timeZone,
			hourCycle: 'h23',
			year: 'numeric',
			month: '2-digit',
			day: '2-digit',
			hour: '2-digit',
			minute: '2-digit',
		});
		dateTimeFormats.set(timeZone, format);
	}
	const wall = Date.parse(`${date}T${time}:00Z`);
	const parts = Object.fromEntries(format.formatToParts(new Date(wall)).map(({type, value}) => [type, value]));
	const shown = Date.parse(`${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}:00Z`);
	return new Date(wall - (shown - wall));
}

export function dateInAppTimeZone(instant: Date): string {
	return dateInTimeZone(instant, APP_TIME_ZONE);
}
