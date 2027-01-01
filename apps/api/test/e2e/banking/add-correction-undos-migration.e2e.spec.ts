import {DataSource} from 'typeorm';

import {getApp} from '../../setup/e2e.setup';
import {createOwner} from '../../utils/owner';
import {fingerprinterOverPreMigrationColumns} from '../../utils/table-fingerprints';

const MIGRATION_NAME = 'AddCorrectionUndos20261217090000';
const LATER_COLUMN_MIGRATIONS = ['AddCorrectionLeftAsIs20261231120000', 'AddCorrectionSaves20261222090000'];

describe('AddCorrectionUndos migration', () => {
	it('adds the undo tables as the entities describe them, changes no other table, and runs again without a write', async () => {
		const app = getApp();
		const ds = app.get(DataSource);
		const owner = await createOwner({
			bankData: [
				{
					accounts: [
						{
							transactions: [
								{bookingDate: '2026-08-12', amount: '-50.00'},
								{bookingDate: '2026-08-13', amount: '-20.00'},
							],
						},
					],
				},
			],
		});
		const [shopId, cafeId] = owner.bankData[0].bankAccounts[0].transactionIds;
		const migration = ds.migrations.find(({name}) => name === MIGRATION_NAME);
		expect(migration).toBeDefined();
		const runner = ds.createQueryRunner();
		const schema = () =>
			runner.query(
				`SELECT table_name, column_name, data_type, character_maximum_length, is_nullable, column_default
				FROM information_schema.columns WHERE table_name LIKE 'correction_undo%'
				UNION ALL SELECT tablename, indexname, indexdef, NULL, NULL, NULL FROM pg_indexes
				WHERE tablename LIKE 'correction_undo%'
				UNION ALL SELECT conrelid::regclass::text, conname, pg_get_constraintdef(oid), NULL, NULL, NULL
				FROM pg_constraint WHERE conrelid::regclass::text LIKE 'correction_undo%'
				ORDER BY 1, 2, 3`,
			);
		const recorded = async () =>
			(
				(await runner.query(`SELECT "transactionId" FROM "correction_undo_rows" ORDER BY 1`)) as Array<{
					transactionId: string;
				}>
			).map(({transactionId}) => transactionId);
		const record = async () => {
			const [{id}] = (await runner.query(
				`INSERT INTO "correction_undos" ("accountId", "correction") VALUES ($1, $2) RETURNING "id"`,
				[owner.id, {kind: 'LEFT_OUT_OF_TOTALS', leftOutOfTotals: true}],
			)) as Array<{id: string}>;
			await runner.query(
				`INSERT INTO "correction_undo_rows" ("undoId", "transactionId") VALUES ($1, $2), ($1, $3)`,
				[id, shopId, cafeId],
			);
			expect(await recorded()).toEqual([shopId, cafeId].sort());
			return id;
		};
		await runner.startTransaction();
		try {
			for (const later of LATER_COLUMN_MIGRATIONS)
				await ds.migrations.find(({name}) => name === later)!.down(runner);
			const fromEntities = await schema();
			const fingerprintOthers = await fingerprinterOverPreMigrationColumns(
				runner,
				['accounts', 'bank_connections', 'bank_accounts', 'bank_transactions', 'tags', 'bank_transaction_tags'],
				[],
			);
			const others = await fingerprintOthers();
			await migration!.down(runner);

			await migration!.up(runner);
			expect(await schema()).toEqual(fromEntities);
			await record();

			await migration!.down(runner);
			expect(await schema()).toEqual([]);
			await migration!.up(runner);
			expect(await schema()).toEqual(fromEntities);
			const undoId = await record();

			const fingerprintUndos = await fingerprinterOverPreMigrationColumns(
				runner,
				['correction_undos', 'correction_undo_rows'],
				[],
			);
			const undos = await fingerprintUndos();
			await migration!.up(runner);
			expect(await schema()).toEqual(fromEntities);
			expect(await fingerprintUndos()).toEqual(undos);
			expect(await fingerprintOthers()).toEqual(others);

			await runner.query(`DELETE FROM "bank_transactions" WHERE "id" = $1`, [shopId]);
			expect(await recorded()).toEqual([cafeId]);
			await runner.query(`DELETE FROM "correction_undos" WHERE "id" = $1`, [undoId]);
			expect(await recorded()).toEqual([]);
		} finally {
			await runner.rollbackTransaction();
			await runner.release();
		}
	});
});
