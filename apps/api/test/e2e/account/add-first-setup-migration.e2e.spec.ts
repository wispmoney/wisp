import {DataSource} from 'typeorm';

import {getApp} from '../../setup/e2e.setup';
import {createOwner} from '../../utils/owner';
import {fingerprinterOverPreMigrationColumns} from '../../utils/table-fingerprints';

const MIGRATION_NAME = 'AddFirstSetup20261228090000';
const COLUMNS = ['setupDoneAt', 'statementBankId', 'addDataReminderAt'];

describe('AddFirstSetup migration', () => {
	it('ends the setup of every existing account, leaves it open for later ones, changes nothing else, and runs again without a write', async () => {
		const ds = getApp().get(DataSource);
		const owner = await createOwner();
		const migration = ds.migrations.find(({name}) => name === MIGRATION_NAME);
		expect(migration).toBeDefined();
		const runner = ds.createQueryRunner();
		const schema = () =>
			runner.query(
				`SELECT column_name, data_type, is_nullable, column_default, character_maximum_length
				FROM information_schema.columns
				WHERE table_name = 'accounts' AND column_name = ANY($1) ORDER BY 1`,
				[COLUMNS],
			);
		const isDone = async (id: string) => {
			const [{done}] = (await runner.query(
				'SELECT "setupDoneAt" IS NOT NULL AS "done" FROM "accounts" WHERE "id" = $1',
				[id],
			)) as [{done: boolean}];
			return done;
		};
		await runner.startTransaction();
		try {
			const fromEntities = await schema();
			expect(fromEntities).toHaveLength(3);
			const fingerprintOthers = await fingerprinterOverPreMigrationColumns(runner, ['accounts'], COLUMNS);
			const others = await fingerprintOthers();

			await migration!.down(runner);
			expect(await schema()).toEqual([]);
			await migration!.up(runner);
			expect(await schema()).toEqual(fromEntities);
			expect(await isDone(owner.id)).toBe(true);
			expect(await fingerprintOthers()).toEqual(others);

			const [later] = (await runner.query(
				`INSERT INTO "accounts" ("email", "password", "name") VALUES ('later@example.test', 'x', 'Later')
				RETURNING "id"`,
			)) as [{id: string}];
			await migration!.up(runner);
			expect(await isDone(later.id)).toBe(false);
		} finally {
			await runner.rollbackTransaction();
			await runner.release();
		}
	});
});
