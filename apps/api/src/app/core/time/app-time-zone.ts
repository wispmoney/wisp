export const APP_TIME_ZONE = 'Europe/Amsterdam';

const SUPPORTED_TIME_ZONES = new Set([...Intl.supportedValuesOf('timeZone'), 'UTC']);

// Node.js: resolves some time zones to IANA's old names, which the tzdata in the Postgres image no longer carries.
export const CURRENT_TIME_ZONE_NAMES = new Map([
	['Africa/Asmera', 'Africa/Asmara'],
	['America/Buenos_Aires', 'America/Argentina/Buenos_Aires'],
	['America/Catamarca', 'America/Argentina/Catamarca'],
	['America/Cordoba', 'America/Argentina/Cordoba'],
	['America/Godthab', 'America/Nuuk'],
	['America/Indianapolis', 'America/Indiana/Indianapolis'],
	['America/Jujuy', 'America/Argentina/Jujuy'],
	['America/Louisville', 'America/Kentucky/Louisville'],
	['America/Mendoza', 'America/Argentina/Mendoza'],
	['Asia/Calcutta', 'Asia/Kolkata'],
	['Asia/Katmandu', 'Asia/Kathmandu'],
	['Asia/Rangoon', 'Asia/Yangon'],
	['Asia/Saigon', 'Asia/Ho_Chi_Minh'],
	['Atlantic/Faeroe', 'Atlantic/Faroe'],
	['Europe/Kiev', 'Europe/Kyiv'],
	['Pacific/Enderbury', 'Pacific/Kanton'],
	['Pacific/Ponape', 'Pacific/Pohnpei'],
	['Pacific/Truk', 'Pacific/Chuuk'],
]);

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
