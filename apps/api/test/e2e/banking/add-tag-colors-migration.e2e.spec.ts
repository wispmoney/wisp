import type {TagWithCount} from '@wisp/contracts';
import {DataSource} from 'typeorm';

import {getApp} from '../../setup/e2e.setup';
import {createBankingOwner} from '../../utils/banking-utils';
import {countWrites} from '../../utils/migration-utils';
import {fingerprinterOverPreMigrationColumns} from '../../utils/table-fingerprints';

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
			await runner.query(`UPDATE "tags" SET "createdAt" = now() - interval '30 seconds' WHERE "id" = $1`, [
				apple.id,
			]);
			const fingerprints = await fingerprinterOverPreMigrationColumns(
				runner,
				['tags', 'bank_transaction_tags', 'bank_transactions', 'accounts'],
				['color'],
			);
			const before = await fingerprints();

			await migration!.up(runner);

			const colors = async () =>
				Object.fromEntries(
					(
						(await runner.query(`SELECT "id", "color" FROM "tags"`)) as Array<{id: string; color: string}>
					).map(({id, color}) => [id, color]),
				);
			const migrated = {[apple.id]: 'blue', [zoo.id]: 'orange', [mango.id]: 'teal', [other.id]: 'blue'};
			expect(await colors()).toEqual(migrated);
			expect(await fingerprints()).toEqual(before);

			const [{id: older}] = (await runner.query(
				`INSERT INTO "tags" ("accountId", "name") SELECT "accountId", 'Older image' FROM "tags" WHERE "id" = $1
				RETURNING "id"`,
				[other.id],
			)) as Array<{id: string}>;
			expect((await colors())[older]).toBe('blue');
			await runner.query(`DELETE FROM "tags" WHERE "id" = $1`, [older]);

			expect(await countWrites(runner, ['tags'], () => migration!.up(runner))).toBe(0);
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
