import {MigrationInterface, QueryRunner} from 'typeorm';

export class AddMerchantKind20261209090000 implements MigrationInterface {
	name = 'AddMerchantKind20261209090000';

	public async up(queryRunner: QueryRunner): Promise<void> {
		if (!(await queryRunner.hasTable('merchants')) || (await queryRunner.hasColumn('merchants', 'kind'))) return;
		await queryRunner.query(`ALTER TABLE "merchants" ADD COLUMN "kind" varchar(16)`);
	}

	public async down(queryRunner: QueryRunner): Promise<void> {
		if (await queryRunner.hasColumn('merchants', 'kind'))
			await queryRunner.query(`ALTER TABLE "merchants" DROP COLUMN "kind"`);
	}
}
