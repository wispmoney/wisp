import {MigrationInterface, QueryRunner} from 'typeorm';

const KIND_OF_COLUMN = [
	['rowsDoubtful', 'doubtful'],
	['rowsNotInBank', 'not_in_bank'],
	['rowsRemovedBySync', 'removed_by_sync'],
] as const;

export class DropBankImportOpenRowCounts20261223090000 implements MigrationInterface {
	name = 'DropBankImportOpenRowCounts20261223090000';

	public async up(queryRunner: QueryRunner): Promise<void> {
		for (const [column] of KIND_OF_COLUMN)
			await queryRunner.query(`ALTER TABLE IF EXISTS "bank_imports" DROP COLUMN IF EXISTS "${column}"`);
	}

	public async down(queryRunner: QueryRunner): Promise<void> {
		if (!(await queryRunner.hasTable('bank_imports'))) return;
		for (const [column, kind] of KIND_OF_COLUMN) {
			await queryRunner.query(
				`ALTER TABLE "bank_imports" ADD COLUMN IF NOT EXISTS "${column}" integer NOT NULL DEFAULT 0`,
			);
			await queryRunner.query(
				`UPDATE "bank_imports" bank_import SET "${column}" = open_rows."count"
				FROM (
					SELECT "importId", COUNT(*)::int AS "count" FROM "bank_import_doubtful_rows"
					WHERE "kind" = $1 AND "resolution" IS NULL GROUP BY "importId"
				) open_rows
				WHERE bank_import."id" = open_rows."importId"`,
				[kind],
			);
		}
	}
}
