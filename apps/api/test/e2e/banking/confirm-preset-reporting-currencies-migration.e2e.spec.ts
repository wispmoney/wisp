import {getRepositoryToken} from '@nestjs/typeorm';
import {type ReportingCurrency} from '@wisp/contracts';
import {DataSource, Repository} from 'typeorm';

import {ConfirmPresetReportingCurrencies20261119150000} from '@core/database/migrations/20261119150000-confirm-preset-reporting-currencies';
import {Account} from '@modules/account/account.entity';

import {getApp} from '../../setup/e2e.setup';
import {createOwner, storeBankData} from '../../utils/owner';

describe('ConfirmPresetReportingCurrencies migration', () => {
	it('records a currency set before owners could choose one as chosen, so the owner is not asked again', async () => {
		const app = getApp();
		const accounts: Repository<Account> = app.get(getRepositoryToken(Account));
		const {id: presetId, agent} = await createOwner({
			bankData: [{accounts: [{currency: 'EUR'}, {currency: 'GBP'}]}],
		});
		const {id: statelessId} = await createOwner();
		await accounts.query(
			`UPDATE "accounts" SET "baseCurrency" = 'CHF', "baseCurrencyState" = 'PRESET' WHERE "id" = $1`,
			[presetId],
		);
		await accounts.query(
			`UPDATE "accounts" SET "baseCurrency" = 'USD', "baseCurrencyState" = NULL WHERE "id" = $1`,
			[statelessId],
		);

		const queryRunner = app.get(DataSource).createQueryRunner();
		try {
			await new ConfirmPresetReportingCurrencies20261119150000().up(queryRunner);
		} finally {
			await queryRunner.release();
		}

		expect(await accounts.findOneByOrFail({id: presetId})).toMatchObject({
			baseCurrency: 'CHF',
			baseCurrencyState: 'CONFIRMED',
		});
		expect(await accounts.findOneByOrFail({id: statelessId})).toMatchObject({
			baseCurrency: 'USD',
			baseCurrencyState: 'CONFIRMED',
		});
		await storeBankData(agent, {accounts: [{currency: 'GBP'}]});
		expect((await agent.get('/reporting-currency').expect(200)).body as ReportingCurrency).toMatchObject({
			currency: 'CHF',
			confirmed: true,
			setupRequired: false,
		});
	});
});
