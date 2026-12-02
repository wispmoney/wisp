import {Injectable} from '@nestjs/common';
import type {
	OperatorBars,
	OperatorCounts,
	OperatorSourceCounts,
	OperatorStats,
	OperatorWeekCounts,
} from '@wisp/contracts';
import {DataSource} from 'typeorm';

import {dateInAppTimeZone} from '@core/time/app-time-zone';
import {Clock} from '@core/time/clock';
import {COUNTED_ACCOUNTS_SQL, WEEK_FOUR_LAST_DAY} from '@modules/account/launch-counts';

/** The month-3 kill criteria: 50 activated accounts, 10% of them back in week 4, and 10 returning accounts. */
export const KILL_CRITERIA_BARS: OperatorBars = {activated: 50, backInWeekFourShare: 0.1, returning: 10};

/**
 * Live counted accounts and the tally deleted ones left, in one shape. An account joins the week-4 base once its day
 * 35 has passed; a tally row keeps only its activation week, so it joins once that week's Sunday is 35 days past.
 */
const COUNTED_SQL = `
	SELECT c."source", c."signUpWeek", date_trunc('week', c."activatedOn")::date AS "activationWeek",
		c."activatedOn" IS NOT NULL AND c."activatedOn" < $1::date - ${WEEK_FOUR_LAST_DAY} AS "inBase",
		c."backInWeekFour", c."returning"
	FROM (${COUNTED_ACCOUNTS_SQL}) c
	UNION ALL
	SELECT t."source", t."signUpWeek", t."activationWeek",
		t."activationWeek" IS NOT NULL AND t."activationWeek" + 6 < $1::date - ${WEEK_FOUR_LAST_DAY},
		t."backInWeekFour", t."returning"
	FROM account_tallies t`;

type SourceRow = Omit<OperatorSourceCounts, 'weeks'>;
type WeekRow = OperatorWeekCounts & {source: string};

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

@Injectable()
export class OperatorStatsService {
	constructor(
		private readonly dataSource: DataSource,
		private readonly clock: Clock,
	) {}

	async stats(): Promise<OperatorStats> {
		const asOf = dateInAppTimeZone(this.clock.now());
		const [sourceRows, weekRows] = await Promise.all([
			this.dataSource.query<SourceRow[]>(
				`SELECT "source",
					count(*)::int AS "signUps",
					count("activationWeek")::int AS "activated",
					(count(*) FILTER (WHERE "inBase" AND "backInWeekFour"))::int AS "backInWeekFour",
					(count(*) FILTER (WHERE "inBase"))::int AS "backInWeekFourBase",
					(count(*) FILTER (WHERE "returning"))::int AS "returning"
				FROM (${COUNTED_SQL}) counted
				GROUP BY "source"
				ORDER BY "signUps" DESC, "source"`,
				[asOf],
			),
			this.dataSource.query<WeekRow[]>(
				`SELECT "source", to_char("week", 'YYYY-MM-DD') AS "week",
					sum("signUp")::int AS "signUps", sum("activation")::int AS "activated"
				FROM (
					SELECT "source", "signUpWeek" AS "week", 1 AS "signUp", 0 AS "activation" FROM (${COUNTED_SQL}) c
					UNION ALL
					SELECT "source", "activationWeek", 0, 1 FROM (${COUNTED_SQL}) c WHERE "activationWeek" IS NOT NULL
				) weekly
				GROUP BY "source", "week"`,
				[asOf],
			),
		]);

		const thisWeek = mondayOf(asOf);
		const sources = sourceRows.map((row) => ({
			...row,
			weeks: weekSeries(
				weekRows.filter(({source}) => source === row.source),
				thisWeek,
			),
		}));
		const total: OperatorCounts = {
			signUps: sum(sourceRows, 'signUps'),
			activated: sum(sourceRows, 'activated'),
			backInWeekFour: sum(sourceRows, 'backInWeekFour'),
			backInWeekFourBase: sum(sourceRows, 'backInWeekFourBase'),
			returning: sum(sourceRows, 'returning'),
			weeks: weekSeries(weekRows, thisWeek),
		};
		return {asOf, bars: KILL_CRITERIA_BARS, total, sources};
	}
}

function sum(rows: SourceRow[], key: keyof Omit<SourceRow, 'source'>): number {
	return rows.reduce((total, row) => total + row[key], 0);
}

/** Every week from the first one with a count to `thisWeek`, adding up rows that share a week. */
function weekSeries(rows: OperatorWeekCounts[], thisWeek: string): OperatorWeekCounts[] {
	if (rows.length === 0) return [];
	const byWeek = new Map<string, OperatorWeekCounts>();
	for (const {week, signUps, activated} of rows) {
		const counts = byWeek.get(week) ?? {week, signUps: 0, activated: 0};
		counts.signUps += signUps;
		counts.activated += activated;
		byWeek.set(week, counts);
	}
	const weeks = [...byWeek.keys()].sort();
	const last = weeks[weeks.length - 1] > thisWeek ? weeks[weeks.length - 1] : thisWeek;
	const series: OperatorWeekCounts[] = [];
	for (let week = weeks[0]; week <= last; week = addWeek(week)) {
		series.push(byWeek.get(week) ?? {week, signUps: 0, activated: 0});
	}
	return series;
}

function mondayOf(day: string): string {
	const date = new Date(`${day}T00:00:00.000Z`);
	date.setUTCDate(date.getUTCDate() - ((date.getUTCDay() + 6) % 7));
	return date.toISOString().slice(0, 10);
}

function addWeek(week: string): string {
	return new Date(Date.parse(`${week}T00:00:00.000Z`) + WEEK_MS).toISOString().slice(0, 10);
}
