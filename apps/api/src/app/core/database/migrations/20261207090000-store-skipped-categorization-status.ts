import {MigrationInterface, QueryRunner} from 'typeorm';

/** `ai_categorization_off` is the error the previous image wrote for a row it did not send with AI categorization off. */
export class StoreSkippedCategorizationStatus20261207090000 implements MigrationInterface {
	name = 'StoreSkippedCategorizationStatus20261207090000';

	public async up(queryRunner: QueryRunner): Promise<void> {
		if (!(await queryRunner.hasTable('bank_transactions'))) return;
		await queryRunner.query(
			`UPDATE "bank_transactions" SET "categoryStatus" = 'SKIPPED', "categoryLastError" = NULL
			WHERE "categoryStatus" = 'FAILED' AND "categoryLastError" = 'ai_categorization_off'`,
		);
	}

	public async down(queryRunner: QueryRunner): Promise<void> {
		if (!(await queryRunner.hasTable('bank_transactions'))) return;
		await queryRunner.query(
			`UPDATE "bank_transactions" SET "categoryStatus" = 'FAILED', "categoryLastError" = 'ai_categorization_off'
			WHERE "categoryStatus" = 'SKIPPED'`,
		);
	}
}
