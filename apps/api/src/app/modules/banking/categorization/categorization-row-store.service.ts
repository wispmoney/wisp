import {Injectable} from '@nestjs/common';
import {InjectRepository} from '@nestjs/typeorm';
import type {BankTransactionCategorizationSource} from '@wisp/contracts';
import {In, IsNull, Repository} from 'typeorm';

import {transactionBank} from '../bank-identity';
import {BankTransaction} from '../bank-transaction.entity';
import {chunkArray} from '../banking.utils';
import {
	createBankTransactionCategorizationInputHash,
	toBankTransactionCategorizationInput,
} from './bank-transaction-categorization-input';
import {
	BankTransactionCategorizationProviderError,
	BankTransactionCategorizationUnavailableError,
} from './bank-transaction-categorization.provider';
import {BankTransactionCategorizationInput} from './bank-transaction-categorization.types';
import {
	CategoryFieldsUpdate,
	aiCategorizationOffSql,
	claimableCondition,
	isCounterpartyPayment,
	modelCategorizableSql,
	modelClaimRenewalValues,
	modelClaimValues,
	modelCompletionValues,
	modelFailureValues,
	skippedValues,
} from './category-fields';

export type ClaimedTransaction = {
	transaction: BankTransaction;
	input: BankTransactionCategorizationInput;
	inputHash: string;
};

export type CompletionValues = Parameters<typeof modelCompletionValues>[0];

const REFRESH_CONCURRENCY = 5;
const MAX_ERROR_LENGTH = 500;

@Injectable()
export class CategorizationRowStore {
	constructor(
		@InjectRepository(BankTransaction)
		private readonly repository: Repository<BankTransaction>,
	) {}

	loadBatch(ids: readonly string[]): Promise<BankTransaction[]> {
		return this.repository.find({where: {id: In([...ids])}, relations: {bankAccount: {bankConnection: true}}});
	}

	async prepare(
		transactions: readonly BankTransaction[],
	): Promise<{prepared: ClaimedTransaction[]; error?: unknown}> {
		const prepared: ClaimedTransaction[] = [];
		let error: unknown;
		for (const chunk of chunkArray(transactions, REFRESH_CONCURRENCY)) {
			for (const result of await Promise.allSettled(chunk.map((transaction) => this.prepareRow(transaction)))) {
				if (result.status === 'rejected') error ??= result.reason;
				else if (result.value) prepared.push(result.value);
			}
		}
		return {prepared, error};
	}

	async claim(prepared: readonly ClaimedTransaction[]): Promise<ClaimedTransaction[]> {
		if (prepared.length === 0) return [];

		const claimValues = modelClaimValues(new Date());
		const condition = claimableCondition();
		const result = await this.guardedUpdate(claimValues, claimedInputs(prepared))
			.andWhere(condition.sql, condition.parameters)
			.returning('id')
			.execute();
		const claimedIds = new Set(((result.raw ?? []) as {id: string}[]).map(({id}) => id));
		const claimed = prepared.filter(({transaction}) => claimedIds.has(transaction.id));
		for (const {transaction} of claimed) Object.assign(transaction, claimValues);
		return claimed;
	}

	async renewClaims(batch: readonly ClaimedTransaction[]): Promise<Set<string>> {
		if (batch.length === 0) return new Set();
		const renewal = modelClaimRenewalValues();
		const result = await this.heldUpdate(renewal, batch).returning('id').execute();
		const heldIds = new Set(((result.raw ?? []) as {id: string}[]).map(({id}) => id));
		for (const {transaction} of batch) if (heldIds.has(transaction.id)) Object.assign(transaction, renewal);
		return heldIds;
	}

	async leaveForOwner(batch: readonly ClaimedTransaction[], accountId: string): Promise<Set<string>> {
		if (batch.length === 0) return new Set();
		const result = await this.heldUpdate(skippedValues(), batch)
			.andWhere(aiCategorizationOffSql({forAccount: true}), {accountId})
			.returning('id')
			.execute();
		return new Set(((result.raw ?? []) as {id: string}[]).map(({id}) => id));
	}

	async handBack(batch: readonly ClaimedTransaction[]): Promise<void> {
		if (batch.length === 0) return;
		await this.heldUpdate({categoryStatus: 'PENDING', categoryUpdatedAt: new Date()}, batch).execute();
	}

