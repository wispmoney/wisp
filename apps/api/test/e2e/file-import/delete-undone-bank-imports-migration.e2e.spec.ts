import {DataSource} from 'typeorm';

import {DeleteUndoneBankImports20261210090000} from '@core/database/migrations/20261210090000-delete-undone-bank-imports';
import {BankImportDoubtfulRow} from '@modules/file-import/bank-import-doubtful-row.entity';
import {BankImport} from '@modules/file-import/bank-import.entity';

import {BankingFixtures} from '../../../scripts/seed-data/banking-fixtures';
import {getApp} from '../../setup/e2e.setup';
import {createVerifiedAccount} from '../../utils/auth-utils';
import {MAILPIT_API_URL} from '../../utils/email-utils';
import {fingerprinterOverPreMigrationColumns} from '../../utils/table-fingerprints';

describe('DeleteUndoneBankImports migration', () => {
	it('deletes the undone import records with their answered rows, keeps the others whole, applies nothing on a rerun, and reverts', async () => {
		const app = getApp();
		const dataSource = app.get(DataSource);
		const owner = await createVerifiedAccount(app.getHttpServer(), MAILPIT_API_URL);
		const fixtures = new BankingFixtures(app);
		const files = await fixtures.createConnection({id: owner.id}, {provider: 'file'});
		const bankAccount = await fixtures.createBankAccount(files);
		const imports = dataSource.getRepository(BankImport);
		const anImport = (hash: string) => ({
			accountId: owner.id,
			bankConnectionId: files.id,
			fileHash: hash.repeat(64),
			format: 'camt053' as const,
			filesCount: 1,
			rowsParsed: 1,
			rowsAdded: 1,
			rowsAlreadyPresent: 0,
			bankAccountIds: [],
			createdBankAccountIds: [],
		});
		const run = async (direction: 'up' | 'down') => {
			const queryRunner = dataSource.createQueryRunner();
			try {
				await new DeleteUndoneBankImports20261210090000()[direction](queryRunner);
			} finally {
				await queryRunner.release();
			}
		};
		const stored = async () =>
			(await dataSource.query(
				`SELECT to_jsonb(i) AS "row" FROM "bank_imports" i WHERE i."accountId" = $1 ORDER BY i."fileHash"`,
				[owner.id],
			)) as Array<{row: Record<string, unknown>}>;

		await run('down');
		const [kept, undone] = await imports.save([anImport('a'), anImport('b')]);
		await dataSource.query(`UPDATE "bank_imports" SET "undoneAt" = now() WHERE "id" = $1`, [undone.id]);
		const answered = dataSource.getRepository(BankImportDoubtfulRow);
		await answered.save(
			[kept, undone].map(({id}) => ({
				importId: id,
				bankAccountId: bankAccount.id,
				kind: 'doubtful' as const,
				row: {},
				candidateTransactionIds: [],
				resolution: 'duplicate' as const,
			})),
		);
		const answeredImports = async () =>
			(await answered.findBy({bankAccountId: bankAccount.id})).map(({importId}) => importId);
		const [before] = await stored();
		expect(before.row).toMatchObject({id: kept.id, undoneAt: null});
		const fingerprints = await fingerprinterOverPreMigrationColumns(
			dataSource,
			['accounts', 'bank_connections'],
			[],
		);
		const untouched = await fingerprints();

		await run('up');
		const {undoneAt: _undoneAt, ...keptAfter} = before.row;
		expect(await stored()).toEqual([{row: keptAfter}]);
		expect(await answeredImports()).toEqual([kept.id]);
		expect(await fingerprints()).toEqual(untouched);
		const written = await imports.save(anImport('c'));
		expect(await imports.findOneByOrFail({id: written.id})).toMatchObject({fileHash: 'c'.repeat(64)});
		await imports.delete({id: written.id});

		await run('up');
		expect(await stored()).toEqual([{row: keptAfter}]);

		await run('down');
		expect(await stored()).toEqual([{row: {...keptAfter, undoneAt: null}}]);
		await run('up');
		expect(await stored()).toEqual([{row: keptAfter}]);
	});
});
