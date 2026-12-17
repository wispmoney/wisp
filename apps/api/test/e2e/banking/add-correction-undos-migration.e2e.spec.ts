import {DataSource} from 'typeorm';

import {BankingFixtures, bookedRow} from '../../../scripts/seed-data/banking-fixtures';
import {getApp} from '../../setup/e2e.setup';
import {createBankingOwner} from '../../utils/banking-utils';

const MIGRATION_NAME = 'AddCorrectionUndos20261217090000';

describe('AddCorrectionUndos migration', () => {
	it('adds the undo tables as the entities describe them, leaves the rows as they are, and runs again harmlessly', async () => {
		const app = getApp();
		const ds = app.get(DataSource);
		const fixtures = new BankingFixtures(app);
		const {owner, bankAccount} = await createBankingOwner(app, {baseCurrency: 'EUR'});
		const [shop, cafe] = await fixtures.createTransactions(bankAccount, [
			bookedRow('2026-08-12', '-50.00'),
			bookedRow('2026-08-13', '-20.00'),
		]);
		const migration = ds.migrations.find(({name}) => name === MIGRATION_NAME);
		expect(migration).toBeDefined();
		const runner = ds.createQueryRunner();
		const rows = () => runner.query('SELECT to_jsonb(t) AS state FROM bank_transactions t ORDER BY id');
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
		await runner.startTransaction();
		try {
			const fromEntities = await schema();
			const before = await rows();
			await migration!.down(runner);
			expect(await schema()).toEqual([]);

			await migration!.up(runner);
			await migration!.up(runner);

			expect(await schema()).toEqual(fromEntities);
			expect(await rows()).toEqual(before);

			const [{id: undoId}] = (await runner.query(
				`INSERT INTO "correction_undos" ("accountId", "correction") VALUES ($1, $2) RETURNING "id"`,
				[owner.id, {kind: 'LEFT_OUT_OF_TOTALS', leftOutOfTotals: true}],
			)) as Array<{id: string}>;
			await runner.query(
				`INSERT INTO "correction_undo_rows" ("undoId", "transactionId") VALUES ($1, $2), ($1, $3)`,
				[undoId, shop.id, cafe.id],
			);
			const recorded = async () =>
				(
					(await runner.query(`SELECT "transactionId" FROM "correction_undo_rows"`)) as Array<{
						transactionId: string;
					}>
				).map(({transactionId}) => transactionId);
			await runner.query(`DELETE FROM "bank_transactions" WHERE "id" = $1`, [shop.id]);
			expect(await recorded()).toEqual([cafe.id]);
			await runner.query(`DELETE FROM "correction_undos" WHERE "id" = $1`, [undoId]);
			expect(await recorded()).toEqual([]);
		} finally {
			await runner.rollbackTransaction();
			await runner.release();
		}
	});
});
