import type {BankTransaction as BankTransactionResponse} from '@wisp/contracts';
import type TestAgent from 'supertest/lib/agent';

import type {AiUsageRecord} from '@core/anthropic/ai-usage-record.entity';
import {
	BANK_TRANSACTION_CATEGORIZATION_QUEUE,
	RECONCILE_BANK_TRANSACTION_CATEGORIZATION_JOB,
} from '@modules/banking/categorization/categorization-queue.constants';
import {CategorizationScheduler} from '@modules/banking/categorization/categorization-scheduler.service';
import {BankSyncCapabilityService} from '@modules/banking/connections/bank-sync-capability.service';

import {type CamtEntry, camt053} from '../fixtures/statement-file.fixture';
import {getApp} from '../setup/e2e.setup';
import {importFile} from './import-utils';
import type {JobRef} from './job-utils';

export const HOURLY_SWEEP: JobRef = {
	queue: BANK_TRANSACTION_CATEGORIZATION_QUEUE,
	job: RECONCILE_BANK_TRANSACTION_CATEGORIZATION_JOB,
};

export type CategorizedRow = Pick<BankTransactionResponse, 'description' | 'categoryStatus' | 'categoryWaitingUntil'>;

export function runStartUpSweep(): Promise<void> {
	return getApp().get(CategorizationScheduler).reconcilePendingTransactions();
}

export function setBankSync(accountId: string, enabled: boolean): Promise<void> {
	return getApp().get(BankSyncCapabilityService).setBankSync(accountId, enabled);
}

export function modelSpend(accountId: string | null, costUsd: string, createdAt: Date): Partial<AiUsageRecord> {
	return {
		accountId,
		kind: 'CATEGORIZE',
		model: 'claude-haiku-5-5',
		inputTokens: 0,
		cacheReadTokens: 0,
		cacheWriteTokens: 0,
		outputTokens: 0,
		searches: 0,
		costUsd,
		createdAt,
	};
}

export async function importEntries(agent: TestAgent, iban: string, entries: CamtEntry[]): Promise<void> {
	await importFile(agent, Buffer.from(camt053([{iban, entries}])));
}

export function importShopRows(agent: TestAgent, iban: string, days: readonly string[]): Promise<void> {
	return importEntries(
		agent,
		iban,
		days.map((day) => ({
			amount: '10.00',
			indicator: 'DBIT',
			bookingDate: day,
			info: `Example Shop ${day}`,
		})),
	);
}

export async function listedRows(agent: TestAgent): Promise<BankTransactionResponse[]> {
	return (await agent.get('/bank-transactions').expect(200)).body.transactions as BankTransactionResponse[];
}

export async function categorizationOf(agent: TestAgent): Promise<CategorizedRow[]> {
	return (await listedRows(agent))
		.map(({description, categoryStatus, categoryWaitingUntil}) => ({
			description,
			categoryStatus,
			categoryWaitingUntil,
		}))
		.sort((first, second) => (second.description ?? '').localeCompare(first.description ?? ''));
}

export function allCompleted(rows: readonly Pick<BankTransactionResponse, 'categoryStatus'>[]): boolean {
	return rows.every(({categoryStatus}) => categoryStatus === 'COMPLETED');
}

export function completedOrWaiting(rows: readonly CategorizedRow[]): boolean {
	return rows.every(
		({categoryStatus, categoryWaitingUntil}) => categoryStatus === 'COMPLETED' || categoryWaitingUntil !== null,
	);
}
