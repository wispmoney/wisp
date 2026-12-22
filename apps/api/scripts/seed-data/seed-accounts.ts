import {INestApplicationContext} from '@nestjs/common';
import {getRepositoryToken} from '@nestjs/typeorm';
import {Repository} from 'typeorm';

import {ConfigurationService} from '@core/config/config.service';
import {Account} from '@modules/account/account.entity';

import {
	EMAIL_CHANGE_ACCOUNT_EMAIL,
	EMAIL_CHANGE_ACCOUNT_NAME,
	EMAIL_CHANGE_ACCOUNT_PASSWORD,
	HOME_ACCOUNT_EMAIL,
	HOME_ACCOUNT_NAME,
	HOME_ACCOUNT_PASSWORD,
	PW_CHANGE_ACCOUNT_EMAIL,
	PW_CHANGE_ACCOUNT_NAME,
	PW_CHANGE_ACCOUNT_PASSWORD,
	PW_RESET_ACCOUNT_EMAIL,
	PW_RESET_ACCOUNT_NAME,
	PW_RESET_ACCOUNT_PASSWORD,
	RECURRING_ACCOUNT_EMAIL,
	RECURRING_ACCOUNT_NAME,
	RECURRING_ACCOUNT_PASSWORD,
	SESSION_TEST_ACCOUNT_EMAIL,
	SESSION_TEST_ACCOUNT_NAME,
	SESSION_TEST_ACCOUNT_PASSWORD,
	UNVERIFIED_ACCOUNT_EMAIL,
	UNVERIFIED_ACCOUNT_NAME,
	UNVERIFIED_ACCOUNT_PASSWORD,
	VERIFIED_ACCOUNT_EMAIL,
	VERIFIED_ACCOUNT_NAME,
	VERIFIED_ACCOUNT_PASSWORD,
} from './seed.constants';

export const SEEDED_ACCOUNTS = [
	[
		VERIFIED_ACCOUNT_NAME,
		VERIFIED_ACCOUNT_EMAIL,
		VERIFIED_ACCOUNT_PASSWORD,
		'$argon2id$v=19$m=65536,t=3,p=4$zL9p4FX/WVKC3KB20Wix7A$fwNQzdfk+6yau6OCpiTfSQoTUJAl+/wk5GgngMZVWxg',
		true,
	],
	[
		UNVERIFIED_ACCOUNT_NAME,
		UNVERIFIED_ACCOUNT_EMAIL,
		UNVERIFIED_ACCOUNT_PASSWORD,
		'$argon2id$v=19$m=65536,t=3,p=4$4o/GsLe5xjBlJ45q25WcvA$vVKhCERKVaPOxgKQjdT2CVOUMxCFE+itP25cW52CdVA',
		false,
	],
	[
		PW_CHANGE_ACCOUNT_NAME,
		PW_CHANGE_ACCOUNT_EMAIL,
		PW_CHANGE_ACCOUNT_PASSWORD,
		'$argon2id$v=19$m=65536,t=3,p=4$91zrHMmfojfFizn6G0xN3Q$/XZMxVHdXFHj1ewT4AcWsilHrrC/crFO3g3uWPWb55Q',
		true,
	],
	[
		PW_RESET_ACCOUNT_NAME,
		PW_RESET_ACCOUNT_EMAIL,
		PW_RESET_ACCOUNT_PASSWORD,
		'$argon2id$v=19$m=65536,t=3,p=4$IVAjQdZbNtF6FRGEqreESg$8zFDHtmLthHmD7jlJ7yiPKOWZpG5+cMAFfZCsxhAXmA',
		true,
	],
	[
		EMAIL_CHANGE_ACCOUNT_NAME,
		EMAIL_CHANGE_ACCOUNT_EMAIL,
		EMAIL_CHANGE_ACCOUNT_PASSWORD,
		'$argon2id$v=19$m=65536,t=3,p=4$ZGS1djuJfEUHOnLX8o8WvA$Pf2nU75I9kxZGHgiaB5liZkSQ/c9InpyQG5yvLI6J7s',
		true,
	],
	[
		SESSION_TEST_ACCOUNT_NAME,
		SESSION_TEST_ACCOUNT_EMAIL,
		SESSION_TEST_ACCOUNT_PASSWORD,
		'$argon2id$v=19$m=65536,t=3,p=4$71eB+/s3fYxYPZfAUIOEAg$H3/wNEX7hZUzlVncbfkn05t5ZkQ1yFZj7+LKatOTBZ0',
		true,
	],
	[
		RECURRING_ACCOUNT_NAME,
		RECURRING_ACCOUNT_EMAIL,
		RECURRING_ACCOUNT_PASSWORD,
		'$argon2id$v=19$m=65536,t=3,p=4$+vzRmAHxI2g4XGCqH9e/UQ$Zkh/2njJTxDVVoZoaFAIUlglw0DV9597/eAnYSRqYTE',
		true,
	],
	[
		HOME_ACCOUNT_NAME,
		HOME_ACCOUNT_EMAIL,
		HOME_ACCOUNT_PASSWORD,
		'$argon2id$v=19$m=65536,t=3,p=4$6gS4i/Gp+/eGSF0CORe12A$I3bcnlHsmLYG1H4Ir5sjpZQexiHo01YEJHnnvISyq4U',
		true,
	],
] as const;

export async function seedAccounts(app: INestApplicationContext) {
	const accountRepository = app.get<Repository<Account>>(getRepositoryToken(Account));
	const bankSyncEnabled = app.get(ConfigurationService).get('BANK_SYNC_DEFAULT');

	const accounts = SEEDED_ACCOUNTS.map(([name, email, , passwordHash, isEmailVerified]) =>
		accountRepository.create({name, email, password: passwordHash, isEmailVerified, bankSyncEnabled}),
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
