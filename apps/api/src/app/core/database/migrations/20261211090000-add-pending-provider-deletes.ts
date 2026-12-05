import {MigrationInterface, QueryRunner} from 'typeorm';

/** Provider references Wisp has dropped and the provider has not yet confirmed deleted; it starts empty. */
export class AddPendingProviderDeletes20261211090000 implements MigrationInterface {
	name = 'AddPendingProviderDeletes20261211090000';

	public async up(queryRunner: QueryRunner): Promise<void> {
		// Fresh installations are bootstrapped from entities by the schema script.
		if (!(await queryRunner.hasTable('accounts'))) return;
		await queryRunner.query(`
			CREATE TABLE IF NOT EXISTS "pending_provider_deletes" (
				"id" uuid NOT NULL DEFAULT uuid_generate_v4(),
				"provider" varchar(32) NOT NULL,
				"kind" varchar(16) NOT NULL,
				"reference" text NOT NULL,
				"tries" integer NOT NULL DEFAULT 0,
				"nextTryAt" TIMESTAMP WITH TIME ZONE NOT NULL,
				"givenUpAt" TIMESTAMP WITH TIME ZONE,
				"createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
				CONSTRAINT "pk_pending_provider_deletes" PRIMARY KEY ("id")
			)`);
		await queryRunner.query(
			`CREATE INDEX IF NOT EXISTS "idx_pending_provider_deletes_due" ON "pending_provider_deletes" ("nextTryAt") WHERE "givenUpAt" IS NULL`,
		);
	}

	public async down(queryRunner: QueryRunner): Promise<void> {
		await queryRunner.query(`DROP TABLE IF EXISTS "pending_provider_deletes"`);
	}
}
