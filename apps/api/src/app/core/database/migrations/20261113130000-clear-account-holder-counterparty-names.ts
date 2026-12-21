import {MigrationInterface, QueryRunner} from 'typeorm';

import type {CreditDebitIndicator} from '../../../modules/banking/bank-transaction-direction';
import {isAccountHolderName} from '../../../modules/banking/own-transfer/own-transfer-detection';
import {deriveBankTransactionTextColumns} from '../../../modules/banking/transactions/bank-transaction-text-columns';

type CounterpartyRow = {
	id: string;
	description: string | null;
	counterpartyName: string;
	creditDebitIndicator: CreditDebitIndicator;
	remittanceInformation: string | null;
	bankTransactionDescription: string | null;
	ownTransferEvidence: string | null;
	holderName: string | null;
};

export class ClearAccountHolderCounterpartyNames20261113130000 implements MigrationInterface {
	name = 'ClearAccountHolderCounterpartyNames20261113130000';

	public async up(queryRunner: QueryRunner): Promise<void> {
		if (!(await queryRunner.hasTable('bank_transactions'))) return;
		const rows = (await queryRunner.query(
			`SELECT t."id", t."description", t."counterpartyName", t."creditDebitIndicator", t."remittanceInformation",
				t."bankTransactionDescription", t."ownTransferEvidence", a."name" AS "holderName"
			FROM "bank_transactions" t JOIN "bank_accounts" a ON a."id" = t."bankAccountId"
			WHERE t."counterpartyName" IS NOT NULL`,
		)) as CounterpartyRow[];
		for (const row of rows) {
			const direction = row.creditDebitIndicator?.trim().toUpperCase();
			const wrongParty =
				(direction !== 'DBIT' && direction !== 'CRDT') ||
				(row.ownTransferEvidence === null && isAccountHolderName(row.counterpartyName, [row.holderName]));
			const copiedDescription =
				row.description === row.counterpartyName &&
				row.remittanceInformation === null &&
				row.bankTransactionDescription === null;
			if (!wrongParty && !copiedDescription) continue;

			const counterpartyName = wrongParty ? null : row.counterpartyName;
			const description = copiedDescription ? null : row.description;
			const {displayDescription, merchantKey} = deriveBankTransactionTextColumns({
				description,
				counterpartyName,
				creditDebitIndicator: row.creditDebitIndicator,
			});
			await queryRunner.query(
				`UPDATE "bank_transactions"
				SET "counterpartyName" = $1, "description" = $2, "displayDescription" = $3, "merchantKey" = $4
				WHERE "id" = $5`,
				[counterpartyName, description, displayDescription, merchantKey, row.id],
			);
		}
	}

	public async down(): Promise<void> {}
}
