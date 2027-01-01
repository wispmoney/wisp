import {Injectable} from '@nestjs/common';
import {
	type BalanceTrendInterval,
	type DateRange,
	MAX_RANGE_PERIODS,
	type PeriodInterval,
	type PeriodScopable,
	type ReportPeriodQuery,
	type ReportScope,
	type ReportScopeQuery,
} from '@wisp/contracts';
import {DataSource, EntityManager} from 'typeorm';

import {rawQuery} from '@core/database/raw-query';
import {invalidRequest} from '@core/errors/wisp.error';
import {earlierDate, laterDate} from '@core/time/days';
import type {Account} from '@modules/account/account.entity';

import {BankAccount} from '../bank-account.entity';
import {sqlHiddenAccount} from '../bank-transaction-row-rules';
import {bankAccountNotFound, reportError} from '../errors/banking.error';
import {ownedBankAccountSql} from '../owned-rows-sql';
import {CALENDAR_MONTHS, type Calendar, type PeriodGrid, calendarGrid, periodEndIn, periodGrid} from './calendar';
import {type CoverageOwner, type CoveredDays, DataCoverageService} from './data-coverage.service';
import type {OneReading} from './one-reading';
import {
	type AccountCoverage,
	type ComparedStarts,
	type Report,
	type ScopedReport,
	commonDayReport,
	compareReportPeriod,
	comparedPeriodStarts,
	lastCountedDay,
	usualPeriodStarts,
} from './report-scope';
import type {ComparedPeriod} from './spending-comparison';

export const RANGE_BACKWARDS = "The end date can't be before the start date.";
const PERIOD_IN_FUTURE = "The period can't start after the given date.";

export type ReportOwner = CoverageOwner & Pick<Account, 'monthStartDay'>;

export function reportCalendar(owner: ReportOwner, scope: ReportScopeQuery | undefined): Calendar {
	return scope ? {monthStartDay: owner.monthStartDay} : CALENDAR_MONTHS;
}

function scopePeriod(scope: ReportScopeQuery | undefined): ReportPeriodQuery | undefined {
	if (!scope?.interval || !scope.period) return undefined;
	return {interval: scope.interval, period: scope.period, to: scope.to};
}

export function rangeRefusal(
	scope: ReportScopeQuery | undefined,
	{interval, from, to, asOf}: {interval: BalanceTrendInterval; from: string; to: string; asOf: string},
) {
	if (from > to) return invalidRequest([{field: 'to', rule: RANGE_BACKWARDS}]);
	if (to > asOf) return invalidRequest([{field: 'to', rule: "The end date can't be after the given date."}]);
	const rule = `A report by ${interval} can cover at most ${MAX_RANGE_PERIODS[interval]} ${interval}s, counting partial ones.`;
	return invalidRequest([{field: scopePeriod(scope) ? 'interval' : 'from', rule}]);
}

export type PeriodKeys = keyof ReportPeriodQuery;

export type AskedPeriod = {
	interval: PeriodInterval;
	start: string;
	end: string;
	bankAccountIds: readonly string[];
	lastCoveredDay: string | null;
	missingDays: ScopedReport['missingDays'];
	lastCountedDay(): Promise<string | null>;
	compare(): Promise<ComparedPeriod>;
	describe(oldestStart?: string): ReportScope;
};

export function reportPeriod(
	scope: ReportScopeQuery | undefined,
	calendar: Calendar,
	asOf: string,
	day: string,
): {grid: PeriodGrid; start: string; end: string} {
	const asked = scopePeriod(scope);
	const grid = asked ? periodGrid(asked, calendar) : calendarGrid('month', calendar);
	const start = grid.startOf(asked?.period ?? day);
	if (asked && start > asOf) throw invalidRequest([{field: 'scope.period', rule: PERIOD_IN_FUTURE}]);
	return {grid, start, end: periodEndIn(grid, start)};
}

export function chartRange(
	{from, to, asOf}: {from?: string; to?: string; asOf: string},
	scope: ReportScopeQuery | undefined,
	calendar: Calendar,
): {from: string; to: string; first?: string} {
	if (!scopePeriod(scope)) return {from: from!, to: to!};
	const {start, end} = reportPeriod(scope, calendar, asOf, asOf);
	return {from: start, to: end < asOf ? end : asOf, first: start};
}

export function listedDays(
	report: ScopedReport,
	scope: ReportScopeQuery,
	{from, to}: {from?: string; to?: string},
	asOf: string,
): {dates: {from?: string; to: string} | null; scope: ReportScope} {
	const inScope = scopePeriod(scope) ? reportPeriod(scope, report.calendar, asOf, asOf) : undefined;
	const start = inScope?.start ?? from;
	const end = inScope?.end ?? asOf;
	const listed = {
		start: start === undefined ? null : laterDate(from ?? start, start),
		end: earlierDate(to ?? end, end),
	};
	const {through} = report.count(listed);
	return {
		dates: through === null ? null : {from: listed.start ?? undefined, to: through},
		scope: report.describe(listed),
	};
}

@Injectable()
export class ReportScopeService {
	constructor(
		private readonly dataSource: DataSource,
		private readonly dataCoverageService: DataCoverageService,
	) {}

