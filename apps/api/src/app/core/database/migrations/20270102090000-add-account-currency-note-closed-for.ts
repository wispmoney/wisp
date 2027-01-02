import {MigrationInterface, QueryRunner} from 'typeorm';

export class AddAccountCurrencyNoteClosedFor20270102090000 implements MigrationInterface {
	name = 'AddAccountCurrencyNoteClosedFor20270102090000';

	public async up(queryRunner: QueryRunner): Promise<void> {
		if (!(await queryRunner.hasTable('accounts'))) return;
		await queryRunner.query(`ALTER TABLE "accounts" ADD COLUMN IF NOT EXISTS "currencyNoteClosedFor" varchar(3)`);
	}

	public async down(queryRunner: QueryRunner): Promise<void> {
		if (!(await queryRunner.hasTable('accounts'))) return;
		await queryRunner.query(`ALTER TABLE "accounts" DROP COLUMN IF EXISTS "currencyNoteClosedFor"`);
	}
}
