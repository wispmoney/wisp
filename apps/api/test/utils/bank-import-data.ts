import {getRepositoryToken} from '@nestjs/typeorm';
import type {
	BankAccount as BankAccountResponse,
	BankConnection as BankConnectionResponse,
	BankImportDoubtfulRow as BankImportDoubtfulRowResponse,
	BankImportNeverSentRow,
	BankTransactionCategory,
	OwnTransferOverride,
	Tag,
	TestBankAccountInput,
	TestBankDataRequest,
	TestBankDataResponse,
} from '@wisp/contracts';
import TestAgent from 'supertest/lib/agent';
import {EntityTarget, In, ObjectLiteral, Repository} from 'typeorm';

import {KEEP_UPDATED_AT} from '@core/database/keep-updated-at';
import {BankAccount} from '@modules/banking/bank-account.entity';
import {BankConnection} from '@modules/banking/bank-connection.entity';
import {BankTransaction} from '@modules/banking/bank-transaction.entity';
import {BankImportDoubtfulRow} from '@modules/file-import/bank-import-doubtful-row.entity';
import {BankImportLayoutMiss} from '@modules/file-import/bank-import-layout-miss.entity';
import {BankImport} from '@modules/file-import/bank-import.entity';

import {getApp} from '../setup/e2e.setup';
import {ORIGIN} from './origin';

const repository = <T extends ObjectLiteral>(entity: EntityTarget<T>): Repository<T> =>
	getApp().get(getRepositoryToken(entity as never));

export const importTables = () => ({
	connections: repository(BankConnection),
	bankAccounts: repository(BankAccount),
	transactions: repository(BankTransaction),
	imports: repository(BankImport),
	doubtfulRows: repository(BankImportDoubtfulRow),
	misses: repository(BankImportLayoutMiss),
});

export async function addBankData(agent: TestAgent, data: TestBankDataRequest): Promise<TestBankDataResponse> {
	return (await agent.post('/test-data/bank-connections').send(data).expect(201)).body as TestBankDataResponse;
}

export async function addBankAccount(
	agent: TestAgent,
	account: TestBankAccountInput = {},
	connection: Omit<TestBankDataRequest, 'accounts'> = {},
): Promise<{id: string; connectionId: string; transactionIds: string[]}> {
	const {connectionId, bankAccounts} = await addBankData(agent, {...connection, accounts: [account]});
	return {...bankAccounts[0], connectionId};
}

type ProviderFields = Pick<BankAccount, 'iban' | 'identificationHash' | 'providerAccountId' | 'name' | 'details'>;

// apps/api/docs/e2e-and-seeding.md, "Reusing test setup": the route can't write what a bank's account list fills in.
export async function setProviderFields(bankAccountId: string, fields: Partial<ProviderFields>) {
	await importTables().bankAccounts.update({id: bankAccountId}, fields as object);
}

// apps/api/docs/e2e-and-seeding.md, "Reusing test setup": a sync that only makes more days final also takes over and sweeps rows.
export async function setSyncCoverage(
	bankAccountId: string,
	syncCoveredFrom: string | null,
	syncCoveredThrough: string | null,
) {
	await importTables().bankAccounts.update(
		{id: bankAccountId},
		{syncCoveredFrom, syncCoveredThrough, ...KEEP_UPDATED_AT},
	);
}

// apps/api/docs/e2e-and-seeding.md, "Reusing test setup": only an authorization at the bank moves an account to another connection.
export async function moveToConnection(bankAccountId: string, connectionId: string) {
	await importTables().bankAccounts.update({id: bankAccountId}, {bankConnection: {id: connectionId}});
}

type RowEdits = {
	category?: BankTransactionCategory;
	ownTransfer?: OwnTransferOverride;
	leftOutOfTotals?: boolean;
	note?: string;
	tagIds?: string[];
};

/** Makes the owner's own changes to a transaction through the routes the app uses. */
export async function editRow(agent: TestAgent, id: string, edits: RowEdits) {
	const row = `/bank-transactions/${id}`;
	if (edits.category) await agent.patch(`${row}/category`).send({category: edits.category}).expect(200);
	if (edits.ownTransfer) await agent.patch(`${row}/own-transfer`).send({override: edits.ownTransfer}).expect(200);
	if (edits.leftOutOfTotals !== undefined)
		await agent.patch(`${row}/left-out-of-totals`).send({leftOutOfTotals: edits.leftOutOfTotals}).expect(200);
	if (edits.note) await agent.patch(`${row}/note`).send({note: edits.note}).expect(200);
	if (edits.tagIds) await agent.put(`${row}/tags`).send({tagIds: edits.tagIds}).expect(200);
}

