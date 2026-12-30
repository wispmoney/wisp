import {type BankTransaction, INVALID_REQUEST_MESSAGE, type TestBankTransactionInput} from '@wisp/contracts';
import TestAgent from 'supertest/lib/agent';

import {EXAMPLE_IBAN} from '../../fixtures/statement-file.fixture';
import {HOLDER, bankRow} from '../../utils/bank-rows';
import {bankingRepositories} from '../../utils/banking-repositories';
import {deadlockOnce} from '../../utils/deadlock';
import {createOwner} from '../../utils/owner';
import {refusal} from '../../utils/refusal';
import {LIST} from '../../utils/report-utils';
import {rowLock} from '../../utils/wait-utils';

const OUTGOING = {
	description: `SEPA Overboeking Naam: ${HOLDER} Omschrijving: Travel`,
	counterpartyName: HOLDER,
	category: null,
} as const;

async function createTransferOwner(...more: TestBankTransactionInput[]) {
	const {id, agent, bankData} = await createOwner({
		bankData: [
			{
				bankName: 'Revolut',
				bankCountry: 'LT',
				accounts: [
					{
						name: HOLDER,
						alias: 'Travel',
						details: 'Travel account',
						cashAccountType: 'CACC',
						transactions: [
							{
								amount: '75.00',
								bookingDate: null,
								transactionDate: '2026-08-13',
								description: `Payment from ${HOLDER}`,
							},
							bankRow('2026-08-11', '33.33', {description: 'Payment from A Friend', category: null}),
						],
					},
				],
			},
			{accounts: [{name: 'Main account', transactions: [bankRow('2026-08-12', '-75.00', OUTGOING), ...more]}]},
		],
	});
	const [revolut, main] = bankData;
	const [incoming, gift] = revolut.bankAccounts[0].transactionIds;
	const [outgoing, ...others] = main.bankAccounts[0].transactionIds;
	return {
		id,
		agent,
		revolut: {connectionId: revolut.connectionId, bankAccountId: revolut.bankAccounts[0].id},
		incoming,
		gift,
		outgoing,
		others,
	};
}

const pairOf = (id: string, counterpartId: string) =>
	expect.objectContaining({
		id,
		cashFlowTreatment: 'INTERNAL',
		ownTransferOverride: null,
		ownTransfer: {evidence: 'NAME', counterpart: expect.objectContaining({id: counterpartId})},
	});

async function read(agent: TestAgent, id: string): Promise<BankTransaction> {
	return (await agent.get(`${LIST}/${id}`).expect(200)).body as BankTransaction;
}

async function setOverride(agent: TestAgent, id: string, override: string | null): Promise<BankTransaction> {
	return (await agent.patch(`${LIST}/${id}/own-transfer`).send({override}).expect(200)).body as BankTransaction;
}

