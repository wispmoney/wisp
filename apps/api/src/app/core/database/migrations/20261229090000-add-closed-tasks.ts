import {MigrationInterface, QueryRunner, Table} from 'typeorm';

const CLOSED_TASKS_TABLE = 'closed_tasks';
const cascadeFrom = (columnName: string, referencedTableName: string) => ({
	columnNames: [columnName],
	referencedTableName,
	referencedColumnNames: ['id'],
	onDelete: 'CASCADE',
});

export class AddClosedTasks20261229090000 implements MigrationInterface {
	name = 'AddClosedTasks20261229090000';

	public async up(queryRunner: QueryRunner): Promise<void> {
		if (!(await queryRunner.hasTable('accounts')) || (await queryRunner.hasTable(CLOSED_TASKS_TABLE))) return;

		await queryRunner.createTable(
			new Table({
				name: CLOSED_TASKS_TABLE,
				columns: [
					{name: 'accountId', type: 'uuid', isPrimary: true},
					{name: 'kind', type: 'varchar', length: '16', isPrimary: true},
					{name: 'subjectId', type: 'uuid', isPrimary: true},
					{name: 'bankConnectionId', type: 'uuid', isNullable: true},
					{name: 'bankAccountId', type: 'uuid', isNullable: true},
					{name: 'state', type: 'jsonb'},
					{name: 'closedAt', type: 'timestamptz'},
				],
				indices: [
					{name: 'idx_closed_tasks_bank_connection', columnNames: ['bankConnectionId']},
					{name: 'idx_closed_tasks_bank_account', columnNames: ['bankAccountId']},
				],
				foreignKeys: [
					cascadeFrom('accountId', 'accounts'),
					cascadeFrom('bankConnectionId', 'bank_connections'),
					cascadeFrom('bankAccountId', 'bank_accounts'),
				],
			}),
		);
	}

	public async down(queryRunner: QueryRunner): Promise<void> {
		if (await queryRunner.hasTable(CLOSED_TASKS_TABLE)) await queryRunner.dropTable(CLOSED_TASKS_TABLE);
	}
}