	async askedPeriod(
		owner: ReportOwner,
		{scope, asOf, ...own}: PeriodScopable<ReportPeriodQuery & {asOf: string}, PeriodKeys>,
		reading: OneReading,
		futureRule = PERIOD_IN_FUTURE,
	): Promise<AskedPeriod> {
		const inScope = scopePeriod(scope);
		const asked = inScope ?? (own as ReportPeriodQuery);
		const grid = periodGrid(asked, reportCalendar(owner, scope));
		const start = grid.startOf(asked.period);
		if (start > asOf) throw invalidRequest([{field: inScope ? 'scope.period' : 'period', rule: futureRule}]);
		const period = {start, end: periodEndIn(grid, start)};
		const report = await this.scoped(owner, scope, asOf, reading);
		const findStored = (periods: readonly DateRange[]) =>
			this.findStoredPeriods(owner.id, report, periods, reading);
		return {
			interval: grid.interval,
			...period,
			bankAccountIds: report.bankAccountIds,
			lastCoveredDay: report.lastCoveredDay,
			missingDays: report.missingDays,
			lastCountedDay: () => lastCountedDay(report, period, findStored),
			compare: () => compareReportPeriod(report, {grid, period: asked.period, asOf}, findStored),
			describe: (oldestStart) => report.describe(period, oldestStart),
		};
	}

	async allShown(owner: CoverageOwner, asOf: string, manager: EntityManager): Promise<ScopedReport> {
		return commonDayReport(await this.shownAccounts(owner, asOf, manager), asOf, CALENDAR_MONTHS);
	}

	async scoped(
		owner: ReportOwner,
		scope: ReportScopeQuery | undefined,
		asOf: string,
		manager: EntityManager,
	): Promise<ScopedReport> {
		if (!scope) return this.allShown(owner, asOf, manager);
		const shown = await this.shownAccounts(owner, asOf, manager);
		const calendar = reportCalendar(owner, scope);
		if (!scope.bankAccountIds) return commonDayReport(shown, asOf, calendar);

		// PostgreSQL: writes a UUID in lower case.
		const chosen = new Set(scope.bankAccountIds.map((id) => id.toLowerCase()));
		const unknown = [...chosen].filter((id) => !shown.some(({bankAccountId}) => bankAccountId === id));
		if (unknown.length > 0) {
			const hidden = await this.countHidden(owner, unknown, manager);
			if (hidden < unknown.length) throw bankAccountNotFound();
			throw reportError(400, 'hidden_account_in_report');
		}
		return commonDayReport(
			shown.filter(({bankAccountId}) => chosen.has(bankAccountId)),
			asOf,
			calendar,
		);
	}

	async balances(owner: ReportOwner, scope: ReportScopeQuery | undefined, asOf: string): Promise<ScopedReport> {
		const [named, ...others] = new Set(scope?.bankAccountIds?.map((id) => id.toLowerCase()));
		if (!named || others.length > 0) return this.scoped(owner, scope, asOf, this.dataSource.manager);
		const account = await this.dataCoverageService.findNamedAccount(owner, named, asOf);
		if (!account) throw bankAccountNotFound();
		return commonDayReport([account], asOf, reportCalendar(owner, scope));
	}

	private async shownAccounts(owner: CoverageOwner, asOf: string, manager: EntityManager) {
		const {accounts} = await this.dataCoverageService.findCovered(owner, asOf, manager);
		return coverageList(accounts);
	}

	findUsualPeriods(
		accountId: string,
		report: Report,
		grid: PeriodGrid,
		start: string,
		reading: OneReading,
	): Promise<string[]> {
		return usualPeriodStarts(report, grid, start, (periods) =>
			this.findStoredPeriods(accountId, report, periods, reading),
		);
	}

	findComparedPeriods(
		accountId: string,
		report: Report,
		grid: PeriodGrid,
		start: string,
		reading: OneReading,
	): Promise<ComparedStarts> {
		return comparedPeriodStarts(report, grid, start, (periods) =>
			this.findStoredPeriods(accountId, report, periods, reading),
		);
	}

	async findStoredPeriods(
		accountId: string,
		report: Pick<Report, 'bankAccountIds'>,
		periods: readonly DateRange[],
		reading: OneReading,
	): Promise<Set<string>> {
		const {rows} = await rawQuery<{from: string}>(
			reading,
			`SELECT to_char(period."from", 'YYYY-MM-DD') AS "from" FROM unnest($3::date[], $4::date[]) period("from", "to")
			WHERE EXISTS (
				SELECT 1 FROM "bank_transactions" "transaction"
				WHERE ${ownedBankAccountSql('$1', '"transaction"."bankAccountId"')}
					AND "transaction"."bankAccountId" = ANY($2::uuid[])
					AND "transaction"."date" BETWEEN period."from" AND period."to"
			)`,
			[accountId, report.bankAccountIds, periods.map(({from}) => from), periods.map(({to}) => to)],
		);
		return new Set(rows.map((row) => row.from));
	}

	private async countHidden(owner: CoverageOwner, bankAccountIds: string[], manager: EntityManager): Promise<number> {
		return manager
			.getRepository(BankAccount)
			.createQueryBuilder('bank_account')
			.where(ownedBankAccountSql(':ownerId', 'bank_account."id"'), {ownerId: owner.id})
			.andWhere('bank_account.id = ANY(:bankAccountIds::uuid[])', {bankAccountIds})
			.andWhere(sqlHiddenAccount('bank_account'))
			.getCount();
	}
}

function coverageList(accounts: CoveredDays['accounts']): AccountCoverage[] {
	return [...accounts].map(([bankAccountId, ranges]) => ({bankAccountId, ranges}));
}
