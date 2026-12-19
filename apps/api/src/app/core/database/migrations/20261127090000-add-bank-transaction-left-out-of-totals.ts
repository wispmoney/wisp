import {MigrationInterface, QueryRunner} from 'typeorm';

export class AddBankTransactionLeftOutOfTotals20261127090000 implements MigrationInterface {
	name = 'AddBankTransactionLeftOutOfTotals20261127090000';

	public async up(queryRunner: QueryRunner): Promise<void> {
		if (!(await queryRunner.hasTable('bank_transactions'))) return;
		// PostgreSQL: a constant default fills existing rows without rewriting them.
		await queryRunner.query(
			`ALTER TABLE "bank_transactions" ADD COLUMN IF NOT EXISTS "leftOutOfTotals" boolean NOT NULL DEFAULT false`,
		);
	}

	public async down(queryRunner: QueryRunner): Promise<void> {
		if (!(await queryRunner.hasTable('bank_transactions'))) return;
		await queryRunner.query(`ALTER TABLE "bank_transactions" DROP COLUMN IF EXISTS "leftOutOfTotals"`);
	}
}
