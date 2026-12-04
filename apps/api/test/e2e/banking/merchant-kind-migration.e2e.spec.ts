import {DataSource} from 'typeorm';

import {AddMerchantKind20261209090000} from '@core/database/migrations/20261209090000-add-merchant-kind';
import {Merchant} from '@modules/banking/merchant-logos/merchant.entity';

import {getApp} from '../../setup/e2e.setup';
import {createVerifiedAccount} from '../../utils/auth-utils';
import {MAILPIT_API_URL} from '../../utils/email-utils';
import {tableFingerprints} from '../../utils/table-fingerprints';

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
			(
				await dataSource.query(`SELECT * FROM "merchants" WHERE "id" = $1 AND "accountId" = $2`, [
					id,
					account.id,
				])
			)[0] as Record<string, unknown>;

		const fingerprints = () =>
			tableFingerprints(
				dataSource,
				['accounts', 'bank_history_changes', 'merchant_logos', 'merchants'],
				['kind'],
			);
		// xmin changes on every write to a row, so an unchanged xmin proves a rerun left the rows alone.
		const rowVersions = () =>
			dataSource.query(`SELECT "id", xmin::text FROM "merchants" ORDER BY "id"`) as Promise<unknown[]>;

		await run('down');
		const before = await stored();
		expect(before).not.toHaveProperty('kind');
		const untouched = await fingerprints();

		await run('up');
		expect(await stored()).toEqual({...before, kind: null});
		expect(await fingerprints()).toEqual(untouched);
		await merchants.update({id, accountId: account.id}, {kind: 'BUSINESS'});
		const written = await stored();
		expect(written).toMatchObject({kind: 'BUSINESS', brand: 'Example Shop'});
		const versions = await rowVersions();
		await run('up');
		expect(await rowVersions()).toEqual(versions);
		expect(await stored()).toEqual(written);

		await run('down');
		const {kind: _kind, ...reverted} = written;
		expect(await stored()).toEqual(reverted);
		await run('up');
		expect(await stored()).toEqual({...reverted, kind: null});
	});
});
