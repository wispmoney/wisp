import {getRepositoryToken} from '@nestjs/typeorm';
import {
	REPORTING_CURRENCIES,
	REPORTING_CURRENCY_ERROR_MESSAGES,
	type ReportingCurrency,
	type TestBankAccountInput,
	type TestBankTransactionInput,
} from '@wisp/contracts';
import {randomUUID} from 'node:crypto';
import TestAgent from 'supertest/lib/agent';
import {Repository} from 'typeorm';

import {dateInAppTimeZone} from '@core/time/app-time-zone';
import {addDays} from '@core/time/days';
import {Account} from '@modules/account/account.entity';
import {McpReaderService} from '@modules/banking/mcp/mcp-reader.service';

import {enableFileImportE2e, getApp} from '../../setup/e2e.setup';
import {expectValidationMessage} from '../../utils/auth-utils';
import {bankSession, connectThroughBank, mockBankProvider} from '../../utils/bank-provider';
import {HOLDER, TO_OWN_ACCOUNT, bankRow} from '../../utils/bank-rows';
import {bankingRepositories} from '../../utils/banking-repositories';
import {fetchedTransactions} from '../../utils/banking-utils';
import {createOwner, storeBankData} from '../../utils/owner';
import {waitFor} from '../../utils/wait-utils';

enableFileImportE2e();

const ROUTE = '/reporting-currency';
const SAME_CURRENCY = {amountInBaseCurrency: '-4.20', baseAmountMethod: 'SAME'};

const optionsStartingWith = (...first: string[]) => [
	...first,
	...REPORTING_CURRENCIES.filter((code) => !first.includes(code)),
];

const UNSET = {
	currency: null,
	confirmed: false,
	setupRequired: false,
	currencyUnavailable: false,
	suggestion: null,
	connectedCurrencies: ['EUR', 'GBP'],
	options: optionsStartingWith('EUR', 'GBP'),
	recalculating: false,
	noteClosedFor: null,
};

const accounts = () => getApp().get<Repository<Account>>(getRepositoryToken(Account));
const stored = (id: string) => bankingRepositories().transactionRows.findOneByOrFail({id});

async function read(agent: TestAgent): Promise<ReportingCurrency> {
	return (await agent.get(ROUTE).expect(200)).body as ReportingCurrency;
}