export async function createTag(agent: TestAgent, name: string): Promise<Tag> {
	return (await agent.post('/tags').send({name}).expect(201)).body;
}

export async function neverSentRowsOf(agent: TestAgent, importId: string): Promise<BankImportNeverSentRow[]> {
	return (await agent.get(`/bank-imports/${importId}/never-sent-rows`).expect(200)).body;
}

export async function doubtfulRowsOf(agent: TestAgent, importId: string): Promise<BankImportDoubtfulRowResponse[]> {
	return (await agent.get(`/bank-imports/${importId}/doubtful-rows`).expect(200)).body;
}

/** The values of one field, in the order the transaction list shows the rows. */
export async function listedValues(agent: TestAgent, field: 'entryReference' | 'amount') {
	const page = await agent.get('/bank-transactions').expect(200);
	const ids: string[] = page.body.transactions.map(({id}: {id: string}) => id);
	const rows = await importTables().transactions.findBy({id: In(ids)});
	const valueById = new Map(rows.map((row) => [row.id, row[field]]));
	return ids.map((id) => valueById.get(id));
}

export function fileConnection(ownerId: string) {
	return importTables().connections.findOneBy({accountId: ownerId, provider: 'file'});
}

export function ownerRows(ownerId: string) {
	return importTables()
		.transactions.createQueryBuilder('transaction')
		.innerJoin('transaction.bankAccount', 'bankAccount')
		.innerJoin('bankAccount.bankConnection', 'connection')
		.where('connection.accountId = :ownerId', {ownerId})
		.orderBy('transaction.bookingDate', 'ASC')
		.addOrderBy('transaction.entryReference', 'ASC')
		.getMany();
}

export async function missesOf(ownerId: string) {
	const rows = await importTables().misses.find({
		where: {accountId: ownerId},
		order: {createdAt: 'ASC', id: 'ASC'},
	});
	return rows.map(({bankId, outcome, refusalCode}) => ({bankId, outcome, refusalCode}));
}

export async function balanceFields(bankAccountId: string) {
	const {currentBalanceAmount, currentBalanceType, balanceUpdatedAt} =
		await importTables().bankAccounts.findOneByOrFail({id: bankAccountId});
	return {currentBalanceAmount, currentBalanceType, balanceUpdatedAt};
}

export async function accountReply(agent: TestAgent, bankAccountId: string): Promise<BankAccountResponse | undefined> {
	const reply = await agent.get('/bank-connections').expect(200);
	return (reply.body as BankConnectionResponse[])
		.flatMap(({bankAccounts: accounts}) => accounts)
		.find(({id}) => id === bankAccountId);
}

export function setBalance(agent: TestAgent, connectionId: string, bankAccountId: string, amount: unknown) {
	return agent
		.put(`/bank-connections/${connectionId}/accounts/${bankAccountId}/balance`)
		.set('Origin', ORIGIN)
		.send({amount});
}

export function removeImport(agent: TestAgent, importId: string) {
	return agent.delete(`/bank-imports/${importId}`).set('Origin', ORIGIN).expect(204);
}

export function resolveRow(agent: TestAgent, importId: string, rowId: string, answer: object) {
	return agent.post(`/bank-imports/${importId}/doubtful-rows/${rowId}/resolve`).set('Origin', ORIGIN).send(answer);
}

export function addNeverSentRows(agent: TestAgent, importId: string, rowIds: unknown) {
	return agent.post(`/bank-imports/${importId}/never-sent-rows/add`).set('Origin', ORIGIN).send({rowIds});
}

export const rowContent = (row: BankTransaction) =>
	Object.fromEntries(
		(
			[
				'bookingDate',
				'valueDate',
				'transactionDate',
				'amount',
				'currency',
				'creditDebitIndicator',
				'transactionStatus',
				'entryReference',
				'description',
				'displayDescription',
				'merchantKey',
				'counterpartyName',
				'counterpartyIban',
				'remittanceInformation',
				'bankTransactionCode',
				'bankTransactionSubCode',
				'referenceNumber',
				'balanceAfterAmount',
				'balanceAfterCurrency',
				'amountInBaseCurrency',
			] as const
		).map((field) => [field, row[field]]),
	);
