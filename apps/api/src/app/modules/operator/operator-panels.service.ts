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
	type StoredBankRequestFileType,
	bankNameKey,
	bankNameSpelling,
	isPdfOnly,
} from '@wisp/contracts';
import {DataSource} from 'typeorm';

import {aiCreditPeriod, aiUsageInPeriodSql} from '@core/anthropic/ai-credit-period';
import {ConfigurationService} from '@core/config/config.service';
import {APP_TIME_ZONE, dateInAppTimeZone} from '@core/time/app-time-zone';
import {Clock} from '@core/time/clock';

const LISTED_BANKS = new Map(BANK_LIST.map((bank) => [bank.id, bank]));

const COUNTED_OWNER = 'a."id" = t."accountId" AND NOT a."notCounted"';

@Injectable()
export class OperatorPanelsService {
	constructor(
		@InjectDataSource() private readonly dataSource: DataSource,
		private readonly clock: Clock,
		private readonly configurationService: ConfigurationService,
	) {}

	async aiSpend(): Promise<OperatorAiSpend> {
		const {periodStart, periodEnd} = aiCreditPeriod(dateInAppTimeZone(this.clock.now()));
		const rows = await this.dataSource
			.createQueryBuilder()
			.select('t."kind"', 'kind')
			.addSelect('count(*)::int', 'calls')
			.addSelect('COALESCE(sum(t."costUsd"), 0)', 'costUsd')
			.addSelect('(count(*) FILTER (WHERE t."costUsd" IS NULL))::int', 'unpriced')
			.from('ai_usage_records', 't')
			.where(aiUsageInPeriodSql('t."createdAt"', ':periodStart', ':periodEnd'), {periodStart, periodEnd})
			.groupBy('t."kind"')
			.getRawMany<{kind: AiCallKind; calls: number; costUsd: string; unpriced: number}>();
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

	private async requests(): Promise<OperatorBankRequests[]> {
		const rows = await this.counted('bank_requests')
			.select(['t."bankName"', 't."country"', 't."fileTypes"', 't."accountId"'])
			.orderBy('t."createdAt"')
			.getRawMany<{
				bankName: string;
				country: string;
				fileTypes: StoredBankRequestFileType[];
				accountId: string;
			}>();
		const banks = new Map<
			string,
			{
				bank: string;
				countries: Set<string>;
				requests: number;
				accounts: Set<string>;
				pdfOnlyAccounts: Set<string>;
			}
		>();
		for (const row of rows) {
			const key = bankNameKey(row.bankName);
			const bank = banks.get(key) ?? {
				bank: bankNameSpelling(row.bankName),
				countries: new Set(),
				requests: 0,
				accounts: new Set(),
				pdfOnlyAccounts: new Set(),
			};
			bank.countries.add(row.country);
			bank.requests++;
			bank.accounts.add(row.accountId);
			if (isPdfOnly(row.fileTypes)) bank.pdfOnlyAccounts.add(row.accountId);
			banks.set(key, bank);
		}
		return [...banks.values()]
			.map(({bank, countries, requests, accounts, pdfOnlyAccounts}) => ({
				bank,
				countries: [...countries].sort(),
				requests,
				accounts: accounts.size,
				pdfOnlyAccounts: pdfOnlyAccounts.size,
			}))
			.sort((a, b) => b.requests - a.requests || a.bank.localeCompare(b.bank));
	}

	private async layouts(): Promise<OperatorBankLayouts[]> {
		const rows = await this.counted('bank_import_layouts')
			.select(['t."bankId"', 't."bankName"', 't."accountId"'])
			.orderBy('t."createdAt"')
			.getRawMany<{bankId: string | null; bankName: string; accountId: string}>();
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
		const rows = await this.counted('bank_import_layout_misses')
			.select('t."bankId"', 'bankId')
			.addSelect('count(*)::int', 'misses')
			.addSelect('count(DISTINCT t."accountId")::int', 'accounts')
			.addSelect(`to_char(max(t."createdAt" AT TIME ZONE '${APP_TIME_ZONE}'), 'YYYY-MM-DD')`, 'lastOn')
			.groupBy('t."bankId"')
			.orderBy('"misses"', 'DESC')
			.addOrderBy('t."bankId"')
			.getRawMany<{bankId: string; misses: number; accounts: number; lastOn: string}>();
		return rows.map((row) => ({...row, bank: LISTED_BANKS.get(row.bankId)?.name ?? row.bankId}));
	}

	private counted(table: string) {
		return this.dataSource.createQueryBuilder().from(table, 't').innerJoin('accounts', 'a', COUNTED_OWNER);
	}
}
