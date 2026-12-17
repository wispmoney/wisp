import {Injectable} from '@nestjs/common';
import {InjectRepository} from '@nestjs/typeorm';
import type {BankTransactionCategorizationSource} from '@wisp/contracts';
import {In, IsNull, Repository} from 'typeorm';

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

/** The model's answer for a row; the store adds status, source and provenance. */
export type CompletionValues = Parameters<typeof modelCompletionValues>[0];

/** Bounds the concurrent hash refreshes so a batch does not take the whole connection pool. */
const REFRESH_CONCURRENCY = 5;
const MAX_ERROR_LENGTH = 500;

/**
 * Reads and writes the categorization columns of transaction rows. Every write is guarded: it skips owner-set,
 * own-transfer and financial-event rows (see `category-fields.ts`) and rows whose input changed since they were read, so
 * a stale worker never overwrites newer data. A claim is known by its `categoryUpdatedAt`, so a worker whose row was
 * taken back to an earlier state and claimed again no longer holds it.
 */
@Injectable()
export class CategorizationRowStore {
	constructor(
		@InjectRepository(BankTransaction)
		private readonly repository: Repository<BankTransaction>,
	) {}

	loadBatch(ids: readonly string[]): Promise<BankTransaction[]> {
		return this.repository.find({where: {id: In([...ids])}, relations: {bankAccount: {bankConnection: true}}});
	}

	/**
	 * Builds each counterparty payment's input and stores its current input hash. The first refresh failure comes back
	 * with the prepared rows, so those are still categorized before the job fails and retries the rest.
	 */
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

	/** A row keeps its category, even one given for an older input, until a new one is applied. */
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

	/** A row that was deleted, became a currency exchange or an own transfer, or changed input is no longer held. */
	async renewClaims(batch: readonly ClaimedTransaction[]): Promise<Set<string>> {
		if (batch.length === 0) return new Set();
		const renewal = modelClaimRenewalValues();
		const result = await this.heldUpdate(renewal, batch).returning('id').execute();
		const heldIds = new Set(((result.raw ?? []) as {id: string}[]).map(({id}) => id));
		for (const {transaction} of batch) if (heldIds.has(transaction.id)) Object.assign(transaction, renewal);
		return heldIds;
	}

	/**
	 * Hands back the held rows of an owner who has AI categorization off, unsent and uncategorized, as the scheduler does
	 * for rows it has not queued yet. Resolves the rows it handed back.
	 */
	async leaveForOwner(batch: readonly ClaimedTransaction[], accountId: string): Promise<Set<string>> {
		if (batch.length === 0) return new Set();
		const result = await this.heldUpdate(skippedValues(), batch)
			.andWhere(aiCategorizationOffSql({forAccount: true}), {accountId})
			.returning('id')
			.execute();
		return new Set(((result.raw ?? []) as {id: string}[]).map(({id}) => id));
	}

	/** Returns held rows unsent to the pending rows, so the scheduler can stamp them waiting. */
	async handBack(batch: readonly ClaimedTransaction[]): Promise<void> {
		if (batch.length === 0) return;
		await this.heldUpdate({categoryStatus: 'PENDING', categoryUpdatedAt: new Date()}, batch).execute();
	}

	/** Resolves whether the result was applied: a guard can refuse it when the row changed since its claim. */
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

	/**
	 * A row whose call failed keeps the category it had, so a re-check never blanks a category the owner sees.
	 * Unavailable routes stay PENDING for the job retry and hourly reconciliation; ordinary failures stay FAILED for the
	 * job retry or next start.
	 */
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
		// Own transfers get their transfer category from the own-transfer rule, without a model call; the claim's guard
		// skips manual rows.
		if (!isCounterpartyPayment(transaction)) return null;

		const input = toBankTransactionCategorizationInput({
			...transaction,
			aspspName: transaction.bankAccount?.bankConnection?.aspspName,
		});
		const inputHash = createBankTransactionCategorizationInputHash(input);
		if (!(await this.refreshInputHash(transaction, inputHash))) return null;
		return {transaction, input, inputHash};
	}

	/** Stores the row's current input hash; false when a concurrent write changed the row first. */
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

	/** Only the rows the worker still holds by its own claim. */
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

/** The provider's own messages are safe to store; anything else gets a fixed one. */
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
