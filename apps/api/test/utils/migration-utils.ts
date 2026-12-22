import {DataSource, MigrationInterface, QueryRunner} from 'typeorm';

export async function countWrites(
	runner: QueryRunner,
	tables: readonly string[],
	work: () => Promise<void>,
): Promise<number> {
	await runner.query(`CREATE TABLE "migration_test_writes" ("id" uuid)`);
	await runner.query(
		`CREATE FUNCTION "migration_test_count_write"() RETURNS trigger LANGUAGE plpgsql AS $$
		BEGIN INSERT INTO "migration_test_writes" VALUES (COALESCE(NEW."id", OLD."id")); RETURN COALESCE(NEW, OLD); END $$`,
	);
	for (const table of tables) {
		await runner.query(
			`CREATE TRIGGER "migration_test_count_write" BEFORE INSERT OR UPDATE OR DELETE ON "${table}"
			FOR EACH ROW EXECUTE FUNCTION "migration_test_count_write"()`,
		);
	}
	await work();
	const [{count}] = (await runner.query(`SELECT count(*)::int AS "count" FROM "migration_test_writes"`)) as Array<{
		count: number;
	}>;
	await runner.query(`DROP FUNCTION "migration_test_count_write"() CASCADE`);
	await runner.query(`DROP TABLE "migration_test_writes"`);
	return count;
}

export async function rerunAndCountWrites(
	dataSource: DataSource,
	tables: readonly string[],
	migration: MigrationInterface,
): Promise<number> {
	const runner = dataSource.createQueryRunner();
	await runner.startTransaction();
	try {
		const writes = await countWrites(runner, tables, () => migration.up(runner));
		await runner.commitTransaction();
		return writes;
	} catch (error) {
		await runner.rollbackTransaction();
		throw error;
	} finally {
		await runner.release();
	}
}
