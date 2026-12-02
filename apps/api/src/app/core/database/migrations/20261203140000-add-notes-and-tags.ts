import {MigrationInterface, QueryRunner, Table} from 'typeorm';

const TAGS_TABLE = 'tags';
const TRANSACTION_TAGS_TABLE = 'bank_transaction_tags';

/** The owner's note on a transaction, the owner's tags, and the tags each transaction carries. */
export class AddNotesAndTags20261203140000 implements MigrationInterface {
	name = 'AddNotesAndTags20261203140000';

	public async up(queryRunner: QueryRunner): Promise<void> {
		// Fresh installations are bootstrapped from entities by the schema script.
		if (!(await queryRunner.hasTable('accounts')) || !(await queryRunner.hasTable('bank_transactions'))) return;
		// No default, so existing rows are not rewritten and the history-change trigger notes nothing.
		await queryRunner.query(`ALTER TABLE "bank_transactions" ADD COLUMN IF NOT EXISTS "note" text`);
		if (!(await queryRunner.hasTable(TAGS_TABLE))) {
			await queryRunner.createTable(
				new Table({
					name: TAGS_TABLE,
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
						{name: 'name', type: 'varchar', length: '40'},
						{name: 'createdAt', type: 'timestamptz', default: 'now()'},
					],
					uniques: [{name: 'uq_tags_account_name', columnNames: ['accountId', 'name']}],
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
		if (!(await queryRunner.hasTable(TRANSACTION_TAGS_TABLE))) {
			await queryRunner.createTable(
				new Table({
					name: TRANSACTION_TAGS_TABLE,
					columns: [
						{name: 'transactionId', type: 'uuid', isPrimary: true},
						{name: 'tagId', type: 'uuid', isPrimary: true},
					],
					indices: [{name: 'idx_bank_transaction_tags_tag', columnNames: ['tagId']}],
					foreignKeys: [
						{
							columnNames: ['transactionId'],
							referencedTableName: 'bank_transactions',
							referencedColumnNames: ['id'],
							onDelete: 'CASCADE',
						},
						{
							columnNames: ['tagId'],
							referencedTableName: TAGS_TABLE,
							referencedColumnNames: ['id'],
							onDelete: 'CASCADE',
						},
					],
				}),
			);
		}
	}

	public async down(queryRunner: QueryRunner): Promise<void> {
		if (await queryRunner.hasTable(TRANSACTION_TAGS_TABLE)) await queryRunner.dropTable(TRANSACTION_TAGS_TABLE);
		if (await queryRunner.hasTable(TAGS_TABLE)) await queryRunner.dropTable(TAGS_TABLE);
		if (await queryRunner.hasTable('bank_transactions'))
			await queryRunner.query(`ALTER TABLE "bank_transactions" DROP COLUMN IF EXISTS "note"`);
	}
}
