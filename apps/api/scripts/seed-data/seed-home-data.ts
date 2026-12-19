import {INestApplicationContext} from '@nestjs/common';
import {getRepositoryToken} from '@nestjs/typeorm';
import {Repository} from 'typeorm';

import {Account} from '@modules/account/account.entity';
import {BankConnection} from '@modules/banking/bank-connection.entity';
import {BankImport} from '@modules/file-import/bank-import.entity';

import {BankingFixtures, bookedRow} from './banking-fixtures';
import {
	HOME_ACCOUNTS_ACCOUNT_EMAIL,
	HOME_ACCOUNT_EMAIL,
	HOME_GAP_ACCOUNT_EMAIL,
	HOME_SHORT_ACCOUNT_EMAIL,
} from './seed.constants';

const USUAL_MONTHS = ['2026-04', '2026-05', '2026-06', '2026-07', '2026-08', '2026-09'];
const GROCERIES = [
	['-62.40', '-48.10', '-81.25'],
	['-55.00', '-51.30', '-77.80'],
	['-70.15', '-44.60', '-90.05'],
	['-58.70', '-49.95', '-84.40'],
	['-66.20', '-53.35', '-79.10'],
	['-61.85', '-47.70', '-88.65'],
];
const SYNCED_THROUGH = '2026-10-14';

const payee = (name: string, category: string | null) => ({counterpartyName: name, description: name, category});

const usualMonths = () => [
	bookedRow('2026-03-28', '-35.00', payee('Example Cafe', 'EATING_OUT')),
	...USUAL_MONTHS.flatMap((month, index) => [
		bookedRow(`${month}-01`, '-950.00', payee('Example Housing', 'HOUSING_AND_UTILITIES')),
		bookedRow(`${month}-05`, GROCERIES[index][0], payee('Example Market', 'GROCERIES')),
		bookedRow(`${month}-08`, '-32.50', payee('Example Cafe', 'EATING_OUT')),
		bookedRow(`${month}-12`, GROCERIES[index][1], payee('Example Market', 'GROCERIES')),
		bookedRow(`${month}-20`, GROCERIES[index][2], payee('Example Market', 'GROCERIES')),
		bookedRow(`${month}-25`, '2600.00', payee('Example Employer', 'INCOME')),
	]),
];

class Household {
	private readonly fixtures: BankingFixtures;
	private readonly imports: Repository<BankImport>;

	constructor(
		app: INestApplicationContext,
		private readonly account: Account,
	) {
		this.fixtures = new BankingFixtures(app);
		this.imports = app.get<Repository<BankImport>>(getRepositoryToken(BankImport));
	}

	static async of(app: INestApplicationContext, email: string) {
		const accounts = app.get<Repository<Account>>(getRepositoryToken(Account));
		const account = await accounts.findOneByOrFail({email});
		await accounts.update(account.id, {
			baseCurrency: 'EUR',
			baseCurrencyState: 'CONFIRMED',
			timeZone: 'Europe/Amsterdam',
		});
		return new Household(app, account);
	}

	async synced(key: string, name: string, balance: string, rows: ReturnType<typeof bookedRow>[]) {
		const connection = await this.fixtures.createConnection(this.account, {
			aspspName: 'Example Bank',
			providerSessionId: `seed-${key}-session`,
			lastSyncedAt: new Date(`${SYNCED_THROUGH}T09:00:00.000Z`),
		});
		await this.fixtures.createSyncRun(connection, {
			startedAt: new Date(`${SYNCED_THROUGH}T08:59:50.000Z`),
			finishedAt: new Date(`${SYNCED_THROUGH}T09:00:00.000Z`),
			requestedTo: SYNCED_THROUGH,
		});
		const bankAccount = await this.fixtures.createBankAccount(connection, {
			providerAccountId: `seed-${key}-account`,
			identificationHash: `seed-${key}-hash`,
			name,
			cashAccountType: 'CACC',
			currentBalanceAmount: balance,
			currentBalanceType: 'AVAILABLE',
			balanceUpdatedAt: new Date(`${SYNCED_THROUGH}T09:00:00.000Z`),
			transactionsFetchedThrough: SYNCED_THROUGH,
		});
		await this.fixtures.createTransactions(bankAccount, rows);
		return bankAccount;
	}

	private filesConnection?: BankConnection;

	async imported(
		key: string,
		name: string,
		balance: {amount: string; on: string},
		statements: Array<{from: string; to: string; missing?: {from: string; to: string; amount: string}}>,
		rows: ReturnType<typeof bookedRow>[],
	) {
		this.filesConnection ??= await this.fixtures.createConnection(this.account, {
			provider: 'file',
			aspspName: 'Imported files',
			aspspCountry: 'ZZ',
			consentValidUntil: null,
		});
		const bankAccount = await this.fixtures.createBankAccount(this.filesConnection, {
			providerAccountId: `seed-${key}`,
			identificationHash: `seed-${key}-hash`,
			name,
			cashAccountType: 'SVGS',
			currentBalanceAmount: balance.amount,
			balanceUpdatedAt: new Date(`${balance.on}T00:00:00.000Z`),
		});
		await this.fixtures.createTransactions(bankAccount, rows);
		await this.imports.save(
			statements.map(({from, to, missing}, index) =>
				this.imports.create({
					accountId: this.account.id,
					bankConnectionId: this.filesConnection!.id,
					fileHash: `seed-${key}-import-${index}`,
					format: 'camt053',
					filesCount: 1,
					rowsParsed: rows.length,
					rowsAdded: rows.length,
					rowsAlreadyPresent: 0,
					dateFrom: from,
					dateTo: to,
					bankAccountIds: [bankAccount.id],
					createdBankAccountIds: index === 0 ? [bankAccount.id] : [],
					statementGaps: missing ? [{...missing, bankAccountId: bankAccount.id, currency: 'EUR'}] : [],
				}),
			),
		);
		return bankAccount;
	}
}

