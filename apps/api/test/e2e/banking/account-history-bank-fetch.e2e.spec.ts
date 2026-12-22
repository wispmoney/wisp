import {INestApplication} from '@nestjs/common';
import {getRepositoryToken} from '@nestjs/typeorm';
import {Repository} from 'typeorm';

import {dateInAppTimeZone} from '@core/time/app-time-zone';
import {BankTransaction} from '@modules/banking/bank-transaction.entity';
import {addDays} from '@modules/banking/banking.utils';
import {EnableBankingTransaction} from '@modules/banking/sync/enable-banking.types';
import {AccountHistoryWriterService} from '@modules/banking/transactions/account-history-writer.service';

import {getApp} from '../../setup/e2e.setup';
import {saveImportRecord, storedBankAccount} from '../../utils/account-history';
import {createOwner} from '../../utils/owner';

const today = dateInAppTimeZone(new Date());
const day = (daysAgo: number) => addDays(today, -daysAgo);

type Fetch = {
	transactions: EnableBankingTransaction[];
	dateFrom: string;
	succeeded?: boolean;
	complete?: boolean;
};

describe('Recording a bank fetch for an account', () => {
	let app: INestApplication;
	let rows: Repository<BankTransaction>;
	let writer: AccountHistoryWriterService;

	beforeAll(() => {
		app = getApp();
		rows = app.get(getRepositoryToken(BankTransaction));
		writer = app.get(AccountHistoryWriterService);
	});

	// apps/api/docs/e2e-and-seeding.md, "Reusing test setup": the refresh after a write links counterparts, and these tests call the writer alone.
	const pairAsOwnTransfer = (id: string, ownTransferCounterpartId: string) =>
		rows.update({id}, {ownTransferCounterpartId});

	async function recordFetch(
		ownerId: string,
		bankAccountId: string,
		{transactions, dateFrom, succeeded = true, complete = true}: Fetch,
	) {
		const bankAccount = await storedBankAccount(bankAccountId);
		return writer.write(ownerId, {}, (write) =>
			writer.recordBankFetch(write, {
				connection: bankAccount.bankConnection,
				bankAccount,
				transactions,
				fetchOptions: {strategy: 'default', dateFrom},
				succeeded,
				complete,
				fetchedThrough: today,
			}),
		);
	}

	const booked = (fields: Partial<EnableBankingTransaction>): EnableBankingTransaction => ({
		amount: '12.00',
		currency: 'EUR',
		creditDebitIndicator: 'DBIT',
		status: 'BOOK',
		...fields,
	});
	const pending = (entryReference: string, amount: string, onDay: string) =>
		booked({
			entryReference,
			amount,
			status: 'PDNG',
			transactionDate: onDay,
			bookingDate: onDay,
			bookingDateFilled: true,
			valueDate: onDay,
			valueDateFilled: true,
			description: `Example Card ${entryReference}`,
		});

	async function rowsOf(bankAccountId: string) {
		return rows.find({where: {bankAccountId}, order: {amount: 'ASC', id: 'ASC'}});
	}

	it('stores the fetched rows by identity, books pending rows into them, removes the ones gone, extends coverage and the watermark, and returns what it wrote', async () => {
		const {id: ownerId, bankData} = await createOwner({
			bankData: [
				{
					accounts: [
						{syncCoveredFrom: day(30), syncCoveredThrough: day(5)},
						{
							name: 'Savings',
							transactions: [
								{amount: '7.50', bookingDate: day(2)},
								{amount: '-3.00', bookingDate: null, transactionDate: day(3), pending: true},
							],
						},
					],
				},
			],
		});
		const [bankAccount, savings] = bankData[0].bankAccounts;
		const [counterpartId] = savings.transactionIds;
		const shop = booked({
			bookingDate: day(4),
			valueDate: day(4),
			description: 'Example Shop',
			counterpartyLocation: {city: 'Exampletown', region: 'Example Region', country: 'NL'},
		});

		const first = await recordFetch(ownerId, bankAccount.id, {
			dateFrom: day(12),
			transactions: [
				pending('CARD-0', '20.00', day(3)),
				pending('CARD-1', '20.00', day(3)),
				pending('CARD-2', '7.50', day(2)),
				shop,
				shop,
			],
		});
		const stored = await rowsOf(bankAccount.id);
		expect(first).toEqual({
			transactionsAdded: 5,
			change: {
				kind: 'sync-write',
				writtenIds: expect.arrayContaining(stored.map(({id}) => id)),
				formerCounterpartIds: [],
			},
		});
		expect(first.change.writtenIds).toHaveLength(5);
		expect(stored.find(({description}) => description === 'Example Shop')).toMatchObject({
			merchantLocation: {city: 'Exampletown', region: 'Example Region', country: 'NL'},
		});
		const card1 = stored.find(({entryReference}) => entryReference === 'CARD-1')!;
		const card2 = stored.find(({entryReference}) => entryReference === 'CARD-2')!;
		const shopIds = stored.filter(({description}) => description === 'Example Shop').map(({id}) => id);
		await pairAsOwnTransfer(card2.id, counterpartId);

		const second = await recordFetch(ownerId, bankAccount.id, {
			dateFrom: day(12),
			transactions: [
				{
					...pending('CARD-1', '20.00', day(3)),
					status: 'BOOK',
					bookingDate: day(2),
					bookingDateFilled: false,
					valueDate: day(1),
					valueDateFilled: false,
				},
				{...shop, description: 'Example Shop Amsterdam'},
				{...shop, description: 'Example Shop Amsterdam'},
			],
		});

		expect(second).toEqual({
			transactionsAdded: 0,
			change: {
				kind: 'sync-write',
				writtenIds: expect.arrayContaining([card1.id, ...shopIds]),
				formerCounterpartIds: [counterpartId],
			},
		});
		expect(second.change.writtenIds).toHaveLength(3);
		expect(
			(await rowsOf(bankAccount.id)).map(({id, transactionStatus, description}) => ({
				id,
				transactionStatus,
				description,
			})),
		).toEqual(
			expect.arrayContaining([
				{id: card1.id, transactionStatus: 'BOOK', description: 'Example Card CARD-1'},
				...shopIds.map((id) => ({id, transactionStatus: 'BOOK', description: 'Example Shop Amsterdam'})),
			]),
		);
		expect(await rows.countBy({bankAccountId: bankAccount.id})).toBe(3);
		expect(await storedBankAccount(bankAccount.id)).toMatchObject({
			syncCoveredFrom: day(30),
			syncCoveredThrough: today,
			transactionsFetchedThrough: today,
		});
		expect(await storedBankAccount(savings.id)).toMatchObject({
			syncCoveredFrom: null,
			syncCoveredThrough: null,
			transactionsFetchedThrough: null,
		});
		expect((await rowsOf(savings.id)).map(({id}) => id).sort()).toEqual([...savings.transactionIds].sort());

		const repeated = pending('CARD-3', '20.00', day(3));
		const third = await recordFetch(ownerId, bankAccount.id, {
			dateFrom: day(12),
			transactions: [repeated, repeated],
		});

		expect(third.transactionsAdded).toBe(2);
		const afterRepeat = await rowsOf(bankAccount.id);
		expect(afterRepeat).toHaveLength(5);
		expect(afterRepeat.filter(({entryReference}) => entryReference === 'CARD-3')).toHaveLength(2);
		expect(afterRepeat.find(({id}) => id === card1.id)).toMatchObject({
			transactionStatus: 'BOOK',
			description: 'Example Card CARD-1',
		});
	});

	it("refuses a fetch of another owner's account and writes nothing", async () => {
		const {bankData} = await createOwner({bankData: [{accounts: [{}]}]});
		const [bankAccount] = bankData[0].bankAccounts;
		const other = await createOwner();

		await expect(
			recordFetch(other.id, bankAccount.id, {
				transactions: [booked({entryReference: 'BANK-1', bookingDate: day(3), valueDate: day(3)})],
				dateFrom: day(10),
			}),
		).rejects.toMatchObject({status: 404, code: 'bank_account_not_found'});

		expect(await rowsOf(bankAccount.id)).toEqual([]);
		expect(await storedBankAccount(bankAccount.id)).toMatchObject({
			transactionsFetchedThrough: null,
		});
	});

	it('removes the imported rows the bank never sent from the days it is final for, which end before its oldest pending row', async () => {
		const {id: ownerId, bankData} = await createOwner({
			bankData: [
				{
					accounts: [
						{syncCoveredFrom: day(60), syncCoveredThrough: day(5)},
						{name: 'Savings', transactions: [{amount: '9.00', bookingDate: day(30)}]},
					],
				},
			],
		});
		const [{connectionId, bankAccounts}] = bankData;
		const [bankAccount, savings] = bankAccounts;
		const [counterpartId] = savings.transactionIds;
		const stillPending = pending('CARD-KEPT', '30.00', day(12));
		await recordFetch(ownerId, bankAccount.id, {
			dateFrom: day(20),
			transactions: [pending('CARD-GONE', '40.00', day(15)), stillPending],
		});
		const record = await saveImportRecord(ownerId, connectionId, bankAccount.id);
		const imported = (onDay: string, amount: string) =>
			booked({amount, bookingDate: onDay, valueDate: onDay, description: `Example Market ${amount}`});
		const account = await storedBankAccount(bankAccount.id);
		const {result} = await writer.write(ownerId, {}, (write) =>
			writer.addFileRows(
				write,
				{account, connection: account.bankConnection, importId: record.id},
				({insert}) =>
					insert([imported(day(30), '1.00'), imported(day(14), '2.00'), imported(day(11), '3.00')], {
						statementNumbering: 'camt053',
					}),
				{onFinalDays: 'add'},
			),
		);
		const [farBack, beforePending, afterPending] = result;
		await pairAsOwnTransfer(farBack, counterpartId);

		const recorded = await recordFetch(ownerId, bankAccount.id, {
			dateFrom: day(20),
			transactions: [stillPending],
		});

		const remaining = (await rowsOf(bankAccount.id)).map(({id}) => id);
		expect(remaining).toEqual(expect.arrayContaining([afterPending]));
		expect(remaining).not.toContain(farBack);
		expect(remaining).not.toContain(beforePending);
		expect(remaining).toHaveLength(2);
		expect(recorded.change.formerCounterpartIds).toEqual([counterpartId]);
	});

	it.each([
		['every page fetched but a row unreadable', true, today],
		['a page failed', false, day(5)],
	])(
		'stores the rows of a fetch with %s, keeps pending rows and coverage, and moves the watermark only when every page came',
		async (_case, succeeded, watermark) => {
			const {id: ownerId, bankData} = await createOwner({
				bankData: [{accounts: [{syncCoveredFrom: day(30), syncCoveredThrough: day(5)}]}],
			});
			const [bankAccount] = bankData[0].bankAccounts;
			await recordFetch(ownerId, bankAccount.id, {
				dateFrom: day(12),
				transactions: [pending('CARD-1', '20.00', day(3))],
				succeeded: false,
				complete: false,
			});

			const recorded = await recordFetch(ownerId, bankAccount.id, {
				dateFrom: day(12),
				transactions: [booked({entryReference: 'SHOP-1', bookingDate: day(2), valueDate: day(2)})],
				succeeded,
				complete: false,
			});

			expect(recorded).toMatchObject({transactionsAdded: 1, change: {formerCounterpartIds: []}});
			expect((await rowsOf(bankAccount.id)).map(({entryReference}) => entryReference).sort()).toEqual([
				'CARD-1',
				'SHOP-1',
			]);
			expect(await storedBankAccount(bankAccount.id)).toMatchObject({
				syncCoveredFrom: day(30),
				syncCoveredThrough: day(5),
				transactionsFetchedThrough: watermark,
			});
		},
	);

	it('gives a fetched row in the reporting currency its own amount, leaves another currency to the conversion, and clears a converted amount whose inputs changed', async () => {
		const {id: ownerId, bankData} = await createOwner({
			bankData: [{accounts: [{}, {transactions: [{amount: '-5.00', bookingDate: day(3)}]}]}],
		});
		const [bankAccount, otherAccount] = bankData[0].bankAccounts;
		const otherRow = {id: otherAccount.transactionIds[0]};
		const unconverted = {amountInBaseCurrency: null, baseAmountMethod: null, baseAmountRateDate: null};
		// apps/api/docs/e2e-and-seeding.md, "Reusing test setup": the route ends by converting amounts, so the other account's row is set back to unconverted.
		await rows.update(otherRow, unconverted);
		const onDay = (fields: Partial<EnableBankingTransaction>) =>
			booked({bookingDate: day(3), valueDate: day(3), ...fields});
		await recordFetch(ownerId, bankAccount.id, {
			dateFrom: day(12),
			transactions: [
				onDay({entryReference: 'EUR-1', amount: '12.34'}),
				{...pending('USD-1', '20.00', day(3)), currency: 'USD'},
				onDay({entryReference: 'USD-2', currency: 'USD', amount: '30.00'}),
			],
		});
		const amountsOf = async () =>
			Object.fromEntries(
				(await rowsOf(bankAccount.id)).map(
					({entryReference, amountInBaseCurrency, baseAmountMethod, baseAmountRateDate}) => [
						entryReference,
						{amountInBaseCurrency, baseAmountMethod, baseAmountRateDate},
					],
				),
			);
		const converted = (amountInBaseCurrency: string) => ({
			amountInBaseCurrency,
			baseAmountMethod: 'ECB' as const,
			baseAmountRateDate: day(4),
		});
		expect(await amountsOf()).toEqual({
			'EUR-1': {amountInBaseCurrency: '-12.34', baseAmountMethod: 'SAME', baseAmountRateDate: null},
			'USD-1': unconverted,
			'USD-2': unconverted,
		});
		expect(await rows.findOneByOrFail(otherRow)).toMatchObject(unconverted);

		for (const [entryReference, amount] of [
			['USD-1', '-18.00'],
			['USD-2', '-27.00'],
		]) {
			// apps/api/docs/e2e-and-seeding.md, "Reusing test setup": the conversion job fills these fields in.
			await rows.update({bankAccountId: bankAccount.id, entryReference}, converted(amount));
		}
		await recordFetch(ownerId, bankAccount.id, {
			dateFrom: day(12),
			transactions: [
				onDay({entryReference: 'EUR-1', amount: '12.34'}),
				{
					...pending('USD-1', '20.00', day(3)),
					currency: 'USD',
					status: 'BOOK',
					bookingDate: day(1),
					bookingDateFilled: false,
				},
				onDay({entryReference: 'USD-2', currency: 'USD', amount: '30.00', description: 'Example Shop'}),
			],
		});

		expect(await amountsOf()).toEqual({
			'EUR-1': {amountInBaseCurrency: '-12.34', baseAmountMethod: 'SAME', baseAmountRateDate: null},
			'USD-1': unconverted,
			'USD-2': converted('-27.00'),
		});
	});
});
