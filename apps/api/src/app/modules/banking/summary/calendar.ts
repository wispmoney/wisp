/**
 * Where an owner's weeks, months, quarters, years and custom ranges start and end. Pure, on `YYYY-MM-DD` calendar dates
 * in the owner's time zone. A month starts on the owner's month start day, or on the last day of a month too short for
 * it, and ends the day before the next one starts; it is named by the calendar month it starts in.
 */
import type {CashFlowInterval, PeriodInterval} from '@wisp/contracts';

import {addDays} from '../banking.utils';

export type Calendar = {monthStartDay: number};

/** Calendar months, which every report without a report scope counts. */
export const CALENDAR_MONTHS: Calendar = {monthStartDay: 1};

/** A run of periods of one kind, each ending the day before the next starts. */
export type PeriodGrid = {
	interval: PeriodInterval;
	/** The months a month, quarter or year is made of. */
	calendar: Calendar;
	/** The first day of the period `date` is in. */
	startOf(date: string): string;
	/** The first day of the period after the one starting on `start`. */
	next(start: string): string;
};

/** Weeks start on Monday; quarters and years are made of the calendar's months, a year starting with January's. */
export function calendarGrid(interval: CashFlowInterval, calendar: Calendar = CALENDAR_MONTHS): PeriodGrid {
	if (interval === 'week') {
		return {
			interval,
			calendar,
			startOf: (date) => addDays(date, -((toDate(date).getUTCDay() + 6) % 7)),
			next: (start) => addDays(start, 7),
		};
	}
	const months = MONTHS_IN[interval];
	return {
		interval,
		calendar,
		startOf(date) {
			const month = monthOf(date, calendar);
			const index = monthIndex(month);
			return monthStart(monthAt(index - (index % months)), calendar);
		},
		next: (start) => monthStart(monthAt(monthIndex(start.slice(0, 7)) + months), calendar),
	};
}

/** Ranges as long as `from` through `to`, one of them that range, so the one before ends the day before `from`. */
export function customGrid(from: string, to: string): PeriodGrid {
	const days = daysBetween(from, to) + 1;
	return {
		interval: 'custom',
		calendar: CALENDAR_MONTHS,
		startOf: (date) => addDays(from, Math.floor(daysBetween(from, date) / days) * days),
		next: (start) => addDays(start, days),
	};
}

/** The grid a compared report's query asks for: its interval's, or the custom range `period` through `to`. */
export function periodGrid(
	{interval, period, to}: {interval: PeriodInterval; period: string; to?: string},
	calendar: Calendar,
): PeriodGrid {
	return interval === 'custom' ? customGrid(period, to ?? period) : calendarGrid(interval, calendar);
}

export function periodEndIn(grid: PeriodGrid, start: string): string {
	return addDays(grid.next(start), -1);
}

/** The month `count` months after `month` (before, when negative). */
export function addMonths(month: string, count: number): string {
	return monthAt(monthIndex(month) + count);
}

export function monthsBetween(from: string, to: string): number {
	return monthIndex(to) - monthIndex(from);
}

/** The first day of `month` (`YYYY-MM`). */
export function monthStart(month: string, {monthStartDay}: Calendar): string {
	return `${month}-${String(Math.min(monthStartDay, daysInCalendarMonth(month))).padStart(2, '0')}`;
}

/** The month `date` is in, named by the calendar month it starts in. */
export function monthOf(date: string, calendar: Calendar): string {
	const month = date.slice(0, 7);
	return date >= monthStart(month, calendar) ? month : monthAt(monthIndex(month) - 1);
}

/** Which day of its month `date` is, the first being 1. */
export function dayOfMonth(date: string, calendar: Calendar): number {
	return daysBetween(monthStart(monthOf(date, calendar), calendar), date) + 1;
}

/** The `day`th day of `month`, counted from its first. */
export function dateOfDay(month: string, day: number, calendar: Calendar): string {
	return addDays(monthStart(month, calendar), day - 1);
}

export function monthLength(month: string, calendar: Calendar): number {
	return daysBetween(monthStart(month, calendar), monthStart(monthAt(monthIndex(month) + 1), calendar));
}

export function daysBetween(from: string, to: string): number {
	return Math.round((toDate(to).getTime() - toDate(from).getTime()) / 86_400_000);
}

const MONTHS_IN = {month: 1, quarter: 3, year: 12} as const;

export function daysInCalendarMonth(month: string): number {
	const [year, monthNumber] = month.split('-').map(Number);
	return new Date(Date.UTC(year, monthNumber, 0)).getUTCDate();
}

/** Months since year 0, so months can be counted across years. */
function monthIndex(month: string): number {
	return Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7)) - 1;
}

function monthAt(index: number): string {
	return `${String(Math.floor(index / 12)).padStart(4, '0')}-${String((index % 12) + 1).padStart(2, '0')}`;
}

function toDate(value: string): Date {
	return new Date(`${value}T00:00:00Z`);
}