export async function seedHomeData(app: INestApplicationContext) {
	await seedFiguresHousehold(app);
	await seedAccountsHousehold(app);
	await seedGapHousehold(app);
	await seedShortHousehold(app);
}

async function seedFiguresHousehold(app: INestApplicationContext) {
	const home = await Household.of(app, HOME_ACCOUNT_EMAIL);
	await home.synced('home', 'Current account', '2184.60', [
		...usualMonths(),
		bookedRow('2026-10-01', '-950.00', payee('Example Housing', 'HOUSING_AND_UTILITIES')),
		bookedRow('2026-10-04', '-41.20', payee('Example Market', 'GROCERIES')),
		bookedRow('2026-10-05', '-20.00', payee('Example Bakery', 'GROCERIES')),
		bookedRow('2026-10-08', '-28.90', payee('Example Cafe', 'EATING_OUT')),
		bookedRow('2026-10-09', '-400.00', {
			...payee('Alex Example', 'TRANSFER_OUT'),
			ownTransferEvidence: 'NAME',
		}),
		bookedRow('2026-10-10', '-30.00', {
			...payee('Example Travel Shop', 'SHOPPING'),
			currency: 'USD',
			amountInBaseCurrency: null,
		}),
		bookedRow('2026-10-11', '-64.00', payee('Example Shop', 'NEEDS_REVIEW')),
		bookedRow('2026-10-12', '15.00', payee('Example Market', 'REFUND')),
		bookedRow('2026-10-13', '-19.99', payee('Example Bookshop', 'NEEDS_REVIEW')),
	]);
	await home.imported(
		'home-savings',
		'Savings',
		{amount: '5400.00', on: '2026-10-02'},
		[{from: '2026-03-01', to: '2026-10-02'}],
		[
			bookedRow('2026-03-03', '200.00', payee('Example Interest', 'INCOME')),
			bookedRow('2026-09-03', '200.00', payee('Example Interest', 'INCOME')),
			bookedRow('2026-10-02', '-15.00', payee('Example Fees', 'SERVICES')),
		],
	);
}

async function seedAccountsHousehold(app: INestApplicationContext) {
	const home = await Household.of(app, HOME_ACCOUNTS_ACCOUNT_EMAIL);
	await home.synced('home-accounts', 'Current account', '1840.00', [
		...usualMonths(),
		bookedRow('2026-10-01', '-950.00', payee('Example Housing', 'HOUSING_AND_UTILITIES')),
		bookedRow('2026-10-05', '-58.40', payee('Example Market', 'GROCERIES')),
	]);
	await home.synced('home-accounts-new', 'New account', '300.00', [
		bookedRow('2026-10-06', '-12.00', payee('Example Kiosk', 'EATING_OUT')),
	]);
	await home.imported(
		'home-accounts-card',
		'Old card',
		{amount: '-25.00', on: '2026-08-31'},
		[{from: '2026-03-01', to: '2026-08-31'}],
		[bookedRow('2026-08-14', '-25.00', payee('Example Cinema', 'ENTERTAINMENT'))],
	);
}

async function seedGapHousehold(app: INestApplicationContext) {
	const home = await Household.of(app, HOME_GAP_ACCOUNT_EMAIL);
	await home.imported(
		'home-gap',
		'Joint account',
		{amount: '3100.00', on: SYNCED_THROUGH},
		[
			{from: '2026-03-01', to: '2026-10-03'},
			{from: '2026-10-08', to: SYNCED_THROUGH, missing: {from: '2026-10-04', to: '2026-10-07', amount: '-25.00'}},
		],
		[
			...USUAL_MONTHS.map((month) =>
				bookedRow(`${month}-10`, '-500.00', payee('Example Housing', 'HOUSING_AND_UTILITIES')),
			),
			bookedRow('2026-10-02', '-40.00', payee('Example Market', 'GROCERIES')),
			bookedRow('2026-10-09', '-30.00', payee('Example Cafe', 'EATING_OUT')),
		],
	);
}

async function seedShortHousehold(app: INestApplicationContext) {
	const home = await Household.of(app, HOME_SHORT_ACCOUNT_EMAIL);
	await home.synced('home-short', 'Current account', '640.00', [
		bookedRow('2026-10-01', '-22.50', payee('Example Market', 'GROCERIES')),
		bookedRow('2026-10-07', '-48.00', payee('Example Pharmacy', 'HEALTH')),
	]);
}
