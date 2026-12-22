import {DataSource} from 'typeorm';

import {AddMerchantSiteChecks20261222210000} from '@core/database/migrations/20261222210000-add-merchant-site-checks';
import {MerchantLogo} from '@modules/banking/merchant-logos/merchant-logo.entity';
import {Merchant} from '@modules/banking/merchant-logos/merchant.entity';

import {getApp} from '../../setup/e2e.setup';
import {rerunAndCountWrites} from '../../utils/migration-utils';
import {createOwner} from '../../utils/owner';
import {fingerprinterOverPreMigrationColumns} from '../../utils/table-fingerprints';

const CHANGED_COLUMNS = [
	'siteVerdict',
	'checkedSiteTextVersion',
	'siteDescription',
	'siteLanguage',
	'siteTextVersion',
	'textNamesDomain',
	'retryAfter',
	'attempts',
];

describe('AddMerchantSiteChecks migration', () => {
	it('makes every shown logo due for a refresh, gives site checks all their attempts, keeps every other value, applies nothing on a rerun, and reverts', async () => {
		const dataSource = getApp().get(DataSource);
		const {id: accountId} = await createOwner();
		const logos = dataSource.getRepository(MerchantLogo);
		const merchants = dataSource.getRepository(Merchant);
		const later = new Date(Date.now() + 24 * 60 * 60 * 1000);
		const shown = await logos.save(
			logos.create({
				domain: 'shown.example.test',
				status: 'READY',
				siteNames: ['Example Shop'],
				retryAfter: later,
			}),
		);
		const missing = await logos.save(
			logos.create({domain: 'missing.example.test', status: 'MISSING', retryAfter: later}),
		);
		const merchant = await merchants.save(
			merchants.create({accountId, key: 'example shop', status: 'IDENTIFIED', logoId: shown.id, attempts: 2}),
		);
		const migration = new AddMerchantSiteChecks20261222210000();
		const run = async (direction: 'up' | 'down') => {
			const queryRunner = dataSource.createQueryRunner();
			try {
				await migration[direction](queryRunner);
			} finally {
				await queryRunner.release();
			}
		};
		const storedLogo = async (id: string) =>
			(await dataSource.query(`SELECT * FROM "merchant_logos" WHERE "id" = $1`, [id]))[0] as Record<
				string,
				unknown
			>;

		await run('down');
		expect(await storedLogo(shown.id)).toMatchObject({textNamesDomain: false, retryAfter: later});
		const fingerprints = await fingerprinterOverPreMigrationColumns(
			dataSource,
			['accounts', 'merchants', 'merchant_logos'],
			CHANGED_COLUMNS,
		);
		const untouched = await fingerprints();

		await run('up');
		expect((await logos.findOneByOrFail({id: shown.id})).retryAfter!.getTime()).toBeLessThanOrEqual(Date.now());
		expect((await logos.findOneByOrFail({id: missing.id})).retryAfter).toEqual(later);
		expect(await storedLogo(shown.id)).not.toHaveProperty('textNamesDomain');
		expect(await merchants.findOneByOrFail({id: merchant.id, accountId})).toMatchObject({attempts: 0});
		expect(await fingerprints()).toEqual(untouched);

		await logos.update(shown.id, {
			siteDescription: 'Groceries',
			siteLanguage: 'en',
			siteTextVersion: 'a',
			retryAfter: later,
		});
		await merchants.update(
			{id: merchant.id, accountId},
			{siteVerdict: 'SAME', checkedSiteTextVersion: 'a', attempts: 1},
		);
		expect(await rerunAndCountWrites(dataSource, ['merchants', 'merchant_logos'], migration)).toBe(0);
		expect(await merchants.findOneByOrFail({id: merchant.id, accountId})).toMatchObject({siteVerdict: 'SAME'});
		const written = await fingerprints();

		await run('down');
		expect(await fingerprints()).toEqual(written);
		await run('up');
		expect(await merchants.findOneByOrFail({id: merchant.id, accountId})).toMatchObject({siteVerdict: null});
	});
});
