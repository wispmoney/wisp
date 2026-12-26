import {MigrationInterface, QueryRunner, Table} from 'typeorm';

const CANCELLATIONS_TABLE = 'recurring_series_cancellations';

export class AddRecurringSeriesCancellations20261226120000 implements MigrationInterface {
	name = 'AddRecurringSeriesCancellations20261226120000';

	public async up(queryRunner: QueryRunner): Promise<void> {
		if (!(await queryRunner.hasTable('accounts')) || (await queryRunner.hasTable(CANCELLATIONS_TABLE))) return;

		await queryRunner.createTable(
			new Table({
				name: CANCELLATIONS_TABLE,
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
					{name: 'seriesKey', type: 'varchar', length: '32'},
					{name: 'transactionIds', type: 'uuid', isArray: true, default: "'{}'"},
					{name: 'cancelledOn', type: 'date', isNullable: true},
					{name: 'cadence', type: 'varchar', length: '16'},
					{name: 'amountKind', type: 'varchar', length: '16'},
					{name: 'createdAt', type: 'timestamptz', default: 'now()'},
					{name: 'updatedAt', type: 'timestamptz', default: 'now()'},
				],
				indices: [{name: 'idx_recurring_series_cancellations_account', columnNames: ['accountId']}],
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
		if (await queryRunner.hasTable(CANCELLATIONS_TABLE)) await queryRunner.dropTable(CANCELLATIONS_TABLE);
	}
}
