import {QueryRunner} from 'typeorm';

export async function countWrites(
	runner: QueryRunner,
	tables: readonly string[],
	work: () => Promise<void>,
): Promise<number> {
	await runner.query(`CREATE TABLE "migration_test_writes" ("id" uuid)`);
	await runner.query(
		`CREATE FUNCTION "migration_test_count_write"() RETURNS trigger LANGUAGE plpgsql AS $$
		BEGIN INSERT INTO "migration_test_writes" VALUES (NEW."id"); RETURN NEW; END $$`,
	);
	for (const table of tables) {
		await runner.query(
			`CREATE TRIGGER "migration_test_count_write" BEFORE UPDATE ON "${table}"
			FOR EACH ROW EXECUTE FUNCTION "migration_test_count_write"()`,
		);
	}
	await work();
	const [{count}] = (await runner.query(`SELECT count(*)::int AS "count" FROM "migration_test_writes"`)) as Array<{
		count: number;
	}>;
	return count;
}
