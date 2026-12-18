import {MigrationInterface, QueryRunner} from 'typeorm';

export class AddCategorySuggestions20261212090000 implements MigrationInterface {
	name = 'AddCategorySuggestions20261212090000';

	public async up(queryRunner: QueryRunner): Promise<void> {
		if (
			!(await queryRunner.hasTable('bank_transactions')) ||
			(await queryRunner.hasColumn('bank_transactions', 'categorySuggestions'))
		)
			return;
		await queryRunner.query(`ALTER TABLE "bank_transactions" ADD COLUMN "categorySuggestions" jsonb`);
	}

	public async down(queryRunner: QueryRunner): Promise<void> {
		if (await queryRunner.hasColumn('bank_transactions', 'categorySuggestions'))
			await queryRunner.query(`ALTER TABLE "bank_transactions" DROP COLUMN "categorySuggestions"`);
	}
}
