import {INestApplicationContext} from '@nestjs/common';
import {getRepositoryToken} from '@nestjs/typeorm';
import {Repository} from 'typeorm';

import {ConfigurationService} from '@core/config/config.service';
import {Account} from '@modules/account/account.entity';

import {
	EXAMPLE_ACCOUNT_EMAIL,
	EXAMPLE_ACCOUNT_PASSWORD,
	HOME_ACCOUNTS_ACCOUNT_EMAIL,
	HOME_ACCOUNTS_ACCOUNT_PASSWORD,
	HOME_ACCOUNT_EMAIL,
	HOME_ACCOUNT_PASSWORD,
	RECURRING_ACCOUNT_EMAIL,
	RECURRING_ACCOUNT_PASSWORD,
	SESSION_TEST_ACCOUNT_EMAIL,
	SESSION_TEST_ACCOUNT_PASSWORD,
	UNVERIFIED_ACCOUNT_EMAIL,
	UNVERIFIED_ACCOUNT_PASSWORD,
	VERIFIED_ACCOUNT_EMAIL,
	VERIFIED_ACCOUNT_PASSWORD,
} from './seed.constants';

export const SEEDED_ACCOUNTS = [
	[
		VERIFIED_ACCOUNT_EMAIL,
		VERIFIED_ACCOUNT_PASSWORD,
		'$argon2id$v=19$m=65536,t=3,p=4$zL9p4FX/WVKC3KB20Wix7A$fwNQzdfk+6yau6OCpiTfSQoTUJAl+/wk5GgngMZVWxg',
		true,
	],
	[
		UNVERIFIED_ACCOUNT_EMAIL,
		UNVERIFIED_ACCOUNT_PASSWORD,
		'$argon2id$v=19$m=65536,t=3,p=4$4o/GsLe5xjBlJ45q25WcvA$vVKhCERKVaPOxgKQjdT2CVOUMxCFE+itP25cW52CdVA',
		false,
	],
	[
		SESSION_TEST_ACCOUNT_EMAIL,
		SESSION_TEST_ACCOUNT_PASSWORD,
		'$argon2id$v=19$m=65536,t=3,p=4$71eB+/s3fYxYPZfAUIOEAg$H3/wNEX7hZUzlVncbfkn05t5ZkQ1yFZj7+LKatOTBZ0',
		true,
	],
	[
		RECURRING_ACCOUNT_EMAIL,
		RECURRING_ACCOUNT_PASSWORD,
		'$argon2id$v=19$m=65536,t=3,p=4$+vzRmAHxI2g4XGCqH9e/UQ$Zkh/2njJTxDVVoZoaFAIUlglw0DV9597/eAnYSRqYTE',
		true,
	],
	[
		HOME_ACCOUNT_EMAIL,
		HOME_ACCOUNT_PASSWORD,
		'$argon2id$v=19$m=65536,t=3,p=4$6gS4i/Gp+/eGSF0CORe12A$I3bcnlHsmLYG1H4Ir5sjpZQexiHo01YEJHnnvISyq4U',
		true,
	],
	[
		HOME_ACCOUNTS_ACCOUNT_EMAIL,
		HOME_ACCOUNTS_ACCOUNT_PASSWORD,
		'$argon2id$v=19$m=65536,t=3,p=4$G/HMf6nrUuIWH59Dgz5i3g$wjprKqTmxUhYE4hUSWOOgtODa5hWVePJrPDhZg065XY',
		true,
	],
	[
		EXAMPLE_ACCOUNT_EMAIL,
		EXAMPLE_ACCOUNT_PASSWORD,
		'$argon2id$v=19$m=65536,t=3,p=4$nRfGeou60e+b8pPx2w+nqg$XPtCZ8x7WZduJyyuNSt+snvR62m3Lt1C/nZxu8LQ+Ds',
		true,
	],
] as const;

export async function seedAccounts(app: INestApplicationContext) {
	const accountRepository = app.get<Repository<Account>>(getRepositoryToken(Account));
	const bankSyncEnabled = app.get(ConfigurationService).get('BANK_SYNC_DEFAULT');

	const accounts = SEEDED_ACCOUNTS.map(([email, , passwordHash, isEmailVerified]) =>
		accountRepository.create({email, password: passwordHash, isEmailVerified, bankSyncEnabled}),
	);
	await accountRepository.save(accounts);
}

export async function confirmSeededEuroAccount(
	app: INestApplicationContext,
	email: string,
	values: Partial<Pick<Account, 'timeZone'>> = {},
) {
	const accounts = app.get<Repository<Account>>(getRepositoryToken(Account));
	const account = await accounts.findOneByOrFail({email});
	await accounts.update(account.id, {baseCurrency: 'EUR', baseCurrencyState: 'CONFIRMED', ...values});
	return account;
}
