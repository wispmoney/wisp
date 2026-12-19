import {MigrationInterface, QueryRunner} from 'typeorm';

import type {CreditDebitIndicator} from '../../../modules/banking/bank-transaction-direction';
import {BATCH_WRITE_CHUNK_SIZE, chunkArray} from '../../../modules/banking/banking.utils';
import {
	getBankTransactionMerchantKey,
	getMerchantKeyName,
} from '../../../modules/banking/categorization/bank-transaction-merchant-key';

type MerchantKeyRow = {
	id: string;
	accountId: string;
	description: string | null;
	counterpartyName: string | null;
	creditDebitIndicator: CreditDebitIndicator;
	merchantKey: string | null;
};

export class RefreshBankTransactionMerchantKeysForDescriptionLegalForms20261219230000 implements MigrationInterface {
	name = 'RefreshBankTransactionMerchantKeysForDescriptionLegalForms20261219230000';

	public async up(queryRunner: QueryRunner): Promise<void> {
		if (!(await queryRunner.hasColumn('bank_transactions', 'merchantKey'))) return;

		const rows = (
			(await queryRunner.query(
				`SELECT t."id", c."accountId", t."description", t."counterpartyName", t."creditDebitIndicator", t."merchantKey"
				FROM "bank_transactions" t
				JOIN "bank_accounts" a ON a."id" = t."bankAccountId"
				JOIN "bank_connections" c ON c."id" = a."bankConnectionId"`,
			)) as MerchantKeyRow[]
		).map((row) => ({...row, newKey: getBankTransactionMerchantKey(row)}));
		const changed = rows.filter(({merchantKey, newKey}) => merchantKey !== newKey);
		for (const batch of chunkArray(changed, BATCH_WRITE_CHUNK_SIZE)) {
			await queryRunner.query(
				`UPDATE "bank_transactions" AS t
				SET "merchantKey" = source.merchant_key
				FROM unnest($1::uuid[], $2::text[]) AS source(id, merchant_key)
				WHERE t."id" = source.id AND t."merchantKey" IS DISTINCT FROM source.merchant_key`,
				[batch.map(({id}) => id), batch.map(({newKey}) => newKey)],
			);
		}

		const namesInUse = new Set(rows.map(({accountId, newKey}) => `${accountId} ${getMerchantKeyName(newKey)}`));
		const renames = new Map<string, [accountId: string, from: string, to: string]>();
		for (const {accountId, merchantKey, newKey} of changed) {
			const from = getMerchantKeyName(merchantKey);
			const to = getMerchantKeyName(newKey);
			if (from && to && !namesInUse.has(`${accountId} ${from}`))
				renames.set(`${accountId} ${from}`, [accountId, from, to]);
		}
		if (await queryRunner.hasTable('merchants')) {
			for (const [accountId, from, to] of renames.values()) {
				await queryRunner.query(
					`UPDATE "merchants" SET "key" = $3
					WHERE "accountId" = $1 AND "key" = $2
						AND NOT EXISTS (SELECT 1 FROM "merchants" WHERE "accountId" = $1 AND "key" = $3)`,
					[accountId, from, to],
				);
			}
		}
	}

	public async down(): Promise<void> {}
}
