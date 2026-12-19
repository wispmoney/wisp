import {MigrationInterface, QueryRunner} from 'typeorm';

import {CURRENT_TIME_ZONE_NAMES} from '@core/time/app-time-zone';

export class RenameLegacyAccountTimeZones20261219150000 implements MigrationInterface {
	name = 'RenameLegacyAccountTimeZones20261219150000';

	public async up(queryRunner: QueryRunner): Promise<void> {
		if (!(await queryRunner.hasTable('accounts')) || !(await queryRunner.hasColumn('accounts', 'timeZone'))) return;
		await queryRunner.query(
			`UPDATE "accounts" a SET "timeZone" = names."current"
			FROM unnest($1::text[], $2::text[]) AS names("legacy", "current")
			WHERE a."timeZone" = names."legacy"`,
			[[...CURRENT_TIME_ZONE_NAMES.keys()], [...CURRENT_TIME_ZONE_NAMES.values()]],
		);
	}

	public async down(): Promise<void> {}
}
