import {Injectable} from '@nestjs/common';
import {InjectDataSource} from '@nestjs/typeorm';
import {
	type AiCallKind,
	BANK_LIST,
	type OperatorAiSpend,
	type OperatorBankLayouts,
	type OperatorBankRequests,
	type OperatorBanks,
	type OperatorLayoutMisses,
	bankNameKey,
	bankNameSpelling,
} from '@wisp/contracts';
import {DataSource} from 'typeorm';

import {ConfigurationService} from '@core/config/config.service';
import {APP_TIME_ZONE, dateInAppTimeZone} from '@core/time/app-time-zone';
import {Clock} from '@core/time/clock';

const LISTED_BANKS = new Map(BANK_LIST.map((bank) => [bank.id, bank]));

/** Rows from counted accounts only, so the owner's and test accounts don't move the bank lists. */
const COUNTED_JOIN = `JOIN accounts a ON a."id" = t."accountId" AND NOT a."notCounted"`;

/** The stats page's AI spend and bank panels. */
@Injectable()
export class OperatorPanelsService {
	constructor(
		@InjectDataSource() private readonly dataSource: DataSource,
		private readonly clock: Clock,
		private readonly configurationService: ConfigurationService,
	) {}

	async aiSpend(): Promise<OperatorAiSpend> {
		const {periodStart, periodEnd} = creditPeriod(
			dateInAppTimeZone(this.clock.now()),
			this.configurationService.get('AI_CREDIT_RENEWAL_DAY'),
		);
		const rows = await this.dataSource.query<
			{kind: AiCallKind; calls: number; costUsd: string; unpriced: number}[]
		>(
			`SELECT "kind", count(*)::int AS "calls", COALESCE(sum("costUsd"), 0) AS "costUsd",
				(count(*) FILTER (WHERE "costUsd" IS NULL))::int AS "unpriced"
			FROM ai_usage_records
			WHERE ("createdAt" AT TIME ZONE '${APP_TIME_ZONE}')::date BETWEEN $1::date AND $2::date
			GROUP BY "kind"`,
			[periodStart, periodEnd],
		);
		const kinds = rows
			.map(({kind, calls, costUsd}) => ({kind, calls, costUsd: Number(costUsd)}))
			.sort((a, b) => b.costUsd - a.costUsd || a.kind.localeCompare(b.kind));
		return {
			periodStart,
			periodEnd,
			creditUsd: this.configurationService.get('AI_CREDIT_USD'),
			spentUsd: kinds.reduce((sum, {costUsd}) => sum + costUsd, 0),
			unpricedCalls: rows.reduce((sum, {unpriced}) => sum + unpriced, 0),
			kinds,
		};
	}

	async banks(): Promise<OperatorBanks> {
		const [requests, layouts, misses] = await Promise.all([this.requests(), this.layouts(), this.misses()]);
		return {requests, layouts, misses};
	}

	/** Grouped by the name as typed, ignoring case and spacing, under its first spelling. */
	private async requests(): Promise<OperatorBankRequests[]> {
		const rows = await this.dataSource.query<{bankName: string; country: string; accountId: string}[]>(
			`SELECT t."bankName", t."country", t."accountId" FROM bank_requests t ${COUNTED_JOIN} ORDER BY t."createdAt"`,
		);
		const banks = new Map<
			string,
			{bank: string; countries: Set<string>; requests: number; accounts: Set<string>}
		>();
		for (const row of rows) {
			const key = bankNameKey(row.bankName);
			const bank = banks.get(key) ?? {
				bank: bankNameSpelling(row.bankName),
				countries: new Set(),
				requests: 0,
				accounts: new Set(),
			};
			bank.countries.add(row.country);
			bank.requests++;
			bank.accounts.add(row.accountId);
			banks.set(key, bank);
		}
		return [...banks.values()]
			.map(({bank, countries, requests, accounts}) => ({
				bank,
				countries: [...countries].sort(),
				requests,
				accounts: accounts.size,
			}))
			.sort((a, b) => b.requests - a.requests || a.bank.localeCompare(b.bank));
	}

	/** Grouped by the picked bank's listed name, or the owner's name for a bank the app doesn't list. */
	private async layouts(): Promise<OperatorBankLayouts[]> {
		const rows = await this.dataSource.query<{bankId: string | null; bankName: string; accountId: string}[]>(
			`SELECT t."bankId", t."bankName", t."accountId" FROM bank_import_layouts t ${COUNTED_JOIN} ORDER BY t."createdAt"`,
		);
		const banks = new Map<string, {bank: string; layouts: number; accounts: Set<string>}>();
		for (const row of rows) {
			const label = (row.bankId && LISTED_BANKS.get(row.bankId)?.name) || bankNameSpelling(row.bankName);
			const key = bankNameKey(label);
			const bank = banks.get(key) ?? {bank: label, layouts: 0, accounts: new Set()};
			bank.layouts++;
			bank.accounts.add(row.accountId);
			banks.set(key, bank);
		}
		return [...banks.values()]
			.map(({bank, layouts, accounts}) => ({bank, layouts, accounts: accounts.size}))
			.sort((a, b) => b.layouts - a.layouts || a.bank.localeCompare(b.bank));
	}

	private async misses(): Promise<OperatorLayoutMisses[]> {
		const rows = await this.dataSource.query<{bankId: string; misses: number; accounts: number; lastOn: string}[]>(
			`SELECT t."bankId", count(*)::int AS "misses", count(DISTINCT t."accountId")::int AS "accounts",
				to_char(max(t."createdAt" AT TIME ZONE '${APP_TIME_ZONE}'), 'YYYY-MM-DD') AS "lastOn"
			FROM bank_import_layout_misses t ${COUNTED_JOIN}
			GROUP BY t."bankId"
			ORDER BY "misses" DESC, t."bankId"`,
		);
		return rows.map((row) => ({...row, bank: LISTED_BANKS.get(row.bankId)?.name ?? row.bankId}));
	}
}

/** The credit period `today` falls in: from the last renewal day on or before it through the day before the next. */
function creditPeriod(today: string, renewalDay: number): {periodStart: string; periodEnd: string} {
	const [year, month, day] = today.split('-').map(Number);
	const start = new Date(Date.UTC(year, month - 1 - (day < renewalDay ? 1 : 0), renewalDay));
	const end = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, renewalDay - 1));
	const iso = (date: Date) => date.toISOString().slice(0, 10);
	return {periodStart: iso(start), periodEnd: iso(end)};
}
