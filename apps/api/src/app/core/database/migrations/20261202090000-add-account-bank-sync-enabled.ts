import {MigrationInterface, QueryRunner} from 'typeorm';

export class AddAccountBankSyncEnabled20261202090000 implements MigrationInterface {
	name = 'AddAccountBankSyncEnabled20261202090000';

	public async up(queryRunner: QueryRunner): Promise<void> {
		if (!(await queryRunner.hasTable('accounts'))) return;
		if (await queryRunner.hasColumn('accounts', 'bankSyncEnabled')) return;
		// A constant default fills existing rows without rewriting the table; new rows then take the entity's default.
		await queryRunner.query(`ALTER TABLE "accounts" ADD COLUMN "bankSyncEnabled" boolean NOT NULL DEFAULT true`);
		await queryRunner.query(`ALTER TABLE "accounts" ALTER COLUMN "bankSyncEnabled" SET DEFAULT false`);
	}

	public async down(queryRunner: QueryRunner): Promise<void> {
		if (!(await queryRunner.hasTable('accounts'))) return;
		await queryRunner.query(`ALTER TABLE "accounts" DROP COLUMN IF EXISTS "bankSyncEnabled"`);
	}
}
