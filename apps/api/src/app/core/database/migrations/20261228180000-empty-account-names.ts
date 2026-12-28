import {MigrationInterface, QueryRunner} from 'typeorm';

export class EmptyAccountNames20261228180000 implements MigrationInterface {
	name = 'EmptyAccountNames20261228180000';

	public async up(queryRunner: QueryRunner): Promise<void> {
		if (!(await queryRunner.hasTable('accounts'))) return;
		await queryRunner.query(`UPDATE "accounts" SET "name" = '' WHERE "name" <> ''`);
	}

	public async down(): Promise<void> {}
}
