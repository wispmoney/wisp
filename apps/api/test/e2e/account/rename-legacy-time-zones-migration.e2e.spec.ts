import {DataSource} from 'typeorm';

import {BankingFixtures} from '../../../scripts/seed-data/banking-fixtures';
import {getApp} from '../../setup/e2e.setup';
import {createVerifiedAccount} from '../../utils/auth-utils';
import {createBankingOwner} from '../../utils/banking-utils';
import {MAILPIT_API_URL} from '../../utils/email-utils';
import {fingerprinterOverPreMigrationColumns} from '../../utils/table-fingerprints';

const MIGRATION_NAME = 'RenameLegacyAccountTimeZones20261219150000';

const CASES = [
	{saved: 'Asia/Calcutta', renamed: 'Asia/Kolkata'},
	{saved: 'Asia/Katmandu', renamed: 'Asia/Kathmandu'},
	{saved: 'Europe/Lisbon', renamed: 'Europe/Lisbon'},
];

describe('RenameLegacyAccountTimeZones migration', () => {
	it("gives accounts saved under a time zone's old name its current name, which Postgres recognises, changes nothing else, and runs again without a write", async () => {
		const app = getApp();
		const ds = app.get(DataSource);
		const ids: string[] = [];
		for (const {renamed} of CASES) {
			ids.push((await createVerifiedAccount(app.getHttpServer(), MAILPIT_API_URL, {timeZone: renamed})).id);
		}
		const {bankAccount} = await createBankingOwner(app, {baseCurrency: 'EUR'});
		await new BankingFixtures(app).createTransaction(bankAccount);
		const migration = ds.migrations.find(({name}) => name === MIGRATION_NAME);
		expect(migration).toBeDefined();
		const runner = ds.createQueryRunner();
		await runner.startTransaction();
		try {
			await runner.query(
				`UPDATE "accounts" a SET "timeZone" = saved."timeZone"
				FROM unnest($1::uuid[], $2::text[]) AS saved("id", "timeZone") WHERE a."id" = saved."id"`,
				[ids, CASES.map(({saved}) => saved)],
			);
			const zones = async () =>
				(await runner.query(
					`SELECT a."timeZone", a."timeZone" IN (SELECT name FROM pg_timezone_names) AS "known",
					a.ctid::text AS "rowLocation"
					FROM "accounts" a JOIN unnest($1::uuid[]) WITH ORDINALITY AS o("id", "n") ON o."id" = a."id"
					ORDER BY o."n"`,
					[ids],
				)) as {timeZone: string; known: boolean; rowLocation: string}[];
			expect((await zones()).map(({timeZone, known}) => [timeZone, known])).toEqual([
				['Asia/Calcutta', false],
				['Asia/Katmandu', false],
				['Europe/Lisbon', true],
			]);
			const fingerprintAccountsBesideZones = await fingerprinterOverPreMigrationColumns(
				runner,
				['accounts'],
				['timeZone'],
			);
			const fingerprintOthers = await fingerprinterOverPreMigrationColumns(
				runner,
				['bank_connections', 'bank_accounts', 'bank_transactions'],
				[],
			);
			const accountsBesideZones = await fingerprintAccountsBesideZones();
			const others = await fingerprintOthers();

			await migration!.up(runner);
			const migrated = await zones();
			expect(migrated.map(({timeZone, known}) => [timeZone, known])).toEqual(
				CASES.map(({renamed}) => [renamed, true]),
			);
			expect(await fingerprintAccountsBesideZones()).toEqual(accountsBesideZones);
			expect(await fingerprintOthers()).toEqual(others);

			const accountRowLocations = async () =>
				runner.query(
					`SELECT md5(string_agg(a."id"::text || a.ctid::text, ',' ORDER BY a."id")) AS "hash" FROM "accounts" a`,
				);
			const locationsAfterFirstRun = await accountRowLocations();
			await migration!.up(runner);
			expect(await zones()).toEqual(migrated);
			expect(await accountRowLocations()).toEqual(locationsAfterFirstRun);
			expect(await fingerprintAccountsBesideZones()).toEqual(accountsBesideZones);
			expect(await fingerprintOthers()).toEqual(others);
		} finally {
			await runner.rollbackTransaction();
			await runner.release();
		}
	}, 30_000);
});