	async complete(
		claimed: ClaimedTransaction,
		values: CompletionValues,
		source: BankTransactionCategorizationSource | null = 'AI',
	): Promise<boolean> {
		const completionValues = modelCompletionValues(values, source, claimed.inputHash);
		const applied = await this.updateHeld(claimed, completionValues);
		if (applied) Object.assign(claimed.transaction, completionValues);
		return applied;
	}

	async markFailed(batch: readonly ClaimedTransaction[], error: unknown): Promise<void> {
		const safeMessage = safeFailureMessage(error);
		const categoryStatus = error instanceof BankTransactionCategorizationUnavailableError ? 'PENDING' : 'FAILED';
		await Promise.all(
			batch.map(async (claimed) => {
				const values = modelFailureValues(categoryStatus, safeMessage);
				if (await this.updateHeld(claimed, values)) Object.assign(claimed.transaction, values);
			}),
		);
	}

	private async prepareRow(transaction: BankTransaction): Promise<ClaimedTransaction | null> {
		if (!isCounterpartyPayment(transaction)) return null;

		const input = toBankTransactionCategorizationInput({
			...transaction,
			aspspName: transactionBank(transaction),
		});
		const inputHash = createBankTransactionCategorizationInputHash(input);
		if (!(await this.refreshInputHash(transaction, inputHash))) return null;
		return {transaction, input, inputHash};
	}

	private async refreshInputHash(transaction: BankTransaction, inputHash: string): Promise<boolean> {
		const previousHash = transaction.categoryInputHash;
		if (previousHash === inputHash) return true;
		const result = await this.repository.update(
			{
				id: transaction.id,
				categoryInputHash: previousHash == null ? IsNull() : previousHash,
				financialEventType: IsNull(),
				categoryStatus: transaction.categoryStatus ?? IsNull(),
			},
			{categoryInputHash: inputHash},
		);
		if ((result.affected ?? 0) === 0) return false;
		transaction.categoryInputHash = inputHash;
		return true;
	}

	private guardedUpdate(values: CategoryFieldsUpdate, where: {sql: string; parameters: Record<string, unknown>}) {
		return this.repository
			.createQueryBuilder()
			.update(BankTransaction)
			.set(values)
			.where(where.sql, where.parameters)
			.andWhere(modelCategorizableSql());
	}

	private heldUpdate(values: CategoryFieldsUpdate, batch: readonly ClaimedTransaction[]) {
		return this.guardedUpdate(values, claimedInputs(batch)).andWhere(
			`"categoryStatus" = 'PROCESSING' AND ("id", "categoryUpdatedAt") IN (
				SELECT * FROM unnest(CAST(:heldIds AS uuid[]), CAST(:claimedAt AS timestamptz[]))
			)`,
			{
				heldIds: batch.map(({transaction}) => transaction.id),
				claimedAt: batch.map(({transaction}) => transaction.categoryUpdatedAt),
			},
		);
	}

	private async updateHeld(claimed: ClaimedTransaction, values: CategoryFieldsUpdate): Promise<boolean> {
		const result = await this.heldUpdate(values, [claimed]).execute();
		return (result.affected ?? 0) > 0;
	}
}

function claimedInputs(batch: readonly ClaimedTransaction[]): {sql: string; parameters: Record<string, unknown>} {
	return {
		sql: '("id", "categoryInputHash") IN (SELECT * FROM unnest(CAST(:claimedIds AS uuid[]), CAST(:claimedHashes AS text[])))',
		parameters: {
			claimedIds: batch.map(({transaction}) => transaction.id),
			claimedHashes: batch.map(({inputHash}) => inputHash),
		},
	};
}

function safeFailureMessage(error: unknown): string {
	if (error instanceof BankTransactionCategorizationUnavailableError)
		return 'Claude categorization is temporarily unavailable.';
	if (
		error instanceof BankTransactionCategorizationProviderError &&
		/^Claude (?:categorization request failed|returned an invalid)/.test(error.message)
	)
		return error.message.slice(0, MAX_ERROR_LENGTH);
	return 'Transaction categorization failed.';
}
