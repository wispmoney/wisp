import type {CashFlowInterval, PeriodInterval} from '@wisp/contracts';

import {addDays} from '../banking.utils';

export type Calendar = {monthStartDay: number};

export type PeriodStart = string;

export const CALENDAR_MONTHS: Calendar = {monthStartDay: 1};

export type PeriodGrid = {
	interval: PeriodInterval;
	calendar: Calendar;
	startOf(date: string): string;
	next(start: string): string;
};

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

export function customGrid(from: string, to: string): PeriodGrid {
	const days = daysBetween(from, to) + 1;
	return {
		interval: 'custom',
		calendar: CALENDAR_MONTHS,
		startOf: (date) => addDays(from, Math.floor(daysBetween(from, date) / days) * days),
		next: (start) => addDays(start, days),
	};
}

export function periodGrid(
	{interval, period, to}: {interval: PeriodInterval; period: string; to?: string},
	calendar: Calendar,
): PeriodGrid {
	return interval === 'custom' ? customGrid(period, to ?? period) : calendarGrid(interval, calendar);
}

export function periodEndIn(grid: PeriodGrid, start: string): string {
	return addDays(grid.next(start), -1);
}

export function periodLength(grid: PeriodGrid, start: string): number {
	return daysBetween(start, grid.next(start));
}

export function dayOfPeriod(start: string, date: string): number {
	return daysBetween(start, date) + 1;
}

export function comparedDay(grid: PeriodGrid, start: string, date: string): number {
	const from = grid.startOf(date);
	if (grid.interval !== 'year') return dayOfPeriod(from, date);
	const {calendar} = grid;
	const month = addMonths(monthOf(start, calendar), monthsBetween(monthOf(from, calendar), monthOf(date, calendar)));
	const day = dayOfPeriod(start, addDays(monthStart(month, calendar), dayOfMonth(date, calendar) - 1));
	return Math.min(day, periodLength(grid, start));
}

export function comparedLength(grid: PeriodGrid, start: string, earlier: string): number {
	return periodLength(grid, grid.interval === 'year' ? start : earlier);
}

export function addMonths(month: string, count: number): string {
	return monthAt(monthIndex(month) + count);
}

export function monthsBetween(from: string, to: string): number {
	return monthIndex(to) - monthIndex(from);
}

export function monthStart(month: string, {monthStartDay}: Calendar): string {
	return `${month}-${String(Math.min(monthStartDay, daysInCalendarMonth(month))).padStart(2, '0')}`;
}

export function monthOf(date: string, calendar: Calendar): string {
	const month = date.slice(0, 7);
	return date >= monthStart(month, calendar) ? month : monthAt(monthIndex(month) - 1);
}

export function dayOfMonth(date: string, calendar: Calendar): number {
	return daysBetween(monthStart(monthOf(date, calendar), calendar), date) + 1;
}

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

export function lastDayOfCalendarMonth(month: string): string {
	return `${month}-${String(daysInCalendarMonth(month)).padStart(2, '0')}`;
}

function monthIndex(month: string): number {
	return Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7)) - 1;
}

function monthAt(index: number): string {
	return `${String(Math.floor(index / 12)).padStart(4, '0')}-${String((index % 12) + 1).padStart(2, '0')}`;
}

function toDate(value: string): Date {
	return new Date(`${value}T00:00:00Z`);
}
