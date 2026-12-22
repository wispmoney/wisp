import {randomUUID} from 'node:crypto';
import {DataSource} from 'typeorm';

import {getApp} from '../../setup/e2e.setup';
import {createOwner} from '../../utils/owner';
import {fingerprinterOverPreMigrationColumns} from '../../utils/table-fingerprints';

const MIGRATION_NAME = 'AddCorrectionSaves20261222090000';

describe('AddCorrectionSaves migration', () => {
	it('adds the save id and hash as the entity describes them, keeps every stored change, and runs again without a write', async () => {
		const ds = getApp().get(DataSource);
		const [owner, other] = [await createOwner(), await createOwner()];
		const migration = ds.migrations.find(({name}) => name === MIGRATION_NAME)!;
		const runner = ds.createQueryRunner();
		const schema = () =>
			runner.query(
				`SELECT column_name, data_type, character_maximum_length, is_nullable, column_default
				FROM information_schema.columns WHERE table_name = 'correction_undos'
				UNION ALL SELECT indexname, indexdef, NULL, NULL, NULL FROM pg_indexes WHERE tablename = 'correction_undos'
				ORDER BY 1`,
			);
		const store = (accountId: string, saveId: string) =>
			runner.query(`INSERT INTO "correction_undos" ("accountId", "saveId", "saveHash") VALUES ($1, $2, $3)`, [
				accountId,
				saveId,
				'0'.repeat(64),
			]);
		await runner.startTransaction();
		try {
			const fromEntity = await schema();
			await migration.down(runner);
			expect(await schema()).toHaveLength(fromEntity.length - 3);
			await runner.query(`INSERT INTO "correction_undos" ("accountId", "changed") VALUES ($1, 1), ($1, 2)`, [
				owner.id,
			]);
			const fingerprint = await fingerprinterOverPreMigrationColumns(
				runner,
				['correction_undos', 'accounts'],
				[],
			);
			const before = await fingerprint();

			await migration.up(runner);

			expect(await schema()).toEqual(fromEntity);
			expect(await fingerprint()).toEqual(before);
			const saveId = randomUUID();
			await store(owner.id, saveId);
			await store(other.id, saveId);
			const stored = await fingerprint();
			await migration.up(runner);
			expect(await schema()).toEqual(fromEntity);
			expect(await fingerprint()).toEqual(stored);

			await migration.down(runner);
			expect(await fingerprint()).toEqual(stored);
			await migration.up(runner);
			expect(await schema()).toEqual(fromEntity);
			await store(owner.id, saveId);
			await expect(store(owner.id, saveId)).rejects.toThrow('uq_correction_undos_account_save');
		} finally {
			await runner.rollbackTransaction();
			await runner.release();
		}
	});
});
