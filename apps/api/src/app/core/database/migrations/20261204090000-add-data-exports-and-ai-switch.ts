import {MigrationInterface, QueryRunner, Table} from 'typeorm';

const DATA_EXPORTS_TABLE = 'data_exports';

/** "Export all data" files, and the owner's switch for AI categorization, on for every existing account. */
export class AddDataExportsAndAiSwitch20261204090000 implements MigrationInterface {
	name = 'AddDataExportsAndAiSwitch20261204090000';

	public async up(queryRunner: QueryRunner): Promise<void> {
		// Fresh installations are bootstrapped from entities by the schema script.
		if (!(await queryRunner.hasTable('accounts'))) return;
		await queryRunner.query(
			`ALTER TABLE "accounts" ADD COLUMN IF NOT EXISTS "aiCategorizationEnabled" boolean NOT NULL DEFAULT true`,
		);
		if (await queryRunner.hasTable(DATA_EXPORTS_TABLE)) return;
		await queryRunner.createTable(
			new Table({
				name: DATA_EXPORTS_TABLE,
				columns: [
					{
						name: 'id',
						type: 'uuid',
						isPrimary: true,
						generationStrategy: 'uuid',
						isGenerated: true,
						default: 'gen_random_uuid()',
					},
					{name: 'accountId', type: 'uuid'},
					{name: 'status', type: 'varchar', length: '16', default: `'building'`},
					{name: 'content', type: 'bytea', isNullable: true},
					{name: 'createdAt', type: 'timestamptz', default: 'now()'},
					{name: 'expiresAt', type: 'timestamptz', isNullable: true},
				],
				indices: [{name: 'idx_data_exports_account', columnNames: ['accountId']}],
				foreignKeys: [
					{
						columnNames: ['accountId'],
						referencedTableName: 'accounts',
						referencedColumnNames: ['id'],
						onDelete: 'CASCADE',
					},
				],
			}),
		);
	}

	public async down(queryRunner: QueryRunner): Promise<void> {
		if (await queryRunner.hasTable(DATA_EXPORTS_TABLE)) await queryRunner.dropTable(DATA_EXPORTS_TABLE);
		if (await queryRunner.hasTable('accounts'))
			await queryRunner.query(`ALTER TABLE "accounts" DROP COLUMN IF EXISTS "aiCategorizationEnabled"`);
	}
}
