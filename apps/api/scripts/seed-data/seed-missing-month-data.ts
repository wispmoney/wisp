import {INestApplicationContext} from '@nestjs/common';

import {BankingFixtures, bookedRow} from './banking-fixtures';
import {confirmSeededEuroAccount} from './seed-accounts';
import {MISSING_MONTH_ACCOUNT_EMAIL} from './seed.constants';

const market = {counterpartyName: 'Example Market', description: 'Example Market', category: 'GROCERIES'};

export async function seedMissingMonthData(app: INestApplicationContext) {
	const fixtures = new BankingFixtures(app);
	const account = await confirmSeededEuroAccount(app, MISSING_MONTH_ACCOUNT_EMAIL, {timeZone: 'Europe/Amsterdam'});
	const connection = await fixtures.createConnection(account, {
		providerSessionId: 'seed-missing-month-session',
		lastSyncedAt: new Date('2026-09-30T12:00:00.000Z'),
	});
	const [earlier, current] = await fixtures.createBankAccounts(connection, [
		{
			providerAccountId: 'seed-missing-month-earlier',
			identificationHash: 'seed-missing-month-earlier-hash',
			name: 'Earlier account',
			transactionsFetchedThrough: '2026-06-30',
		},
		{
			providerAccountId: 'seed-missing-month-current',
			identificationHash: 'seed-missing-month-current-hash',
			name: 'Current account',
			transactionsFetchedThrough: '2026-09-30',
		},
	]);
	await fixtures.createTransactions(
		earlier,
		['2026-04-05', '2026-05-05', '2026-06-05'].map((date) => bookedRow(date, '-40.00', market)),
	);
	await fixtures.createTransactions(
		current,
		['2026-08-05', '2026-08-20', '2026-09-05', '2026-09-20'].map((date) => bookedRow(date, '-30.00', market)),
	);
}
