import {INestApplicationContext} from '@nestjs/common';

import {BankingFixtures, bookedRow} from './banking-fixtures';
import {confirmSeededEuroAccount} from './seed-accounts';
import {LEFT_OUT_ACCOUNT_EMAIL} from './seed.constants';

const SEEDED_LEFT_OUT_IDS = {
	cafe: '00000000-0000-4000-8000-000000000501',
	bookshop: '00000000-0000-4000-8000-000000000502',
	market: '00000000-0000-4000-8000-000000000503',
	salary: '00000000-0000-4000-8000-000000000504',
} as const;

export async function seedLeftOutData(app: INestApplicationContext) {
	const account = await confirmSeededEuroAccount(app, LEFT_OUT_ACCOUNT_EMAIL);
	const fixtures = new BankingFixtures(app);
	const connection = await fixtures.createConnection(account, {
		providerSessionId: 'seed-left-out-session',
		lastSyncedAt: new Date('2026-09-21T12:00:00.000Z'),
	});
	const bankAccount = await fixtures.createBankAccount(connection, {
		providerAccountId: 'seed-left-out-account',
		identificationHash: 'seed-left-out-hash',
	});
	const ids = SEEDED_LEFT_OUT_IDS;
	const payee = (name: string) => ({description: name, counterpartyName: name});
	await fixtures.createTransactions(bankAccount, [
		bookedRow('2026-09-20', '-4.50', {id: ids.cafe, ...payee('Example Cafe'), category: 'EATING_OUT'}),
		bookedRow('2026-09-18', '-12.00', {id: ids.bookshop, ...payee('Example Bookshop')}),
		bookedRow('2026-09-15', '-23.40', {id: ids.market, ...payee('Example Market'), category: 'GROCERIES'}),
		bookedRow('2026-09-01', '1500.00', {id: ids.salary, ...payee('Example Employer'), category: 'INCOME'}),
	]);
}
