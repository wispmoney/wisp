import {MigrationInterface, QueryRunner} from 'typeorm';

/** The month's merchant-lookup count per plan, checked against the Brave search budgets. */
export class AddBraveSearchMonths20261207100000 implements MigrationInterface {
	name = 'AddBraveSearchMonths20261207100000';

	public async up(queryRunner: QueryRunner): Promise<void> {
		// Fresh installations are bootstrapped from entities by the schema script.
		if (!(await queryRunner.hasTable('accounts'))) return;
		await queryRunner.query(
			`CREATE TABLE IF NOT EXISTS "brave_search_months" (
				"month" character(7) NOT NULL,
				"plan" character varying(16) NOT NULL,
				"count" integer NOT NULL,
				CONSTRAINT "pk_brave_search_months" PRIMARY KEY ("month", "plan")
			)`,
		);
	}

	public async down(queryRunner: QueryRunner): Promise<void> {
		await queryRunner.query(`DROP TABLE IF EXISTS "brave_search_months"`);
	}
}
