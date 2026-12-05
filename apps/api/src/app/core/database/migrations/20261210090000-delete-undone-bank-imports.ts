import {MigrationInterface, QueryRunner} from 'typeorm';

/**
 * Deletes the records of imports undone before: their rows are already gone, and their answered questions go with them
 * by their foreign key.
 */
export class DeleteUndoneBankImports20261210090000 implements MigrationInterface {
	name = 'DeleteUndoneBankImports20261210090000';

	public async up(queryRunner: QueryRunner): Promise<void> {
		// Fresh installations are bootstrapped from entities by the schema script.
		if (!(await queryRunner.hasColumn('bank_imports', 'undoneAt'))) return;
		await queryRunner.query(`DELETE FROM "bank_imports" WHERE "undoneAt" IS NOT NULL`);
		await queryRunner.query(`ALTER TABLE "bank_imports" DROP COLUMN "undoneAt"`);
	}

	public async down(queryRunner: QueryRunner): Promise<void> {
		if (!(await queryRunner.hasTable('bank_imports')) || (await queryRunner.hasColumn('bank_imports', 'undoneAt')))
			return;
		await queryRunner.query(`ALTER TABLE "bank_imports" ADD COLUMN "undoneAt" timestamptz`);
	}
}
