import {INestApplicationContext} from '@nestjs/common';
import {getRepositoryToken} from '@nestjs/typeorm';
import argon2 from 'argon2';
import {Repository} from 'typeorm';

import {ConfigurationService} from '@core/config/config.service';
import {Account} from '@modules/account/account.entity';

import {
	BULK_CATEGORY_ACCOUNT_EMAIL,
	BULK_CATEGORY_ACCOUNT_NAME,
	BULK_CATEGORY_ACCOUNT_PASSWORD,
	EMAIL_CHANGE_ACCOUNT_EMAIL,
	EMAIL_CHANGE_ACCOUNT_NAME,
	EMAIL_CHANGE_ACCOUNT_PASSWORD,
	HOME_ACCOUNT_EMAIL,
	HOME_ACCOUNT_NAME,
	HOME_ACCOUNT_PASSWORD,
	LEFT_OUT_ACCOUNT_EMAIL,
	LEFT_OUT_ACCOUNT_NAME,
	LEFT_OUT_ACCOUNT_PASSWORD,
	MISSING_MONTH_ACCOUNT_EMAIL,
	MISSING_MONTH_ACCOUNT_NAME,
	MISSING_MONTH_ACCOUNT_PASSWORD,
	OWN_TRANSFER_ACCOUNT_EMAIL,
	OWN_TRANSFER_ACCOUNT_NAME,
	OWN_TRANSFER_ACCOUNT_PASSWORD,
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

const SEEDED_ACCOUNTS = [
	[VERIFIED_ACCOUNT_NAME, VERIFIED_ACCOUNT_EMAIL, VERIFIED_ACCOUNT_PASSWORD, true],
	[UNVERIFIED_ACCOUNT_NAME, UNVERIFIED_ACCOUNT_EMAIL, UNVERIFIED_ACCOUNT_PASSWORD, false],
	[PW_CHANGE_ACCOUNT_NAME, PW_CHANGE_ACCOUNT_EMAIL, PW_CHANGE_ACCOUNT_PASSWORD, true],
	[PW_RESET_ACCOUNT_NAME, PW_RESET_ACCOUNT_EMAIL, PW_RESET_ACCOUNT_PASSWORD, true],
	[EMAIL_CHANGE_ACCOUNT_NAME, EMAIL_CHANGE_ACCOUNT_EMAIL, EMAIL_CHANGE_ACCOUNT_PASSWORD, true],
	[SESSION_TEST_ACCOUNT_NAME, SESSION_TEST_ACCOUNT_EMAIL, SESSION_TEST_ACCOUNT_PASSWORD, true],
	[OWN_TRANSFER_ACCOUNT_NAME, OWN_TRANSFER_ACCOUNT_EMAIL, OWN_TRANSFER_ACCOUNT_PASSWORD, true],
	[BULK_CATEGORY_ACCOUNT_NAME, BULK_CATEGORY_ACCOUNT_EMAIL, BULK_CATEGORY_ACCOUNT_PASSWORD, true],
	[LEFT_OUT_ACCOUNT_NAME, LEFT_OUT_ACCOUNT_EMAIL, LEFT_OUT_ACCOUNT_PASSWORD, true],
	[RECURRING_ACCOUNT_NAME, RECURRING_ACCOUNT_EMAIL, RECURRING_ACCOUNT_PASSWORD, true],
	[HOME_ACCOUNT_NAME, HOME_ACCOUNT_EMAIL, HOME_ACCOUNT_PASSWORD, true],
	[MISSING_MONTH_ACCOUNT_NAME, MISSING_MONTH_ACCOUNT_EMAIL, MISSING_MONTH_ACCOUNT_PASSWORD, true],
] as const;

export async function seedAccounts(app: INestApplicationContext) {
	const accountRepository = app.get<Repository<Account>>(getRepositoryToken(Account));
	const bankSyncEnabled = app.get(ConfigurationService).get('BANK_SYNC_DEFAULT');

	const accounts = await Promise.all(
		SEEDED_ACCOUNTS.map(async ([name, email, password, isEmailVerified]) =>
			accountRepository.create({
				name,
				email,
				password: await argon2.hash(password),
				isEmailVerified,
				bankSyncEnabled,
			}),
		),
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
