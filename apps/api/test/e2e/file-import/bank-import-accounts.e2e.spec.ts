import {type BankImportSummary, type BankTransactionsResponse} from '@wisp/contracts';

import {BankConnection} from '@modules/banking/bank-connection.entity';
import {bicBankIdentity} from '@modules/banking/bank-identity';
import {BANK_TRANSACTION_FINANCIAL_EVENT_TYPES} from '@modules/banking/bank-transaction-financial-event';

import {BankingFixtures} from '../../../scripts/seed-data/banking-fixtures';
import {OTHER_EXAMPLE_IBAN, exampleAccountsStatement, exampleNlIban} from '../../fixtures/statement-file.fixture';
import {enableFileImportE2e, getApp} from '../../setup/e2e.setup';
import {expectInvalidField, invalidRequest} from '../../utils/auth-utils';
import {accountReply, addBankAccount, fileConnection, importTables} from '../../utils/bank-import-data';
import {
	BANK_CODE_OFX,
	BLZ_MT940,
	REVOLUT_HEADER,
	STATEMENT_FILES,
	debit,
	localAccountStatement,
	revolutStatement,
} from '../../utils/bank-import-files';
import {importFile, importFiles} from '../../utils/import-utils';
import {ORIGIN} from '../../utils/origin';
import {createOwner} from '../../utils/owner';
import {refusal} from '../../utils/refusal';

enableFileImportE2e();

const REVOLUT_USD = {
	currency: 'USD',
	transactions: [{amount: '8.00', bookingDate: '2026-10-27', description: 'Exchanged to USD'}],
};

