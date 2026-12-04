import type {TagWithCount} from '@wisp/contracts';
import {DataSource, QueryRunner} from 'typeorm';

import {getApp} from '../../setup/e2e.setup';
import {createBankingOwner} from '../../utils/banking-utils';

const MIGRATION_NAME = 'AddTagColors20261207100000';

describe('AddTagColors migration', () => {
	it('gives each owner’s existing tags the colours in order of creation, lets a colourless insert through, and changes nothing else', async () => {
		const app = getApp();
		const ds = app.get(DataSource);
		const first = await createBankingOwner(app, {baseCurrency: 'EUR'});
		const second = await createBankingOwner(app, {baseCurrency: 'EUR'});
		const create = async (agent: typeof first.agent, name: string) =>
			(await agent.post('/tags').send({name}).expect(201)).body as TagWithCount;
		const [zoo, apple, mango] = [
			await create(first.agent, 'Zoo'),
			await create(first.agent, 'Apple'),
			await create(first.agent, 'Mango'),
		];
		const other = await create(second.agent, 'Other');

		const migration = ds.migrations.find(({name}) => name === MIGRATION_NAME);
		expect(migration).toBeDefined();
		const runner = ds.createQueryRunner();
		await runner.startTransaction();
		try {
			await migration!.down(runner);
			expect(await runner.hasColumn('tags', 'color')).toBe(false);
			// Apple, created second, is moved first: the colours follow creation order, not names or ids.
			await runner.query(`UPDATE "tags" SET "createdAt" = now() - interval '30 seconds' WHERE "id" = $1`, [
				apple.id,
			]);
			const before = await fingerprints(runner);

			await migration!.up(runner);

			const colors = async () =>
				Object.fromEntries(
					(
						(await runner.query(`SELECT "id", "color" FROM "tags"`)) as Array<{id: string; color: string}>
					).map(({id, color}) => [id, color]),
				);
			const migrated = {[apple.id]: 'blue', [zoo.id]: 'orange', [mango.id]: 'teal', [other.id]: 'blue'};
			expect(await colors()).toEqual(migrated);
			expect(await fingerprints(runner)).toEqual(before);

			// The previous API image inserts tags without a colour.
			const [{id: older}] = (await runner.query(
				`INSERT INTO "tags" ("accountId", "name") SELECT "accountId", 'Older image' FROM "tags" WHERE "id" = $1
				RETURNING "id"`,
				[other.id],
			)) as Array<{id: string}>;
			expect((await colors())[older]).toBe('blue');
			await runner.query(`DELETE FROM "tags" WHERE "id" = $1`, [older]);

			expect(await countWrites(runner, () => migration!.up(runner))).toBe(0);
			expect(await colors()).toEqual(migrated);

			await migration!.down(runner);
			expect(await runner.hasColumn('tags', 'color')).toBe(false);
			await migration!.up(runner);
			expect(await colors()).toEqual(migrated);
		} finally {
			await runner.rollbackTransaction();
			await runner.release();
		}
	});
});

/** Row count and an md5 over the rows of the tables the migration must not change, and of `tags` without the colour. */
async function fingerprints(runner: QueryRunner) {
	const result: Record<string, unknown> = {};
	for (const table of ['tags', 'bank_transaction_tags', 'bank_transactions', 'accounts']) {
		const columns = (
			(await runner.query(
				`SELECT column_name FROM information_schema.columns
				WHERE table_name = $1 AND column_name <> 'color' ORDER BY column_name`,
				[table],
			)) as Array<{column_name: string}>
		).map(({column_name}) => `"${column_name}"`);
		result[table] = await runner.query(
			`SELECT count(*)::int AS "rows", md5(coalesce(string_agg(row_text, '|' ORDER BY row_text), '')) AS "hash"
			FROM (SELECT ROW(${columns.join(', ')})::text AS row_text FROM "${table}") rows`,
		);
	}
	return result;
}

/** How many `tags` rows `work` updates, counted by a trigger the caller's transaction rolls back. */
async function countWrites(runner: QueryRunner, work: () => Promise<void>): Promise<number> {
	await runner.query(`CREATE TABLE "migration_test_writes" ("id" uuid)`);
	await runner.query(
		`CREATE FUNCTION "migration_test_count_write"() RETURNS trigger LANGUAGE plpgsql AS $$
		BEGIN INSERT INTO "migration_test_writes" VALUES (NEW."id"); RETURN NEW; END $$`,
	);
	await runner.query(
		`CREATE TRIGGER "migration_test_count_write" BEFORE UPDATE ON "tags"
		FOR EACH ROW EXECUTE FUNCTION "migration_test_count_write"()`,
	);
	await work();
	const [{count}] = (await runner.query(`SELECT count(*)::int AS "count" FROM "migration_test_writes"`)) as Array<{
		count: number;
	}>;
	return count;
}
