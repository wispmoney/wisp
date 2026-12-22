import {DataSource} from 'typeorm';

import {BANK_TRANSACTION_FINANCIAL_EVENT_TYPES} from '@modules/banking/bank-transaction-financial-event';

import {getApp} from '../../setup/e2e.setup';
import {countWrites} from '../../utils/migration-utils';
import {createOwner} from '../../utils/owner';
import {fingerprinterOverPreMigrationColumns} from '../../utils/table-fingerprints';

const MIGRATION_NAME = 'AddBankAccountBankIdentity20261121090000';
const EXCHANGE_PAIRING_MIGRATION_NAME = 'AddCurrencyExchangePairing20261004120000';

describe('AddBankAccountBankIdentity migration', () => {
	it("records each bank connection's institution name on its accounts and leaves imported-files accounts without one", async () => {
		const app = getApp();
		const ds = app.get(DataSource);
		const {bankData} = await createOwner({
			bankData: [
				{
					bankName: 'ABN AMRO',
					accounts: [{transactions: [{bookingDate: '2026-09-01', amount: '-12.50'}]}, {currency: 'USD'}],
				},
				{bankName: ' Example  Bank', bankCountry: 'DE', accounts: [{}]},
				{statementFiles: true, accounts: [{}]},
			],
		});
		const [bankAccount, savings, otherAccount, fileAccount] = bankData.flatMap(({bankAccounts}) => bankAccounts);

		const migration = ds.migrations.find(({name}) => name === MIGRATION_NAME);
		expect(migration).toBeDefined();
		const runner = ds.createQueryRunner();
		await runner.startTransaction();
		try {
			await migration!.down(runner);
			expect(await runner.hasColumn('bank_accounts', 'bankIdentity')).toBe(false);
			const fingerprints = await fingerprinterOverPreMigrationColumns(
				runner,
				['bank_accounts', 'bank_connections', 'bank_transactions'],
				['bankIdentity'],
			);
			const before = await fingerprints();

			await migration!.up(runner);

			const identities = async () =>
				Object.fromEntries(
					(
						(await runner.query(`SELECT "id", "bankIdentity" FROM "bank_accounts" WHERE "id" = ANY($1)`, [
							[bankAccount.id, savings.id, otherAccount.id, fileAccount.id],
						])) as Array<{id: string; bankIdentity: string | null}>
					).map(({id, bankIdentity}) => [id, bankIdentity]),
				);
			const migrated = {
				[bankAccount.id]: 'name:abn amro',
				[savings.id]: 'name:abn amro',
				[otherAccount.id]: 'name:example bank',
				[fileAccount.id]: null,
			};
			expect(await identities()).toEqual(migrated);
			expect(await fingerprints()).toEqual(before);

			await runner.query(`UPDATE "bank_accounts" SET "bankIdentity" = 'bic:EXMPDEFF' WHERE "id" = $1`, [
				fileAccount.id,
			]);
			expect((await identities())[fileAccount.id]).toBe('bic:EXMPDEFF');

			await migration!.down(runner);
			expect(await runner.hasColumn('bank_accounts', 'bankIdentity')).toBe(false);
			await migration!.up(runner);
			expect(await identities()).toEqual(migrated);

			const writes = await countWrites(runner, ['bank_accounts'], () => migration!.up(runner));
			expect(writes).toBe(0);
			expect(await identities()).toEqual(migrated);
		} finally {
			await runner.rollbackTransaction();
			await runner.release();
		}
	});

	it('lets an upgrade from before exchange pairing pair the existing history before the column exists', async () => {
		const app = getApp();
		const ds = app.get(DataSource);
		const exchange = {bookingDate: '2026-01-10', description: 'Exchanged to USD'};
		const {bankData} = await createOwner({
			bankData: [
				{
					accounts: [
						{transactions: [{...exchange, amount: '-10.00'}]},
						{currency: 'USD', transactions: [{...exchange, amount: '12.00'}]},
					],
				},
			],
		});
		const [debitId, creditId] = bankData[0].bankAccounts.map(({transactionIds}) => transactionIds[0]);
		const identity = ds.migrations.find(({name}) => name === MIGRATION_NAME)!;
		const pairing = ds.migrations.find(({name}) => name === EXCHANGE_PAIRING_MIGRATION_NAME)!;
		const runner = ds.createQueryRunner();
		await runner.startTransaction();
		try {
			await identity.down(runner);
			await pairing.down(runner);
			expect(await runner.hasColumn('bank_transactions', 'currencyExchangeCounterpartId')).toBe(false);

			await pairing.up(runner);

			const legs = (await runner.query(
				`SELECT "id", "financialEventType", "currencyExchangeCounterpartId" FROM "bank_transactions"
				WHERE "id" = ANY($1) ORDER BY "currency"`,
				[[debitId, creditId]],
			)) as Array<{id: string; financialEventType: string | null; currencyExchangeCounterpartId: string | null}>;
			expect(legs).toEqual([
				{
					id: debitId,
					financialEventType: BANK_TRANSACTION_FINANCIAL_EVENT_TYPES.CURRENCY_EXCHANGE,
					currencyExchangeCounterpartId: creditId,
				},
				{
					id: creditId,
					financialEventType: BANK_TRANSACTION_FINANCIAL_EVENT_TYPES.CURRENCY_EXCHANGE,
					currencyExchangeCounterpartId: debitId,
				},
			]);
			await identity.up(runner);
			expect(await runner.hasColumn('bank_accounts', 'bankIdentity')).toBe(true);
		} finally {
			await runner.rollbackTransaction();
			await runner.release();
		}
	});
});