describe('Reporting currency', () => {
	let today: string;
	let releaseHistory: (() => void) | undefined;

	beforeEach(() => {
		today = dateInAppTimeZone(new Date());
	});

	afterEach(() => {
		releaseHistory?.();
		jest.restoreAllMocks();
	});

	function booked(
		daysAgo: number,
		count: number,
		{amount = '-4.20', ...row}: Partial<TestBankTransactionInput> = {},
	): TestBankTransactionInput[] {
		return Array.from({length: count}, () => bankRow(addDays(today, -daysAgo), amount, row));
	}

	const ownerWith = (...bankAccounts: TestBankAccountInput[]) =>
		createOwner({bankData: [{bankName: 'Example First Bank', accounts: bankAccounts}]});

	async function ownerWithRow(currency: string) {
		const {id, agent, bankData} = await ownerWith({currency, transactions: booked(1, 1)});
		return {id, agent, rowId: bankData[0].bankAccounts[0].transactionIds[0]};
	}

	async function connectWithHistoryOnItsWay(agent: TestAgent, ...currencies: string[]) {
		const provider = await mockBankProvider();
		let sendHistory!: () => void;
		const historySent = new Promise<void>((resolve) => (sendHistory = resolve));
		releaseHistory = sendHistory;
		provider.getAccountTransactions.mockImplementation(async () => {
			await historySent;
			return fetchedTransactions([]);
		});
		const sessionId = `session-${randomUUID()}`;
		await connectThroughBank(
			agent,
			provider,
			bankSession(
				sessionId,
				currencies.map((currency) => ({
					uid: `${sessionId}-${currency}`,
					identificationHash: `stable-${sessionId}-${currency}`,
					currency,
				})),
			),
		);
		return sendHistory;
	}

	const askedIn = (agent: TestAgent) =>
		waitFor(
			() => read(agent),
			({setupRequired}) => setupRequired,
		);

	it('asks an owner with accounts in several currencies to choose once their history is in', async () => {
		const {agent} = await createOwner();
		const sendHistory = await connectWithHistoryOnItsWay(agent, 'EUR', 'GBP');
		expect(await read(agent)).toEqual(UNSET);

		sendHistory();

		expect(await askedIn(agent)).toEqual({...UNSET, setupRequired: true});
	});

	it('suggests the currency most recent payments on shown accounts use, and keeps the owner’s choice when an account in another one appears', async () => {
		const exchanged = {description: 'Exchanged to GBP', category: null};
		const {id, agent} = await ownerWith(
			{
				currency: 'EUR',
				name: HOLDER,
				transactions: [
					...booked(1, 2),
					...booked(0, 3, {pending: true}),
					...booked(2, 2, TO_OWN_ACCOUNT),
					...booked(2, 1, exchanged),
					...booked(6, 1, exchanged),
					...booked(5, 1, {instructedAmount: '1.00', instructedCurrency: 'GBP'}),
					...booked(91, 4),
				],
			},
			{
				currency: 'GBP',
				transactions: [
					...booked(3, 4),
					...booked(2, 1, {...exchanged, amount: '3.50'}),
					...booked(6, 1, {...exchanged, amount: '3.50'}),
				],
			},
			{currency: 'EUR', hidden: true, transactions: booked(1, 4)},
		);
		expect(await read(agent)).toEqual({...UNSET, setupRequired: true, suggestion: 'GBP'});
		expect(await accounts().findOneByOrFail({id})).toMatchObject({baseCurrency: null});

		const chosen = (await agent.put(ROUTE).send({currency: 'USD'}).expect(200)).body as ReportingCurrency;
		const usd = {...UNSET, currency: 'USD', confirmed: true, recalculating: true, noteClosedFor: 'USD'};
		expect(chosen).toEqual(usd);
		expect(await read(agent)).toEqual(usd);

		await storeBankData(agent, {bankName: 'Example Second Bank', accounts: [{currency: 'CHF'}]});
		expect(await read(agent)).toEqual({
			...usd,
			recalculating: false,
			connectedCurrencies: ['CHF', 'EUR', 'GBP'],
			options: optionsStartingWith('CHF', 'EUR', 'GBP'),
		});
	});

	it.each([
		['the currencies tie', [3, 3]],
		['there is no recent history', [0, 0]],
	])('suggests no currency when %s', async (_case, [eurRows, gbpRows]) => {
		const {agent} = await ownerWith(
			{currency: 'EUR', transactions: booked(1, eurRows)},
			{currency: 'GBP', transactions: booked(1, gbpRows)},
		);

		expect(await read(agent)).toMatchObject({currency: null, setupRequired: true, suggestion: null});
	});

	it('uses the only currency of the accounts right away and asks once the history of one in another currency is in', async () => {
		const {agent, rowId} = await ownerWithRow('EUR');
		const automatic = {currency: 'EUR', confirmed: false, setupRequired: false, recalculating: false};
		expect(await read(agent)).toMatchObject(automatic);
		expect(await stored(rowId)).toMatchObject(SAME_CURRENCY);

		const sendHistory = await connectWithHistoryOnItsWay(agent, 'GBP');
		expect(await read(agent)).toMatchObject({...automatic, connectedCurrencies: ['EUR', 'GBP']});

		sendHistory();
		expect(await askedIn(agent)).toMatchObject({...automatic, setupRequired: true, suggestion: null});

		expect((await agent.put(ROUTE).send({currency: 'EUR'}).expect(200)).body).toMatchObject({
			...automatic,
			confirmed: true,
			noteClosedFor: 'EUR',
		});
		expect(await stored(rowId)).toMatchObject(SAME_CURRENCY);
	});

	it('offers a currency the ECB does not publish, and totals in it once chosen', async () => {
		const {agent, rowId} = await ownerWithRow('AED');
		await storeBankData(agent, {accounts: [{currency: 'EUR'}]});
		expect(await read(agent)).toMatchObject({
			currency: 'AED',
			setupRequired: true,
			currencyUnavailable: false,
			options: optionsStartingWith('AED', 'EUR'),
		});

		expect((await agent.put(ROUTE).send({currency: 'AED'}).expect(200)).body).toMatchObject({
			currency: 'AED',
			confirmed: true,
			setupRequired: false,
		});
		expect(await stored(rowId)).toMatchObject(SAME_CURRENCY);
	});

	it('uses a currency without exchange rates while every account is in it, and asks once an account in another one appears', async () => {
		const {agent, rowId} = await ownerWithRow('BGN');
		expect(await read(agent)).toMatchObject({
			currency: 'BGN',
			confirmed: false,
			setupRequired: false,
			currencyUnavailable: false,
			suggestion: null,
			connectedCurrencies: ['BGN'],
		});
		expect(await stored(rowId)).toMatchObject(SAME_CURRENCY);

		await storeBankData(agent, {accounts: [{currency: 'EUR'}]});
		const asked = await read(agent);
		expect(asked).toMatchObject({currency: 'BGN', setupRequired: true, currencyUnavailable: true});
		expect(asked.options).not.toContain('BGN');
	});

	it('stops asking once accounts in one currency are left, and follows that currency until the owner chooses', async () => {
		const {agent, bankData} = await createOwner({
			bankData: [{statementFiles: true, accounts: [{currency: 'EUR'}, {currency: 'GBP'}]}],
		});
		const [{connectionId, bankAccounts}] = bankData;
		const [eurAccount, gbpAccount] = bankAccounts;
		const removeAccount = (id: string) =>
			agent.delete(`/bank-connections/${connectionId}/accounts/${id}`).send({confirmation: 'DELETE'}).expect(204);
		expect(await read(agent)).toMatchObject({currency: null, setupRequired: true});

		await removeAccount(gbpAccount.id);
		const automatic = {confirmed: false, setupRequired: false, suggestion: null, recalculating: false};
		expect(await read(agent)).toMatchObject({...automatic, currency: 'EUR', connectedCurrencies: ['EUR']});

		await storeBankData(agent, {accounts: [{currency: 'CHF'}]});
		expect(await read(agent)).toMatchObject({currency: 'EUR', setupRequired: true});
		await removeAccount(eurAccount.id);
		expect(await read(agent)).toMatchObject({...automatic, currency: 'CHF', connectedCurrencies: ['CHF']});
	});

	it('keeps the note about totals closed for the currency it was closed for, until that currency changes by itself', async () => {
		const {agent, bankData} = await createOwner({
			bankData: [{statementFiles: true, accounts: [{currency: 'EUR'}]}],
		});
		await storeBankData(agent, {accounts: [{currency: 'CHF'}]});
		const [{connectionId, bankAccounts}] = bankData;
		const closeNote = async (currency: string) =>
			(await agent.put(`${ROUTE}/closed-note`).send({currency}).expect(200)).body as ReportingCurrency;
		const open = await read(agent);
		expect(open).toMatchObject({currency: 'EUR', noteClosedFor: null});

		expect(await closeNote('EUR')).toEqual({...open, noteClosedFor: 'EUR'});
		expect(await read(agent)).toEqual({...open, noteClosedFor: 'EUR'});

		await agent
			.delete(`/bank-connections/${connectionId}/accounts/${bankAccounts[0].id}`)
			.send({confirmation: 'DELETE'})
			.expect(204);
		expect(await read(agent)).toMatchObject({currency: 'CHF', noteClosedFor: 'EUR'});

		expect(await closeNote('CHF')).toMatchObject({currency: 'CHF', noteClosedFor: 'CHF'});
		expect(await closeNote('EUR')).toMatchObject({currency: 'CHF', noteClosedFor: 'CHF'});
	});

	it('stops asking once no accounts are left to ask about', async () => {
		const {agent, bankData} = await ownerWith({currency: 'EUR'}, {currency: 'GBP'});
		expect(await read(agent)).toMatchObject({currency: null, setupRequired: true});

		await agent.delete(`/bank-connections/${bankData[0].connectionId}`).send({confirmation: 'DELETE'}).expect(204);

		expect(await read(agent)).toMatchObject({
			currency: null,
			confirmed: false,
			setupRequired: false,
			suggestion: null,
			connectedCurrencies: [],
		});
	});

	it('is ready at once when the owner goes back to a currency every amount is in before the conversion ran', async () => {
		const {agent, rowId} = await ownerWithRow('EUR');
		const another = await ownerWithRow('EUR');

		await agent.put(ROUTE).send({currency: 'GBP'}).expect(200);
		expect(await read(agent)).toMatchObject({currency: 'GBP', recalculating: true});
		expect(await stored(rowId)).toMatchObject({amountInBaseCurrency: null, baseAmountMethod: null});
		expect(await stored(another.rowId)).toMatchObject(SAME_CURRENCY);

		expect((await agent.put(ROUTE).send({currency: 'EUR'}).expect(200)).body).toMatchObject({
			currency: 'EUR',
			confirmed: true,
			recalculating: false,
		});
		expect(await stored(rowId)).toMatchObject(SAME_CURRENCY);
	});

	it('names no currency for amounts read across a change of it', async () => {
		const {id, agent} = await ownerWithRow('GBP');
		const authenticated = await accounts().findOneByOrFail({id});
		const reader = getApp().get(McpReaderService).forAccount(authenticated);
		expect(await reader.transactionTotals({filters: {}})).toMatchObject({baseCurrency: 'GBP', spending: '4.20'});

		await agent.put(ROUTE).send({currency: 'EUR'}).expect(200);

		expect(await reader.transactionTotals({filters: {}})).toMatchObject({baseCurrency: null});
		expect(await reader.listAccounts()).toEqual([expect.objectContaining({baseCurrency: null})]);
	});

	it('asks again for a chosen currency without exchange rates, and refuses it', async () => {
		const {id, agent} = await ownerWith({currency: 'EUR'}, {currency: 'USD', transactions: booked(3, 2)});
		// apps/api/docs/e2e-and-seeding.md, "Reusing test setup": no request can choose a currency that loses its exchange rates after the choice.
		await accounts().update({id}, {baseCurrency: 'BGN', baseCurrencyState: 'CONFIRMED'});

		const asked = await read(agent);
		expect(asked).toMatchObject({
			currency: 'BGN',
			confirmed: false,
			setupRequired: true,
			currencyUnavailable: true,
			suggestion: 'USD',
		});
		expect(asked.options).not.toContain('BGN');
		const response = await agent.put(ROUTE).send({currency: 'BGN'}).expect(400);
		expect(response.body).toEqual({
			statusCode: 400,
			code: 'currency_unsupported',
			message: REPORTING_CURRENCY_ERROR_MESSAGES.currency_unsupported,
		});
		expect(await read(agent)).toEqual(asked);

		await agent.put(ROUTE).send({currency: 'EUR'}).expect(200);
		expect(await read(agent)).toMatchObject({currency: 'EUR', setupRequired: false, currencyUnavailable: false});
	});

	it.each([
		['a code in lower case', 'gbp'],
		['no currency', undefined],
	])('refuses %s and changes nothing', async (_case, currency) => {
		const {agent} = await ownerWith({currency: 'EUR'}, {currency: 'GBP'});
		const before = await read(agent);

		const response = await agent.put(ROUTE).send({currency}).expect(400);

		expectValidationMessage(response, /three-letter currency code/);
		expect(await read(agent)).toEqual(before);
	});

	it("reads and changes only the signed-in owner's currency", async () => {
		const first = await ownerWith({currency: 'EUR'}, {currency: 'GBP'});
		const second = await ownerWith({currency: 'EUR'}, {currency: 'GBP'});

		await first.agent.put(ROUTE).send({currency: 'GBP'}).expect(200);

		expect(await read(first.agent)).toMatchObject({currency: 'GBP', confirmed: true});
		expect(await read(second.agent)).toMatchObject({currency: null, setupRequired: true});
	});
});
