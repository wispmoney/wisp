import {MigrationInterface, QueryRunner, TableColumn} from 'typeorm';

const COLUMN = 'removedBankPeriods';

export class AddRemovedBankPeriods20261228120000 implements MigrationInterface {
	name = 'AddRemovedBankPeriods20261228120000';

	public async up(queryRunner: QueryRunner): Promise<void> {
		if (!(await queryRunner.hasTable('bank_accounts'))) return;
		if (await queryRunner.hasColumn('bank_accounts', COLUMN)) return;
		await queryRunner.addColumn('bank_accounts', new TableColumn({name: COLUMN, type: 'jsonb', isNullable: true}));
	}

	public async down(queryRunner: QueryRunner): Promise<void> {
		if (!(await queryRunner.hasTable('bank_accounts'))) return;
		if (await queryRunner.hasColumn('bank_accounts', COLUMN)) await queryRunner.dropColumn('bank_accounts', COLUMN);
	}
}
