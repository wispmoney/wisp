import {APP_TIME_ZONE} from '@core/time/app-time-zone';

/** The AI credit renews on the 1st, so its period is the calendar month `today` (Amsterdam time) falls in. */
export function aiCreditPeriod(today: string): {periodStart: string; periodEnd: string; nextStart: string} {
	const [year, month] = today.split('-').map(Number);
	const iso = (date: Date) => date.toISOString().slice(0, 10);
	return {
		periodStart: iso(new Date(Date.UTC(year, month - 1, 1))),
		periodEnd: iso(new Date(Date.UTC(year, month, 0))),
		nextStart: iso(new Date(Date.UTC(year, month, 1))),
	};
}

/** Usage records made in the period from `$start` to `$end` (dates, inclusive), at Amsterdam midnights. */
export function aiUsageInPeriodSql(column: string, start: string, end: string): string {
	return `${column} >= ${start}::date::timestamp AT TIME ZONE '${APP_TIME_ZONE}'
		AND ${column} < (${end}::date + 1)::timestamp AT TIME ZONE '${APP_TIME_ZONE}'`;
}
