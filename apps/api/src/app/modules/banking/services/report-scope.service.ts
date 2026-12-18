import {BadRequestException, Injectable, NotFoundException} from '@nestjs/common';
import type {DateRange, ReportScopeQuery} from '@wisp/contracts';
import {DataSource} from 'typeorm';

import type {Account} from '@modules/account/account.entity';

import {BANKING_ACCOUNT_NOT_FOUND, REPORT_HIDDEN_ACCOUNT} from '../api/constants/banking-messages.constants';
import {CALENDAR_MONTHS, type Calendar} from '../summary/calendar';
import {
	type Report,
	type ScopedReport,
	commonDayReport,
	monthPeriod,
	ownerWideReport,
	usualMonths,
} from '../summary/report-scope';
import {type CoverageOwner, DataCoverageService} from './data-coverage.service';

export type ReportOwner = CoverageOwner & Pick<Account, 'monthStartDay'>;

/** The months a report counts: the owner's with a report scope, calendar months without one. */
export function reportCalendar(owner: ReportOwner, scope: ReportScopeQuery | undefined): Calendar {
	return scope ? {monthStartDay: owner.monthStartDay} : CALENDAR_MONTHS;
}

@Injectable()
export class ReportScopeService {
	constructor(
		private readonly dataSource: DataSource,
		private readonly dataCoverageService: DataCoverageService,
	) {}

	async ownerWide(owner: CoverageOwner, asOf: string): Promise<Report> {
		return ownerWideReport(await this.dataCoverageService.findCoveredDays(owner, asOf), asOf);
	}

	async scoped(owner: ReportOwner, scope: ReportScopeQuery, asOf: string): Promise<ScopedReport> {
		const {accounts} = await this.dataCoverageService.findCovered(owner, asOf);
		const shown = [...accounts].map(([bankAccountId, ranges]) => ({bankAccountId, ranges}));
		const calendar = reportCalendar(owner, scope);
		if (!scope.bankAccountIds) return commonDayReport(shown, asOf, calendar);

		// Validation takes a UUID in either case; PostgreSQL writes it in lower case.
		const chosen = new Set(scope.bankAccountIds.map((id) => id.toLowerCase()));
		const unknown = [...chosen].filter((id) => !accounts.has(id));
		if (unknown.length > 0) {
			const hidden = await this.countHidden(owner, unknown);
			if (hidden < unknown.length) throw new NotFoundException(BANKING_ACCOUNT_NOT_FOUND);
			throw new BadRequestException(REPORT_HIDDEN_ACCOUNT);
		}
		return commonDayReport(
			shown.filter(({bankAccountId}) => chosen.has(bankAccountId)),
			asOf,
			calendar,
		);
	}

	findUsualMonths(accountId: string, report: Report, month: string): Promise<string[]> {
		return usualMonths(report, month, async (months) => {
			const stored = await this.findStoredPeriods(
				accountId,
				report,
				months.map((earlier) => {
					const {start, end} = monthPeriod(earlier, report.calendar);
					return {from: start, to: end};
				}),
			);
			return new Set([...stored].map((start) => start.slice(0, 7)));
		});
	}

	async findStoredPeriods(
		accountId: string,
		report: Pick<Report, 'bankAccountIds'>,
		periods: readonly DateRange[],
	): Promise<Set<string>> {
		const rows = await this.dataSource.manager.query<Array<{from: string}>>(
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

	private async countHidden(owner: CoverageOwner, bankAccountIds: string[]): Promise<number> {
		const [{count}] = await this.dataSource.manager.query<[{count: number}]>(
			`SELECT COUNT(*)::int AS "count" FROM "bank_accounts" bank_account
			JOIN "bank_connections" connection ON connection."id" = bank_account."bankConnectionId"
			WHERE connection."accountId" = $1 AND bank_account."id" = ANY($2::uuid[]) AND bank_account."isHidden"`,
			[owner.id, bankAccountIds],
		);
		return count;
	}
}
