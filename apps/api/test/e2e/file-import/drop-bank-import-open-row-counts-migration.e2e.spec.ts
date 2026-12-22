import {DataSource} from 'typeorm';

import {DropBankImportOpenRowCounts20261223090000} from '@core/database/migrations/20261223090000-drop-bank-import-open-row-counts';

import {EXAMPLE_IBAN, OTHER_EXAMPLE_IBAN} from '../../fixtures/statement-file.fixture';
import {enableFileImportE2e, getApp} from '../../setup/e2e.setup';
import {debit, importStatement, saveNeverSentRow} from '../../utils/account-join';
import {addNeverSentRows, importTables, listedImport} from '../../utils/bank-import-data';
import {countWrites} from '../../utils/migration-utils';
import {createOwner} from '../../utils/owner';
import {fingerprinterOverPreMigrationColumns} from '../../utils/table-fingerprints';

enableFileImportE2e();

const COUNT_COLUMNS = ['rowsDoubtful', 'rowsNotInBank', 'rowsRemovedBySync'];

describe('DropBankImportOpenRowCounts migration', () => {
	jest.setTimeout(60_000);

	it('drops the stored counts and nothing else, applies nothing on a rerun, and reverts to columns holding the open rows of each import', async () => {
		const dataSource = getApp().get(DataSource);
		const {agent} = await createOwner();
		const {
			importId: heldId,
			accountIds: [heldAccountId],
		} = await importStatement(agent, [
			{iban: EXAMPLE_IBAN, entries: [debit('10.00', '2026-02-10', 'Example Bakery', 'R-A')]},
		]);
		const {importId: settledId} = await importStatement(agent, [
			{iban: OTHER_EXAMPLE_IBAN, entries: [debit('15.00', '2026-03-12', 'Example Books', 'R-B')]},
		]);
		const {doubtfulRows} = importTables();
		const saveRow = async (kind: 'doubtful' | 'not_in_bank' | 'removed_by_sync', answered = false) => {
			const {id} = await saveNeverSentRow(heldId, heldAccountId, '2026-02-20', '-12.00');
			await doubtfulRows.update({id}, {kind, resolution: answered ? 'new' : null});
			return id;
		};
		for (const kind of ['doubtful', 'doubtful', 'doubtful', 'not_in_bank', 'removed_by_sync'] as const)
			await saveRow(kind);
		const neverSentId = await saveRow('not_in_bank');
		for (const kind of ['doubtful', 'not_in_bank', 'removed_by_sync'] as const) await saveRow(kind, true);

		const migration = new DropBankImportOpenRowCounts20261223090000();
		const run = async (direction: 'up' | 'down') => {
			const runner = dataSource.createQueryRunner();
			try {
				await migration[direction](runner);
			} finally {
				await runner.release();
			}
		};
		const countColumns = () =>
			dataSource.query(
				`SELECT column_name AS "name", data_type AS "type", is_nullable AS "nullable", column_default AS "default"
				FROM information_schema.columns
				WHERE table_schema = current_schema() AND table_name = 'bank_imports' AND column_name = ANY($1)
				ORDER BY column_name`,
				[COUNT_COLUMNS],
			);
		const storedCounts = async (importId: string) =>
			(
				await dataSource.query(
					`SELECT "rowsDoubtful", "rowsNotInBank", "rowsRemovedBySync" FROM "bank_imports" WHERE "id" = $1`,
					[importId],
				)
			)[0];

		await run('down');
		expect(await countColumns()).toEqual(
			COUNT_COLUMNS.map((name) => ({name, type: 'integer', nullable: 'NO', default: '0'})),
		);
		expect(await storedCounts(heldId)).toEqual({rowsDoubtful: 3, rowsNotInBank: 2, rowsRemovedBySync: 1});
		expect(await storedCounts(settledId)).toEqual({rowsDoubtful: 0, rowsNotInBank: 0, rowsRemovedBySync: 0});
		const fingerprints = await fingerprinterOverPreMigrationColumns(
			dataSource,
			[
				'accounts',
				'bank_connections',
				'bank_accounts',
				'bank_transactions',
				'bank_imports',
				'bank_import_doubtful_rows',
			],
			COUNT_COLUMNS,
		);
		const untouched = await fingerprints();

		await run('up');
		expect(await countColumns()).toEqual([]);
		expect(await fingerprints()).toEqual(untouched);

		const rerun = dataSource.createQueryRunner();
		try {
			expect(
				await countWrites(rerun, ['bank_imports', 'bank_import_doubtful_rows'], () => migration.up(rerun)),
			).toBe(0);
		} finally {
			await rerun.release();
		}
		expect(await countColumns()).toEqual([]);
		expect(await fingerprints()).toEqual(untouched);

		expect(await listedImport(agent, heldId)).toMatchObject({
			rowsDoubtful: 3,
			rowsNotInBank: 2,
			rowsRemovedBySync: 1,
		});
		await addNeverSentRows(agent, heldId, [neverSentId]).expect(200);
		const {importId: writtenId} = await importStatement(agent, [
			{
				iban: OTHER_EXAMPLE_IBAN,
				sequence: '2',
				entries: [debit('16.00', '2026-03-13', 'Example Garage', 'R-C')],
			},
		]);

		await run('down');
		expect(await storedCounts(heldId)).toEqual({rowsDoubtful: 3, rowsNotInBank: 1, rowsRemovedBySync: 1});
		expect(await storedCounts(writtenId)).toEqual({rowsDoubtful: 0, rowsNotInBank: 0, rowsRemovedBySync: 0});
		await run('up');
		expect(await countColumns()).toEqual([]);
	});
});
