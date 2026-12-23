import {getRepositoryToken} from '@nestjs/typeorm';
import type {
	BankAccount as BankAccountResponse,
	BankConnection as BankConnectionResponse,
	BankImportDoubtfulRow as BankImportDoubtfulRowResponse,
	BankImportList,
	BankImportNeverSentRow,
	BankImportSummary,
	BankTransactionCategory,
	OwnTransferOverride,
	Tag,
	TestBankAccountInput,
	TestBankDataRequest,
} from '@wisp/contracts';
import TestAgent from 'supertest/lib/agent';
import {EntityTarget, In, ObjectLiteral, Repository} from 'typeorm';

import {KEEP_UPDATED_AT} from '@core/database/keep-updated-at';
import {BankAccount} from '@modules/banking/bank-account.entity';
import {BankTransaction} from '@modules/banking/bank-transaction.entity';
import {BankImportDoubtfulRow} from '@modules/file-import/importing/bank-import-doubtful-row.entity';
import {BankImport} from '@modules/file-import/importing/bank-import.entity';
import {BankImportLayoutMiss} from '@modules/file-import/saved-layouts/bank-import-layout-miss.entity';

import {getApp} from '../setup/e2e.setup';
import {bankingRepositories} from './banking-repositories';
import {ORIGIN} from './origin';
import {storeBankData} from './owner';

const repository = <T extends ObjectLiteral>(entity: EntityTarget<T>): Repository<T> =>
	getApp().get(getRepositoryToken(entity as never));

export function importTables() {
	const {connectionRows, accountRows, transactionRows} = bankingRepositories();
	return {
		connections: connectionRows,
		bankAccounts: accountRows,
		transactions: transactionRows,
		imports: repository(BankImport),
		doubtfulRows: repository(BankImportDoubtfulRow),
		misses: repository(BankImportLayoutMiss),
	};
}

export async function addBankAccount(
	agent: TestAgent,
	account: TestBankAccountInput = {},
	connection: Omit<TestBankDataRequest, 'accounts'> = {},
): Promise<{id: string; connectionId: string; transactionIds: string[]}> {
	const {connectionId, bankAccounts} = await storeBankData(agent, {...connection, accounts: [account]});
	return {...bankAccounts[0], connectionId};
}

type ProviderFields = Pick<BankAccount, 'iban' | 'identificationHash' | 'providerAccountId' | 'name' | 'details'>;

// apps/api/docs/e2e-and-seeding.md, "Reusing test setup": BankingFixtures and direct writes store only what the route can't: here the fields a bank's account list fills in.
export async function setProviderFields(bankAccountId: string, fields: Partial<ProviderFields>) {
	await importTables().bankAccounts.update({id: bankAccountId}, fields as object);
}

// apps/api/docs/e2e-and-seeding.md, "Reusing test setup": BankingFixtures and direct writes store only what the route can't: here covered days without the takeover and sweep of a real sync.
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

// apps/api/docs/e2e-and-seeding.md, "Reusing test setup": BankingFixtures and direct writes store only what the route can't: here the move an authorization at the bank makes.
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

export async function listedImport(agent: TestAgent, importId: string): Promise<BankImportSummary> {
	const {imports} = (await agent.get('/bank-imports').expect(200)).body as BankImportList;
	return imports.find(({id}) => id === importId)!;
}

export async function neverSentRowsOf(agent: TestAgent, importId: string): Promise<BankImportNeverSentRow[]> {
	return (await agent.get(`/bank-imports/${importId}/never-sent-rows`).expect(200)).body;
}

export async function doubtfulRowsOf(agent: TestAgent, importId: string): Promise<BankImportDoubtfulRowResponse[]> {
	return (await agent.get(`/bank-imports/${importId}/doubtful-rows`).expect(200)).body;
}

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
