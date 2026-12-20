import {BadRequestException, Injectable, NotFoundException} from '@nestjs/common';
import type {DateRange, ReportPeriodQuery, ReportScopeQuery} from '@wisp/contracts';
import {DataSource, EntityManager} from 'typeorm';

import type {Account} from '@modules/account/account.entity';

import {
	BANKING_ACCOUNT_NOT_FOUND,
	PERIOD_SPENDING_FUTURE_PERIOD,
	REPORT_HIDDEN_ACCOUNT,
} from '../api/constants/banking-messages.constants';
import {sqlHiddenAccount} from '../bank-transaction-row-rules';
import {
	CALENDAR_MONTHS,
	type Calendar,
	type PeriodGrid,
	calendarGrid,
	periodEndIn,
	periodGrid,
} from '../summary/calendar';
import {
	type AccountCoverage,
	type ComparedStarts,
	type Report,
	type ScopedReport,
	commonDayReport,
	comparedPeriodStarts,
	usualPeriodStarts,
} from '../summary/report-scope';
import {type CoverageOwner, type CoveredDays, DataCoverageService} from './data-coverage.service';

export type ReportOwner = CoverageOwner & Pick<Account, 'monthStartDay'>;

export function reportCalendar(owner: ReportOwner, scope: ReportScopeQuery | undefined): Calendar {
	return scope ? {monthStartDay: owner.monthStartDay} : CALENDAR_MONTHS;
}

export function scopePeriod(scope: ReportScopeQuery | undefined): ReportPeriodQuery | undefined {
	if (!scope?.interval || !scope.period) return undefined;
	return {interval: scope.interval, period: scope.period, to: scope.to};
}

export type PeriodKeys = keyof ReportPeriodQuery;

export function askedPeriod<Query extends Partial<ReportPeriodQuery>>(
	query: Query,
	scope: ReportScopeQuery | undefined,
): Query & ReportPeriodQuery {
	const {interval, period, to} = scopePeriod(scope) ?? query;
	return {...query, interval: interval!, period: period!, to};
}

export function reportPeriod(
	scope: ReportScopeQuery | undefined,
	calendar: Calendar,
	asOf: string,
	day: string,
): {grid: PeriodGrid; start: string; end: string} {
	const asked = scopePeriod(scope);
	const grid = asked ? periodGrid(asked, calendar) : calendarGrid('month', calendar);
	const start = grid.startOf(asked?.period ?? day);
	if (asked && start > asOf) throw new BadRequestException(PERIOD_SPENDING_FUTURE_PERIOD);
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

@Injectable()
export class ReportScopeService {
	constructor(
		private readonly dataSource: DataSource,
		private readonly dataCoverageService: DataCoverageService,
	) {}

	async allShown(
		owner: CoverageOwner,
		asOf: string,
		manager: EntityManager = this.dataSource.manager,
	): Promise<ScopedReport> {
		return commonDayReport(await this.shownAccounts(owner, asOf, manager), asOf, CALENDAR_MONTHS);
	}

	async scoped(
		owner: ReportOwner,
		scope: ReportScopeQuery | undefined,
		asOf: string,
		manager: EntityManager = this.dataSource.manager,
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
			if (hidden < unknown.length) throw new NotFoundException(BANKING_ACCOUNT_NOT_FOUND);
			throw new BadRequestException(REPORT_HIDDEN_ACCOUNT);
		}
		return commonDayReport(
			shown.filter(({bankAccountId}) => chosen.has(bankAccountId)),
			asOf,
			calendar,
		);
	}

	private async shownAccounts(owner: CoverageOwner, asOf: string, manager: EntityManager) {
		const {accounts} = await this.dataCoverageService.findCovered(owner, asOf, manager);
		return coverageList(accounts);
	}

	findUsualPeriods(accountId: string, report: Report, grid: PeriodGrid, start: string): Promise<string[]> {
		return usualPeriodStarts(report, grid, start, (periods) => this.findStoredPeriods(accountId, report, periods));
	}

	findComparedPeriods(accountId: string, report: Report, grid: PeriodGrid, start: string): Promise<ComparedStarts> {
		return comparedPeriodStarts(report, grid, start, (periods) =>
			this.findStoredPeriods(accountId, report, periods),
		);
	}

	async findStoredPeriods(
		accountId: string,
		report: Pick<Report, 'bankAccountIds'>,
		periods: readonly DateRange[],
		manager: EntityManager = this.dataSource.manager,
	): Promise<Set<string>> {
		const rows = await manager.query<Array<{from: string}>>(
			`SELECT to_char(period."from", 'YYYY-MM-DD') AS "from" FROM unnest($3::date[], $4::date[]) period("from", "to")
			WHERE EXISTS (
				SELECT 1 FROM "bank_transactions" "transaction"
				JOIN "bank_accounts" bank_account ON bank_account."id" = "transaction"."bankAccountId"
				JOIN "bank_connections" connection ON connection."id" = bank_account."bankConnectionId"
				WHERE connection."accountId" = $1 AND bank_account."id" = ANY($2::uuid[])
					AND "transaction"."date" BETWEEN period."from" AND period."to"
			)`,
			[accountId, report.bankAccountIds, periods.map(({from}) => from), periods.map(({to}) => to)],
		);
		return new Set(rows.map((row) => row.from));
	}

	private async countHidden(owner: CoverageOwner, bankAccountIds: string[], manager: EntityManager): Promise<number> {
		const [{count}] = await manager.query<[{count: number}]>(
			`SELECT COUNT(*)::int AS "count" FROM "bank_accounts" bank_account
			JOIN "bank_connections" connection ON connection."id" = bank_account."bankConnectionId"
			WHERE connection."accountId" = $1 AND bank_account."id" = ANY($2::uuid[]) AND ${sqlHiddenAccount('bank_account')}`,
			[owner.id, bankAccountIds],
		);
		return count;
	}
}

function coverageList(accounts: CoveredDays['accounts']): AccountCoverage[] {
	return [...accounts].map(([bankAccountId, ranges]) => ({bankAccountId, ranges}));
}
