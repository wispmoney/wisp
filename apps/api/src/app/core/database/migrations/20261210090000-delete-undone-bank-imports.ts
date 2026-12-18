import {MigrationInterface, QueryRunner} from 'typeorm';

export class DeleteUndoneBankImports20261210090000 implements MigrationInterface {
	name = 'DeleteUndoneBankImports20261210090000';

	public async up(queryRunner: QueryRunner): Promise<void> {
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
