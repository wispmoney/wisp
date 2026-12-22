import {chunkArray} from '../banking.utils';
import {getMerchantKeyName} from './bank-transaction-merchant-key';
import {BANK_TRANSACTION_CATEGORIZATION_BATCH_SIZE} from './categorization-queue.constants';

export type QueuedRow = {id: string; accountId: string | null; merchantKey: string | null};

// apps/api/docs/categorization.md, "Batches": a shop joins its owner's first batch with room for all of its payments.
export function batchByMerchant(rows: readonly QueuedRow[]): string[][] {
	const batches: QueuedRow[][] = [];
	let owner: string | null | undefined;
	let firstOfOwner = 0;
	for (const merchant of groupByMerchant(rows)) {
		if (merchant[0].accountId !== owner) {
			owner = merchant[0].accountId;
			firstOfOwner = Math.max(0, batches.length - 1);
		}
		for (const part of chunkArray(merchant, BANK_TRANSACTION_CATEGORIZATION_BATCH_SIZE)) {
			const batch = batches
				.slice(firstOfOwner)
				.find(({length}) => length + part.length <= BANK_TRANSACTION_CATEGORIZATION_BATCH_SIZE);
			if (batch) batch.push(...part);
			else batches.push(part);
		}
	}
	return batches.map((batch) => batch.map(({id}) => id));
}

function groupByMerchant(rows: readonly QueuedRow[]): QueuedRow[][] {
	const merchants = new Map<string, QueuedRow[]>();
	for (const row of rows) {
		const merchant = getMerchantKeyName(row.merchantKey);
		const key = JSON.stringify(merchant ? [row.accountId, merchant] : [row.id]);
		const group = merchants.get(key) ?? [];
		group.push(row);
		merchants.set(key, group);
	}
	return [...merchants.values()];
}