describe('Own transfers in the transaction list', () => {
	it('gives each side of an own transfer its transfer category, except one the owner chose', async () => {
		const {outgoing, incoming, gift, others} = await createTransferOwner(
			bankRow('2026-08-14', '-20.00', {
				...OUTGOING,
				category: 'HOUSING_AND_UTILITIES',
				categorySource: 'MANUAL',
			}),
		);
		const categoryOf = (id: string) => bankingRepositories().transactionRows.findOneByOrFail({id});

		expect(await categoryOf(outgoing)).toMatchObject({
			category: 'TRANSFER_OUT',
			categoryStatus: 'COMPLETED',
			categorySource: null,
			categoryProvider: 'own-transfer',
		});
		expect(await categoryOf(incoming)).toMatchObject({category: 'TRANSFER_IN'});
		expect(await categoryOf(others[0])).toMatchObject({
			category: 'HOUSING_AND_UTILITIES',
			categorySource: 'MANUAL',
			ownTransferEvidence: 'NAME',
		});
		expect(await categoryOf(gift)).toMatchObject({category: null, categoryProvider: null});
	});

	it('shows both sides of an own transfer in the list, the details and the bank’s transactions', async () => {
		const {agent, revolut, outgoing, incoming, gift} = await createTransferOwner();
		const list = async (query: object) => (await agent.get(LIST).query(query).expect(200)).body;

		const filtered = await list({'filter[financialEventTypes][]': 'OWN_TRANSFER'});
		expect(filtered.total).toBe(2);
		expect(filtered.transactions).toEqual(
			expect.arrayContaining([pairOf(outgoing, incoming), pairOf(incoming, outgoing)]),
		);
		const combined = await list({
			'filter[financialEventTypes][]': ['OWN_TRANSFER', 'CURRENCY_EXCHANGE'],
			'filter[bankAccountIds][]': revolut.bankAccountId,
		});
		expect(combined.transactions.map(({id}: BankTransaction) => id)).toEqual([incoming]);

		expect((await read(agent, outgoing)).ownTransfer).toEqual({
			evidence: 'NAME',
			counterpart: {
				id: incoming,
				bankAccountId: revolut.bankAccountId,
				bankName: 'Revolut',
				bankAccountName: HOLDER,
				bankAccountAlias: 'Travel',
				bankAccountDetails: 'Travel account',
				bankAccountType: 'CACC',
				amount: '75.00000000',
				currency: 'EUR',
				bookingDate: null,
			},
		});
		expect((await read(agent, incoming)).ownTransfer?.counterpart).toMatchObject({
			id: outgoing,
			bookingDate: '2026-08-12',
		});
		expect(await read(agent, gift)).toMatchObject({ownTransfer: null, cashFlowTreatment: 'INCOME'});

		const ofConnection = await agent
			.get(`/bank-connections/${revolut.connectionId}/transactions?limit=100`)
			.expect(200);
		expect(ofConnection.body.transactions).toEqual(
			expect.arrayContaining([expect.objectContaining({id: incoming, cashFlowTreatment: 'INTERNAL'})]),
		);
	});

	it('lets the owner turn a recognized transfer off, on and back to automatic', async () => {
		const {agent, outgoing, incoming} = await createTransferOwner();

		expect(await setOverride(agent, outgoing, 'UNMARKED')).toMatchObject({
			ownTransfer: null,
			ownTransferOverride: 'UNMARKED',
			cashFlowTreatment: 'EXPENSE',
			category: null,
			categoryStatus: 'SKIPPED',
			categorySource: null,
		});
		expect((await read(agent, incoming)).ownTransfer).toEqual({evidence: 'NAME', counterpart: null});
		expect(await setOverride(agent, outgoing, 'MARKED')).toEqual(pairOf(outgoing, incoming));
		await setOverride(agent, outgoing, 'UNMARKED');
		expect(await setOverride(agent, outgoing, null)).toEqual(pairOf(outgoing, incoming));
	});

	it('lets the owner mark a transaction nothing recognizes as an own transfer, and clear it', async () => {
		const {agent, gift} = await createTransferOwner();

		expect(await setOverride(agent, gift, 'UNMARKED')).toMatchObject({
			ownTransfer: null,
			ownTransferOverride: null,
		});
		expect(await setOverride(agent, gift, 'MARKED')).toMatchObject({
			ownTransfer: {evidence: 'MANUAL', counterpart: null},
			ownTransferOverride: 'MARKED',
			cashFlowTreatment: 'INTERNAL',
			category: 'TRANSFER_IN',
		});
		expect(await setOverride(agent, gift, null)).toMatchObject({
			ownTransfer: null,
			ownTransferOverride: null,
			cashFlowTreatment: 'INCOME',
		});
	});

	it('marks a transaction after Postgres cancelled the change once for a deadlock', async () => {
		const {id, agent, gift} = await createTransferOwner();

		const marked = await deadlockOnce(
			{held: rowLock('bank_transactions', gift), wanted: rowLock('accounts', id)},
			() => setOverride(agent, gift, 'MARKED'),
		);

		expect(marked).toMatchObject({ownTransferOverride: 'MARKED', category: 'TRANSFER_IN'});
	});

	it('pairs a transfer by IBAN over a payment with the holder’s name, again after the owner turns it off and on', async () => {
		const shop = {description: 'Example Shop', counterpartyName: 'Example Shop', category: null};
		const {agent, bankData} = await createOwner({
			bankData: [
				{
					bankName: 'Revolut',
					accounts: [
						{
							name: HOLDER,
							transactions: [
								bankRow('2026-08-20', '44.00', {description: `Payment from ${HOLDER}`, category: null}),
							],
						},
						{
							name: 'Example Savings',
							iban: EXAMPLE_IBAN,
							transactions: [bankRow('2026-08-20', '-44.00', shop)],
						},
					],
				},
				{
					accounts: [
						{transactions: [bankRow('2026-08-18', '44.00', {...shop, counterpartyIban: EXAMPLE_IBAN})]},
					],
				},
			],
		});
		const [[, savings], [main]] = bankData.map(({bankAccounts}) => bankAccounts);
		const [fromSavings] = savings.transactionIds;
		const pairedByIban = {
			ownTransferOverride: null,
			ownTransfer: {evidence: 'IBAN', counterpart: expect.objectContaining({id: main.transactionIds[0]})},
		};

		expect(await read(agent, fromSavings)).toMatchObject(pairedByIban);
		await setOverride(agent, fromSavings, 'UNMARKED');
		expect(await setOverride(agent, fromSavings, 'MARKED')).toMatchObject(pairedByIban);
	});

	it('refuses to change another owner’s transfer', async () => {
		const {agent, outgoing, incoming} = await createTransferOwner();
		const {agent: other} = await createOwner();

		await other
			.patch(`${LIST}/${outgoing}/own-transfer`)
			.send({override: 'UNMARKED'})
			.expect(404, refusal(404, 'transaction_not_found'));

		expect(await read(agent, outgoing)).toEqual(pairOf(outgoing, incoming));
	});

	it.each([
		['an unknown choice', {override: 'TRANSFER'}],
		['a missing choice', {}],
	])('refuses %s', async (_case, body) => {
		const {agent, outgoing, incoming} = await createTransferOwner();

		await agent.patch(`${LIST}/${outgoing}/own-transfer`).send(body).expect(400);

		expect(await read(agent, outgoing)).toEqual(pairOf(outgoing, incoming));
	});

	it('refuses a malformed transaction ID', async () => {
		const {agent} = await createOwner();

		const {body} = await agent.patch(`${LIST}/not-a-uuid/own-transfer`).send({override: null}).expect(400);

		expect(body).toEqual({
			statusCode: 400,
			code: 'invalid_request',
			message: INVALID_REQUEST_MESSAGE,
			fields: [{field: 'id', rule: 'id must be a UUID'}],
		});
	});
});
