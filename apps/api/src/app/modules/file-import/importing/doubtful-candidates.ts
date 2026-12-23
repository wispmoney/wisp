import type {EntityManager} from 'typeorm';

import {rawQuery} from '@core/database/raw-query';
import {Account} from '@modules/account/account.entity';
import {ownedBankAccountSql} from '@modules/banking/owned-rows-sql';

import type {BankImportDoubtfulRow} from './bank-import-doubtful-row.entity';

export async function findCandidateIds(
	manager: EntityManager,
	ownerId: Account['id'],
	doubtfulRows: readonly BankImportDoubtfulRow[],
): Promise<Map<BankImportDoubtfulRow['id'], string[]>> {
	const addedSince = await findAddedSince(manager, ownerId, doubtfulRows);
	return new Map(
		doubtfulRows.map(({id, candidateTransactionIds}) => [
			id,
			[...new Set([...candidateTransactionIds, ...(addedSince.get(id) ?? [])])],
		]),
	);
}

async function findAddedSince(
	manager: EntityManager,
	ownerId: Account['id'],
	doubtfulRows: readonly BankImportDoubtfulRow[],
): Promise<Map<BankImportDoubtfulRow['id'], string[]>> {
	const heldOut = doubtfulRows.filter(({importedTransactionId}) => !importedTransactionId);
	if (!heldOut.length) return new Map();
	const {rows: found} = await rawQuery<{doubtfulId: string; transactionId: string}>(
		manager,
		`SELECT doubtful."id" AS "doubtfulId", bank_transaction."id" AS "transactionId"
		FROM "bank_import_doubtful_rows" doubtful
		JOIN "bank_transactions" bank_transaction
			ON bank_transaction."bankAccountId" = doubtful."bankAccountId"
			AND bank_transaction."importId" IS NOT NULL
			AND bank_transaction."importId" <> doubtful."importId"
			AND bank_transaction."createdAt" > doubtful."createdAt"
			AND bank_transaction."amount" = (doubtful."row"->>'amount')::numeric
			AND bank_transaction."currency" = doubtful."row"->>'currency'
			AND bank_transaction."bookingDate" = COALESCE(doubtful."row"->>'bookingDate', doubtful."row"->>'valueDate')::date
		WHERE doubtful."id" = ANY($1::uuid[]) AND ${ownedBankAccountSql('$2', 'bank_transaction."bankAccountId"')}
		ORDER BY bank_transaction."createdAt", bank_transaction."id"`,
		[heldOut.map(({id}) => id), ownerId],
	);
	const byDoubtful = new Map<string, string[]>();
	for (const {doubtfulId, transactionId} of found) {
		byDoubtful.set(doubtfulId, [...(byDoubtful.get(doubtfulId) ?? []), transactionId]);
	}
	return byDoubtful;
}
