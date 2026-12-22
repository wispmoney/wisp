import {DataSource} from 'typeorm';

import {getApp} from '../../setup/e2e.setup';
import {createOwner} from '../../utils/owner';

const MIGRATION_NAME = 'AddNotesAndTags20261203140000';

describe('AddNotesAndTags migration', () => {
	it('adds an empty note to every row without noting a history change, and tags that go with their row and tag', async () => {
		const app = getApp();
		const ds = app.get(DataSource);
		const owner = await createOwner({
			bankData: [
				{
					accounts: [
						{
							transactions: [
								{bookingDate: '2026-08-12', amount: '-50.00'},
								{bookingDate: '2026-08-25', amount: '2000.00', category: 'INCOME'},
							],
						},
					],
				},
			],
		});
		const [shopId, salaryId] = owner.bankData[0].bankAccounts[0].transactionIds;

		const migration = ds.migrations.find(({name}) => name === MIGRATION_NAME);
		expect(migration).toBeDefined();
		const runner = ds.createQueryRunner();
		await runner.startTransaction();
		try {
			await migration!.down(runner);
			expect(await runner.hasColumn('bank_transactions', 'note')).toBe(false);
			expect(await runner.hasTable('tags')).toBe(false);
			expect(await runner.hasTable('bank_transaction_tags')).toBe(false);
			const rows = () => runner.query('SELECT to_jsonb(t) AS state FROM bank_transactions t ORDER BY id');
			const before = await rows();
			const changes = () =>
				runner.query(
					`SELECT COALESCE(SUM("weight"), 0)::int AS "weight" FROM "bank_history_changes" WHERE "accountId" = $1`,
					[owner.id],
				);
			const changesBefore = await changes();

			await migration!.up(runner);

			const after = (await rows()) as Array<{state: Record<string, unknown>}>;
			expect(after.map(({state}) => state.note)).toEqual([null, null]);
			const withoutNote = (states: Array<{state: Record<string, unknown>}>) =>
				states.map(({state: {note: _note, ...rest}}) => rest);
			expect(withoutNote(after)).toEqual(withoutNote(before));
			expect(await changes()).toEqual(changesBefore);

			await runner.query(`INSERT INTO "tags" ("accountId", "name") VALUES ($1, 'Example trip')`, [owner.id]);
			await expect(
				runner.query(`INSERT INTO "tags" ("accountId", "name") VALUES ($1, 'Example trip')`, [owner.id]),
			).rejects.toThrow(/uq_tags_account_name/);
		} finally {
			await runner.rollbackTransaction();
		}

		await runner.startTransaction();
		try {
			await migration!.down(runner);
			await migration!.up(runner);
			const [tag] = (await runner.query(
				`INSERT INTO "tags" ("accountId", "name") VALUES ($1, 'Example trip') RETURNING "id"`,
				[owner.id],
			)) as Array<{id: string}>;
			await runner.query(
				`INSERT INTO "bank_transaction_tags" ("transactionId", "tagId") VALUES ($1, $3), ($2, $3)`,
				[shopId, salaryId, tag.id],
			);
			const tagged = async () =>
				(
					(await runner.query(`SELECT "transactionId" FROM "bank_transaction_tags" ORDER BY 1`)) as Array<{
						transactionId: string;
					}>
				).map(({transactionId}) => transactionId);

			await runner.query(`DELETE FROM "bank_transactions" WHERE "id" = $1`, [shopId]);
			expect(await tagged()).toEqual([salaryId]);
			await runner.query(`DELETE FROM "tags" WHERE "id" = $1`, [tag.id]);
			expect(await tagged()).toEqual([]);

			await migration!.up(runner);
			expect(await runner.hasColumn('bank_transactions', 'note')).toBe(true);
		} finally {
			await runner.rollbackTransaction();
			await runner.release();
		}
	});
});
