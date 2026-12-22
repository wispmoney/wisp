import {MigrationInterface, QueryRunner} from 'typeorm';

const TEXT_COLUMNS = [
	['bank_connections', 'lastSyncError'],
	['bank_sync_runs', 'errorMessage'],
] as const;

export class DropBankSyncStatusTexts20261221200000 implements MigrationInterface {
	name = 'DropBankSyncStatusTexts20261221200000';

	public async up(queryRunner: QueryRunner): Promise<void> {
		for (const [table, column] of TEXT_COLUMNS)
			await queryRunner.query(`ALTER TABLE IF EXISTS "${table}" DROP COLUMN IF EXISTS "${column}"`);
	}

	public async down(queryRunner: QueryRunner): Promise<void> {
		for (const [table, column] of TEXT_COLUMNS)
			await queryRunner.query(`ALTER TABLE IF EXISTS "${table}" ADD COLUMN IF NOT EXISTS "${column}" text`);
	}
}
