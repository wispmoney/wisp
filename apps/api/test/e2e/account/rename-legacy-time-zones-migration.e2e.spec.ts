import {DataSource} from 'typeorm';

import {getApp} from '../../setup/e2e.setup';
import {createVerifiedAccount} from '../../utils/auth-utils';
import {MAILPIT_API_URL} from '../../utils/email-utils';

const MIGRATION_NAME = 'RenameLegacyAccountTimeZones20261219150000';

describe('RenameLegacyAccountTimeZones migration', () => {
	it("gives accounts saved under a time zone's old name its current name, which Postgres recognises, and leaves other zones as they are", async () => {
		const app = getApp();
		const ds = app.get(DataSource);
		const owners = await Promise.all(
			['Asia/Kolkata', 'Asia/Kathmandu', 'Europe/Lisbon'].map((timeZone) =>
				createVerifiedAccount(app.getHttpServer(), MAILPIT_API_URL, {timeZone}),
			),
		);
		const ids = owners.map(({id}) => id);
		const migration = ds.migrations.find(({name}) => name === MIGRATION_NAME);
		expect(migration).toBeDefined();
		const runner = ds.createQueryRunner();
		await runner.startTransaction();
		try {
			await runner.query(
				`UPDATE "accounts" a SET "timeZone" = saved."timeZone"
				FROM unnest($1::uuid[], $2::text[]) AS saved("id", "timeZone") WHERE a."id" = saved."id"`,
				[ids, ['Asia/Calcutta', 'Asia/Katmandu', 'Europe/Lisbon']],
			);
			const zones = async () =>
				(
					(await runner.query(
						`SELECT a."timeZone", a."timeZone" IN (SELECT name FROM pg_timezone_names) AS "known"
						FROM "accounts" a JOIN unnest($1::uuid[]) WITH ORDINALITY AS o("id", "n") ON o."id" = a."id"
						ORDER BY o."n"`,
						[ids],
					)) as {timeZone: string; known: boolean}[]
				).map(({timeZone, known}) => [timeZone, known]);
			expect(await zones()).toEqual([
				['Asia/Calcutta', false],
				['Asia/Katmandu', false],
				['Europe/Lisbon', true],
			]);

			await migration!.up(runner);
			const renamed = [
				['Asia/Kolkata', true],
				['Asia/Kathmandu', true],
				['Europe/Lisbon', true],
			];
			expect(await zones()).toEqual(renamed);

			await migration!.up(runner);
			expect(await zones()).toEqual(renamed);
		} finally {
			await runner.rollbackTransaction();
			await runner.release();
		}
	});
});
