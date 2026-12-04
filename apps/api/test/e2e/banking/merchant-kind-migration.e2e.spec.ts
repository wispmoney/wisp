import {DataSource} from 'typeorm';

import {AddMerchantKind20261209090000} from '@core/database/migrations/20261209090000-add-merchant-kind';
import {Merchant} from '@modules/banking/merchant-logos/merchant.entity';

import {getApp} from '../../setup/e2e.setup';
import {createVerifiedAccount} from '../../utils/auth-utils';
import {MAILPIT_API_URL} from '../../utils/email-utils';

describe('AddMerchantKind migration', () => {
	it('adds an empty kind to existing merchants that identification can then store, applies nothing on a rerun, and reverts', async () => {
		const app = getApp();
		const dataSource = app.get(DataSource);
		const account = await createVerifiedAccount(app.getHttpServer(), MAILPIT_API_URL);
		const merchants = dataSource.getRepository(Merchant);
		const {id} = await merchants.save(
			merchants.create({accountId: account.id, key: 'example shop', status: 'IDENTIFIED', brand: 'Example Shop'}),
		);
		const run = async (direction: 'up' | 'down') => {
			const queryRunner = dataSource.createQueryRunner();
			try {
				await new AddMerchantKind20261209090000()[direction](queryRunner);
			} finally {
				await queryRunner.release();
			}
		};
		const stored = async () =>
			(await dataSource.query(`SELECT * FROM "merchants" WHERE "id" = $1`, [id]))[0] as Record<string, unknown>;

		await run('down');
		const before = await stored();
		expect(before).not.toHaveProperty('kind');
		const untouched = await fingerprints(dataSource);

		await run('up');
		expect(await stored()).toEqual({...before, kind: null});
		expect(await fingerprints(dataSource)).toEqual(untouched);
		await merchants.update({id, accountId: account.id}, {kind: 'BUSINESS'});
		const written = await stored();
		expect(written).toMatchObject({kind: 'BUSINESS', brand: 'Example Shop'});
		await run('up');
		expect(await stored()).toEqual(written);

		await run('down');
		const {kind: _kind, ...reverted} = written;
		expect(await stored()).toEqual(reverted);
		await run('up');
		expect(await stored()).toEqual({...reverted, kind: null});
	});
});

/** Row count and hash of every other table the migration could reach, over the columns that existed before it. */
async function fingerprints(dataSource: DataSource) {
	const result: Record<string, unknown> = {};
	for (const table of ['accounts', 'bank_history_changes', 'merchant_logos', 'merchants']) {
		const columns = (
			(await dataSource.query(
				`SELECT column_name FROM information_schema.columns
				WHERE table_name = $1 AND column_name <> 'kind' ORDER BY column_name`,
				[table],
			)) as Array<{column_name: string}>
		).map(({column_name}) => `"${column_name}"`);
		result[table] = await dataSource.query(
			`SELECT count(*)::int AS "rows", md5(coalesce(string_agg(row_text, '|' ORDER BY row_text), '')) AS "hash"
			FROM (SELECT ROW(${columns.join(', ')})::text AS row_text FROM "${table}") rows`,
		);
	}
	return result;
}
