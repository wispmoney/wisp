import {MigrationInterface, QueryRunner} from 'typeorm';

import type {CreditDebitIndicator} from '../../../modules/banking/bank-transaction-direction';
import {BATCH_WRITE_CHUNK_SIZE, chunkArray} from '../../../modules/banking/banking.utils';
import {
	getBankTransactionMerchantKey,
	getMerchantKeyName,
} from '../../../modules/banking/categorization/bank-transaction-merchant-key';

type MerchantKeyRow = {
	description: string | null;
	counterpartyName: string | null;
	transactionType: string | null;
	creditDebitIndicator: CreditDebitIndicator;
	merchantKey: string | null;
};

const withNewKey = <Row extends MerchantKeyRow>(row: Row) => ({...row, newKey: getBankTransactionMerchantKey(row)});
const isChanged = ({merchantKey, newKey}: {merchantKey: string | null; newKey: string | null}) =>
	merchantKey !== newKey;

export class RefreshBankTransactionMerchantKeysForTillCodes20261222153000 implements MigrationInterface {
	name = 'RefreshBankTransactionMerchantKeysForTillCodes20261222153000';

	public async up(queryRunner: QueryRunner): Promise<void> {
		if (!(await queryRunner.hasColumn('bank_transactions', 'merchantKey'))) return;

		await this.refreshTransactionsAndMerchants(queryRunner);
		if (await queryRunner.hasTable('bank_account_join_undo_rows')) await this.refreshJoinUndoCopies(queryRunner);
	}

	public async down(): Promise<void> {}

	private async refreshTransactionsAndMerchants(queryRunner: QueryRunner): Promise<void> {
		const rows = (
			(await queryRunner.query(
				`SELECT t."id", c."accountId", t."description", t."counterpartyName", t."transactionType",
					t."creditDebitIndicator", t."merchantKey"
				FROM "bank_transactions" t
				JOIN "bank_accounts" a ON a."id" = t."bankAccountId"
				JOIN "bank_connections" c ON c."id" = a."bankConnectionId"`,
			)) as (MerchantKeyRow & {id: string; accountId: string})[]
		).map(withNewKey);
		const changed = rows.filter(isChanged);
		for (const batch of chunkArray(changed, BATCH_WRITE_CHUNK_SIZE)) {
			await queryRunner.query(
				`UPDATE "bank_transactions" AS t
				SET "merchantKey" = source.merchant_key
				FROM unnest($1::uuid[], $2::text[]) AS source(id, merchant_key)
				WHERE t."id" = source.id AND t."merchantKey" IS DISTINCT FROM source.merchant_key`,
				[batch.map(({id}) => id), batch.map(({newKey}) => newKey)],
			);
		}

		if (!(await queryRunner.hasTable('merchants'))) return;
		const namesInUse = new Set(rows.map(({accountId, newKey}) => `${accountId} ${getMerchantKeyName(newKey)}`));
		const renames = new Map<string, {accountId: string; to: string; from: Set<string>}>();
		for (const {accountId, merchantKey, newKey} of changed) {
			const from = getMerchantKeyName(merchantKey);
			const to = getMerchantKeyName(newKey);
			if (!from || !to || namesInUse.has(`${accountId} ${from}`)) continue;
			const rename = renames.get(`${accountId} ${to}`) ?? {accountId, to, from: new Set<string>()};
			rename.from.add(from);
			renames.set(`${accountId} ${to}`, rename);
		}
		for (const {accountId, to, from} of renames.values()) {
			await queryRunner.query(
				`UPDATE "merchants" SET "key" = $3
				WHERE "id" = (
					SELECT "id" FROM "merchants" WHERE "accountId" = $1 AND "key" = ANY($2::text[])
					ORDER BY "status" = 'IDENTIFIED' DESC, "updatedAt" DESC, "id" LIMIT 1
				) AND NOT EXISTS (SELECT 1 FROM "merchants" WHERE "accountId" = $1 AND "key" = $3)`,
				[accountId, [...from], to],
			);
		}
	}

	private async refreshJoinUndoCopies(queryRunner: QueryRunner): Promise<void> {
		const copies = (
			(await queryRunner.query(
				`SELECT "undoId", "transactionId", "before"->>'description' AS "description",
					"before"->>'counterpartyName' AS "counterpartyName", "before"->>'transactionType' AS "transactionType",
					"before"->>'creditDebitIndicator' AS "creditDebitIndicator", "before"->>'merchantKey' AS "merchantKey"
				FROM "bank_account_join_undo_rows"`,
			)) as (MerchantKeyRow & {undoId: string; transactionId: string})[]
		)
			.map(withNewKey)
			.filter(isChanged);
		for (const batch of chunkArray(copies, BATCH_WRITE_CHUNK_SIZE)) {
			await queryRunner.query(
				`UPDATE "bank_account_join_undo_rows" AS kept
				SET "before" = kept."before" || jsonb_build_object('merchantKey', source.merchant_key)
				FROM unnest($1::uuid[], $2::uuid[], $3::text[]) AS source(undo_id, transaction_id, merchant_key)
				WHERE kept."undoId" = source.undo_id AND kept."transactionId" = source.transaction_id`,
				[
					batch.map(({undoId}) => undoId),
					batch.map(({transactionId}) => transactionId),
					batch.map(({newKey}) => newKey),
				],
			);
		}
	}
}
