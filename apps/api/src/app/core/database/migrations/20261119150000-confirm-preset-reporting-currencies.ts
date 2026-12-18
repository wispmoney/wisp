import {MigrationInterface, QueryRunner} from 'typeorm';

export class ConfirmPresetReportingCurrencies20261119150000 implements MigrationInterface {
	name = 'ConfirmPresetReportingCurrencies20261119150000';

	public async up(queryRunner: QueryRunner): Promise<void> {
		if (!(await queryRunner.hasTable('accounts'))) return;
		await queryRunner.query(
			`UPDATE "accounts" SET "baseCurrencyState" = 'CONFIRMED'
			WHERE "baseCurrencyState" = 'PRESET' OR ("baseCurrencyState" IS NULL AND "baseCurrency" IS NOT NULL)`,
		);
	}

	public async down(): Promise<void> {}
}