describe('Accounts bank imports go to', () => {
	jest.setTimeout(60_000);

	it('imports up to 100 imported accounts, refuses a drop that would make more with nothing written, and takes one again once removing an account makes room', async () => {
		const {id: ownerId, agent} = await createOwner();
		const upTo = (count: number) => exampleAccountsStatement(Array.from({length: count}, (_, index) => index + 1));
		await importFiles(agent, [upTo(99)]).expect(201);
		const connection = (await fileConnection(ownerId))!;
		const held = () => importTables().bankAccounts.countBy({bankConnection: {id: connection.id}});

		expect((await importFiles(agent, [exampleAccountsStatement([1, 100, 101])]).expect(409)).body).toEqual({
			statusCode: 409,
			code: 'account_limit_reached',
			message:
				"Couldn't add more than 100 imported accounts. That's the most you can have. Remove accounts you no longer need on Accounts, then import again. Nothing was imported.",
			file: null,
		});
		expect(await held()).toBe(99);
		expect(await importTables().imports.countBy({accountId: ownerId})).toBe(1);

		await importFiles(agent, [upTo(100)]).expect(201);
		expect(await held()).toBe(100);
		const oneMore = exampleAccountsStatement([1, 101]);
		await importFiles(agent, [oneMore]).expect(409);

		const pastLimit = await addBankAccount(agent, {iban: exampleNlIban(102)}, {statementFiles: true});
		const again = await importFiles(agent, [upTo(100)]).expect(201);
		expect(again.body).toMatchObject({rowsAdded: 0, rowsAlreadyPresent: 100});

		const unused = await importTables().bankAccounts.findOneByOrFail({
			bankConnection: {id: connection.id},
			iban: exampleNlIban(50),
		});
		for (const removed of [pastLimit, unused])
			await agent
				.delete(`/bank-connections/${connection.id}/accounts/${removed.id}`)
				.set('Origin', ORIGIN)
				.send({confirmation: 'DELETE'})
				.expect(204);
		await importFile(agent, oneMore);
		expect(await held()).toBe(100);
	});

	it('imports OFX and MT940 exports that name an account by bank code and number into the synced accounts whose IBANs hold them', async () => {
		const {id: ownerId, agent} = await createOwner();
		// IBAN: FR1420041010050500013M02606 is a published example: bank 20041, branch 01005, account 0500013M026, key 06.
		const french = await addBankAccount(
			agent,
			{
				iban: 'FR1420041010050500013M02606',
				transactions: Array.from({length: 25}, (_, index) => ({
					bookingDate: `2026-10-${String(index + 1).padStart(2, '0')}`,
					amount: `-${index + 1}.00`,
					entryReference: `SYNC-${index}`,
				})),
			},
			{bankName: 'Example Bank FR'},
		);
		const german = await addBankAccount(
			agent,
			{iban: OTHER_EXAMPLE_IBAN, transactions: [{bookingDate: '2026-10-05', amount: '-10.00'}]},
			{bankName: 'Example Bank DE'},
		);

		expect((await importFile(agent, BANK_CODE_OFX)).body).toMatchObject({
			format: 'ofx',
			rowsAdded: 0,
			rowsMatchedByDate: 25,
			rowsDoubtful: 0,
			accounts: [{id: french.id, created: false}],
		});
		expect((await importFile(agent, BLZ_MT940)).body).toMatchObject({
			format: 'mt940',
			rowsAdded: 1,
			rowsMatchedByDate: 1,
			accounts: [{id: german.id, created: false}],
		});
		expect(await fileConnection(ownerId)).toBeNull();
	});

	it("pairs an exchange between an account kept from a removed Revolut connection and a Revolut statement's account", async () => {
		const {agent} = await createOwner();
		const {
			id: usdId,
			connectionId: revolutId,
			transactionIds: [creditId],
		} = await addBankAccount(agent, REVOLUT_USD, {bankName: 'Revolut', bankCountry: 'LT'});
		await agent.delete(`/bank-connections/${revolutId}`).send({keepAccounts: true}).expect(204);
		expect(await importTables().bankAccounts.findOneByOrFail({id: usdId})).toMatchObject({
			bankIdentity: 'name:revolut',
		});

		const statement = Buffer.from(
			[
				REVOLUT_HEADER,
				'Exchange,Current,2026-10-27 10:00:00,2026-10-27 10:00:00,Exchanged to USD,-7.00,0,EUR,COMPLETED,993.00',
				'',
			].join('\r\n'),
		);
		const response = await importFile(agent, statement);

		const [eur] = (response.body as BankImportSummary).accounts;
		expect(await importTables().bankAccounts.findOneByOrFail({id: eur.id})).toMatchObject({
			bankIdentity: 'name:revolut',
		});
		const paid = await importTables().transactions.findOneByOrFail({bankAccountId: eur.id});
		expect(await importTables().transactions.findOneByOrFail({id: paid.id})).toMatchObject({
			financialEventType: BANK_TRANSACTION_FINANCIAL_EVENT_TYPES.CURRENCY_EXCHANGE,
			currencyExchangeCounterpartId: creditId,
		});
		expect(await importTables().transactions.findOneByOrFail({id: creditId})).toMatchObject({
			financialEventType: BANK_TRANSACTION_FINANCIAL_EVENT_TYPES.CURRENCY_EXCHANGE,
			currencyExchangeCounterpartId: paid.id,
		});
	});

	// apps/api/docs/e2e-and-seeding.md, "Reusing test setup": BankingFixtures and direct writes store only what the route can't: here accounts whose bank no import recorded.
	const createAccountsWithoutBankName = (files: BankConnection) =>
		new BankingFixtures(getApp()).createBankAccounts(files, [
			{providerAccountId: 'file-bank:Revolut:SEK', identificationHash: 'file:unrecorded', currency: 'SEK'},
			{
				providerAccountId: 'file-bank:Revolut:CHF',
				identificationHash: 'file:bic-only',
				currency: 'CHF',
				bankIdentity: bicBankIdentity('EXMPDEFF'),
			},
		]);

	it("names each account's bank, takes the bank an owner sets for an imported account wherever its bank counts, and refuses one for a synced account", async () => {
		const {id: ownerId, agent} = await createOwner();
		const syncedAccount = await addBankAccount(
			agent,
			{iban: OTHER_EXAMPLE_IBAN},
			{bankName: ' Example  Bank ', bankCountry: 'NL'},
		);
		const {
			id: usdId,
			connectionId: revolutId,
			transactionIds: [creditId],
		} = await addBankAccount(agent, REVOLUT_USD, {bankName: 'Revolut', bankCountry: 'LT'});
		await agent.delete(`/bank-connections/${revolutId}`).send({keepAccounts: true}).expect(204);
		const unnamed = await importFiles(agent, [
			localAccountStatement(null, [debit('7.00', '2026-10-27', 'Exchanged to USD')]),
		]).expect(201);
		const [eur] = (unnamed.body as BankImportSummary).accounts;
		const named = await importFiles(agent, [revolutStatement([['2026-10-20', '-3.00', 'GBP']])]).expect(201);
		const [gbp] = (named.body as BankImportSummary).accounts;

		expect(await accountReply(agent, syncedAccount.id)).toMatchObject({bankName: 'Example Bank'});
		expect(await accountReply(agent, usdId)).toMatchObject({bankName: 'Revolut'});
		expect(await accountReply(agent, gbp.id)).toMatchObject({bankName: 'Revolut'});
		expect(await accountReply(agent, eur.id)).toMatchObject({bankName: null});
		const leg = await importTables().transactions.findOneByOrFail({bankAccountId: eur.id});
		expect(leg).toMatchObject({financialEventType: null});
		const listedBanks = async () => {
			const page = (await agent.get('/bank-transactions').expect(200)).body as BankTransactionsResponse;
			return page.transactions.map(({bankAccountId, bankName, currencyExchangeCounterpart}) => ({
				bankAccountId,
				bankName,
				counterpartBank: currencyExchangeCounterpart?.bankName ?? null,
			}));
		};
		expect(await listedBanks()).toEqual(
			expect.arrayContaining([
				{bankAccountId: eur.id, bankName: 'Unknown bank', counterpartBank: null},
				{bankAccountId: gbp.id, bankName: 'Revolut', counterpartBank: null},
			]),
		);

		const files = (await fileConnection(ownerId))!;
		const setBank = (bankAccountId: string, bankName: unknown, connectionId = files.id) =>
			agent
				.patch(`/bank-connections/${connectionId}/accounts/${bankAccountId}`)
				.set('Origin', ORIGIN)
				.send({bankName});
		const reply = await setBank(eur.id, '  revolut ').expect(200);

		expect(reply.body).toMatchObject({id: eur.id, bankName: 'revolut'});
		expect(await importTables().bankAccounts.findOneByOrFail({id: eur.id})).toMatchObject({
			bankIdentity: 'name:revolut',
		});
		expect(await importTables().transactions.findOneByOrFail({id: leg.id})).toMatchObject({
			financialEventType: BANK_TRANSACTION_FINANCIAL_EVENT_TYPES.CURRENCY_EXCHANGE,
			currencyExchangeCounterpartId: creditId,
		});
		const later = await importFiles(agent, [revolutStatement([['2026-10-29', '-2.00', 'EUR']])]).expect(201);
		expect(later.body).toMatchObject({rowsAdded: 1, accounts: [{id: eur.id, created: false}]});
		expect(await listedBanks()).toEqual(
			expect.arrayContaining([
				{bankAccountId: eur.id, bankName: 'revolut', counterpartBank: 'Revolut'},
				{bankAccountId: usdId, bankName: 'Revolut', counterpartBank: 'revolut'},
			]),
		);

		await setBank(gbp.id, 'Revolut Business').expect(200);
		const afterRename = await importFiles(agent, [revolutStatement([['2026-10-30', '-4.00', 'GBP']])]).expect(201);
		const [renamedAway] = (afterRename.body as BankImportSummary).accounts;
		expect(renamedAway).toMatchObject({created: true});
		expect(renamedAway.id).not.toBe(gbp.id);
		expect(await listedBanks()).toEqual(
			expect.arrayContaining([
				{bankAccountId: gbp.id, bankName: 'Revolut Business', counterpartBank: null},
				{bankAccountId: renamedAway.id, bankName: 'Revolut', counterpartBank: null},
			]),
		);

		const [unrecorded, bicOnly] = await createAccountsWithoutBankName(files);
		const intoUnrecorded = await importFiles(agent, [revolutStatement([['2026-10-20', '-5.00', 'SEK']])]).expect(
			201,
		);
		expect(intoUnrecorded.body).toMatchObject({rowsAdded: 1, accounts: [{id: unrecorded.id, created: false}]});
		const chfStatement = revolutStatement([['2026-10-22', '-7.00', 'CHF']]);
		const intoBicOnly = await importFile(agent, chfStatement);
		expect(intoBicOnly.body).toMatchObject({rowsAdded: 1, accounts: [{id: bicOnly.id, created: false}]});
		expect((await importFile(agent, chfStatement)).body).toMatchObject({
			rowsAdded: 0,
			rowsAlreadyPresent: 1,
			accounts: [{id: bicOnly.id, created: false}],
		});
		expect(await accountReply(agent, bicOnly.id)).toMatchObject({bankName: 'Revolut'});
		expect(await listedBanks()).toEqual(
			expect.arrayContaining([
				{bankAccountId: unrecorded.id, bankName: 'Revolut', counterpartBank: null},
				{bankAccountId: bicOnly.id, bankName: 'Revolut', counterpartBank: null},
			]),
		);

		await setBank(syncedAccount.id, 'Revolut', syncedAccount.connectionId).expect(
			409,
			refusal(409, 'bank_from_connection'),
		);
		expect(await accountReply(agent, eur.id)).toMatchObject({bankName: 'revolut'});
		expect(await accountReply(agent, syncedAccount.id)).toMatchObject({bankName: 'Example Bank'});
	});

	it.each([
		{problem: 'blank', bankName: '   '},
		{problem: 'longer than 100 characters', bankName: 'x'.repeat(101)},
	])('refuses a bank name that is $problem for an imported account', async ({bankName}) => {
		const {id: ownerId, agent} = await createOwner();
		const imported = await importFiles(agent, [STATEMENT_FILES[0]]).expect(201);
		const [{id: accountId}] = (imported.body as BankImportSummary).accounts;
		const connection = (await fileConnection(ownerId))!;
		const before = await accountReply(agent, accountId);

		const refused = await agent
			.patch(`/bank-connections/${connection.id}/accounts/${accountId}`)
			.set('Origin', ORIGIN)
			.send({bankName})
			.expect(400);

		expectInvalidField(refused, 'bankName');
		expect(await accountReply(agent, accountId)).toEqual(before);
	});

	it('refuses a request that names an account by anything but its id', async () => {
		const {id: ownerId, agent} = await createOwner();

		const malformed = await importFiles(agent, [STATEMENT_FILES[2]])
			.field('bankAccountId', 'not-a-uuid')
			.expect(400);

		expect(malformed.body).toEqual(invalidRequest('bankAccountId', 'bankAccountId must be a UUID.'));
		expect(await importTables().imports.countBy({accountId: ownerId})).toBe(0);
	});
});
