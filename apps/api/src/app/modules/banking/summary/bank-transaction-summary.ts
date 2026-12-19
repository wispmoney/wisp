import {type BalanceTrendInterval, MAX_RANGE_PERIODS} from '@wisp/contracts';

import {addDays} from '../banking.utils';
import {CALENDAR_MONTHS, type Calendar, calendarGrid} from './calendar';

export function previousMonths(month: string, count: number): string[] {
	const [year, monthNumber] = month.split('-').map(Number);
	return Array.from({length: count}, (_, index) =>
		new Date(Date.UTC(year, monthNumber - 1 - (count - index), 1)).toISOString().slice(0, 7),
	);
}

export function daysInMonth(month: string): number {
	const [year, monthNumber] = month.split('-').map(Number);
	return new Date(Date.UTC(year, monthNumber, 0)).getUTCDate();
}

const DECIMAL_PATTERN = /^(-)?(\d+)(?:\.(\d{1,2}))?$/;

export function parseCents(value: string): bigint {
	const match = DECIMAL_PATTERN.exec(value);
	if (!match) throw new Error(`Not a two-decimal amount: ${value}`);
	const [, sign, whole, fraction = ''] = match;
	const cents = BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0'));
	return sign ? -cents : cents;
}

export function formatCents(value: bigint): string {
	const absolute = value < 0n ? -value : value;
	const fraction = (absolute % 100n).toString().padStart(2, '0');
	return `${value < 0n ? '-' : ''}${absolute / 100n}.${fraction}`;
}

export function sumCents(values: Iterable<bigint>): bigint {
	let total = 0n;
	for (const value of values) total += value;
	return total;
}

export function addTo<K>(map: Map<K, bigint>, key: K, cents: bigint): Map<K, bigint> {
	return map.set(key, (map.get(key) ?? 0n) + cents);
}

export function averageCents(values: readonly bigint[]): bigint {
	return divideRounded(sumCents(values), BigInt(values.length));
}

// PostgreSQL: `ROUND` on numeric rounds half away from zero.
export function divideRounded(value: bigint, divisor: bigint): bigint {
	const absolute = value < 0n ? -value : value;
	const rounded = (absolute * 2n + divisor) / (divisor * 2n);
	return value < 0n ? -rounded : rounded;
}

export function medianCents(values: readonly bigint[]): bigint {
	const sorted = [...values].sort((a, b) => {
		if (a === b) return 0;
		return a < b ? -1 : 1;
	});
	const middle = Math.floor(sorted.length / 2);
	return sorted.length % 2 ? sorted[middle] : divideRounded(sorted[middle - 1] + sorted[middle], 2n);
}

export function periodStarts(
	interval: BalanceTrendInterval,
	from: string,
	to: string,
	asOf: string,
	calendar: Calendar = CALENDAR_MONTHS,
): string[] | null {
	const starts: string[] = [];
	for (
		let start = periodStart(from, interval, calendar);
		start <= to;
		start = nextPeriodStart(start, interval, calendar)
	) {
		starts.push(start);
		if (starts.length > MAX_RANGE_PERIODS[interval]) break;
	}
	return from > to || to > asOf || starts.length > MAX_RANGE_PERIODS[interval] ? null : starts;
}

type PeriodWindow = {start: string; end: string; complete: boolean};

export function periodWindows(
	interval: BalanceTrendInterval,
	starts: readonly string[],
	to: string,
	asOf: string,
	firstBookingDate: string | null,
	calendar: Calendar = CALENDAR_MONTHS,
): PeriodWindow[] {
	if (!firstBookingDate) return [];
	return starts.flatMap((start) => {
		const last = periodEnd(start, interval, calendar);
		if (last < firstBookingDate) return [];
		return [
			{
				start,
				end: last < to ? last : to,
				complete: last < asOf && last <= to && start >= firstBookingDate,
			},
		];
	});
}

export function windowsFrom<Window extends {start: string}>(
	windows: readonly Window[],
	first: string,
): Array<Window & {from: string}> {
	return windows.map((window) => ({...window, from: window.start < first ? first : window.start}));
}

function periodStart(value: string, interval: BalanceTrendInterval, calendar: Calendar = CALENDAR_MONTHS): string {
	return interval === 'day' ? value : calendarGrid(interval, calendar).startOf(value);
}

export function nextPeriodStart(
	start: string,
	interval: BalanceTrendInterval,
	calendar: Calendar = CALENDAR_MONTHS,
): string {
	return interval === 'day' ? addDays(start, 1) : calendarGrid(interval, calendar).next(start);
}

export function periodEnd(start: string, interval: BalanceTrendInterval, calendar: Calendar = CALENDAR_MONTHS): string {
	return addDays(nextPeriodStart(start, interval, calendar), -1);
}
