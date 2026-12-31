import type {
	BankAccountJoinCandidate,
	BankAccountJoinRequest,
	BankImportSummary,
	TestBankTransactionInput,
} from '@wisp/contracts';
import TestAgent from 'supertest/lib/agent';
import {DataSource, In} from 'typeorm';

import {BankAccount} from '@modules/banking/bank-account.entity';
import {BankTransaction} from '@modules/banking/bank-transaction.entity';
import {BankImportDoubtfulRow} from '@modules/file-import/importing/bank-import-doubtful-row.entity';

import {type CamtEntry, type CamtStatement, camt053} from '../fixtures/statement-file.fixture';
import {getApp} from '../setup/e2e.setup';
import {addBankAccount} from './bank-import-data';
import {bankRow} from './bank-rows';
import {bankingRepositories} from './banking-repositories';
import {importFile} from './import-utils';

export function debit(amount: string, bookingDate: string, info: string, reference: string): CamtEntry {
	return {amount, indicator: 'DBIT', bookingDate, info, reference};
}

export async function importStatement(agent: TestAgent, statements: CamtStatement[]) {
	const file = Buffer.from(camt053(statements.map((statement) => ({sequence: '1', ...statement}))));
	const imported = (await importFile(agent, file)).body as BankImportSummary;
	const accounts = await getApp()
		.get(DataSource)
		.getRepository(BankAccount)
		.findBy({id: In(imported.accounts.map(({id}) => id))});
	return {
		importId: imported.id,
		accountIds: statements.map((statement) => accounts.find(({iban}) => iban === statement.iban)!.id),
	};
}

export async function joinCandidates(agent: TestAgent): Promise<BankAccountJoinCandidate[]> {
	return (await agent.get('/bank-connections/join-candidates').expect(200)).body as BankAccountJoinCandidate[];
}

export function requestJoin(agent: TestAgent, {join = [], keepApart = []}: Partial<BankAccountJoinRequest>) {
	return agent.post('/bank-connections/join').send({join, keepApart});
}

export function rowsOf(bankAccountId: string): Promise<BankTransaction[]> {
	return getApp()
		.get(DataSource)
		.getRepository(BankTransaction)
		.find({where: {bankAccountId}, order: {bookingDate: 'ASC'}});
}

// apps/api/docs/e2e-and-seeding.md, "Reusing test setup": an import lists a row the bank never sent only on days sync covers, so for an account no bank syncs yet it is saved here.
export function saveNeverSentRow(importId: string, bankAccountId: string, bookingDate: string, amount: string) {
	return getApp()
		.get(DataSource)
		.getRepository(BankImportDoubtfulRow)
		.save({
			importId,
			bankAccountId,
			kind: 'not_in_bank',
			candidateTransactionIds: [],
			row: {
				bookingDate,
				valueDate: bookingDate,
				transactionDate: null,
				amount,
				creditDebitIndicator: 'DBIT',
				currency: 'EUR',
				balanceAfter: null,
				bankReference: null,
				counterpartyName: 'Example Shop',
				counterpartyIban: null,
				remittanceInformation: null,
				description: null,
				bankTransactionCode: null,
				bankTransactionSubCode: null,
				referenceNumber: null,
			},
		});
}

export function purchase(bookingDate: string, amount: string, shop: string): TestBankTransactionInput {
	return {
		bookingDate,
		amount,
		description: shop,
		counterpartyName: shop,
		category: 'SHOPPING',
		categoryStatus: 'COMPLETED',
		categorySource: 'AI',
	};
}

export type BankDays = {
	balance: string;
	booked?: string;
	covers: [from: string, through: string];
	rows: Array<[day: string, amount: string, madeOn?: string]>;
	reportedOn?: string;
	removed?: boolean;
	linkedAgain?: BankDays;
	syncedBefore?: {on: string; booked: string};
	laterBalance?: {on: string; amount: string};
};

async function storeBalance(
	{id: bankAccountId, bankConnection}: BankAccount,
	{on, type, amount, withoutPayments}: {on: string; type: string; amount: string; withoutPayments?: boolean},
) {
	const {balanceRows, syncRuns} = bankingRepositories();
	const observedAt = new Date(`${on}T12:00:00Z`);
	const failure = {kind: 'transactions', code: 'provider_failed', httpStatus: null, retryAfter: false} as const;
	const run = await syncRuns.save({
		bankConnection: {id: bankConnection.id},
		status: withoutPayments ? 'PARTIAL' : 'SUCCEEDED',
		failures: withoutPayments ? [{...failure, bankAccountId}] : null,
		requestedTo: on,
		startedAt: observedAt,
		finishedAt: observedAt,
	});
	await balanceRows.insert({
		bankAccountId,
		bankSyncRunId: run.id,
		balanceType: type,
		amount,
		currency: 'EUR',
		observedAt,
	});
	return observedAt;
}

export async function linkBank(
	agent: TestAgent,
	iban: string,
	{
		balance,
		booked,
		covers: [from, through],
		rows,
		reportedOn = through,
		removed,
		linkedAgain,
		syncedBefore,
		laterBalance,
	}: BankDays,
) {
	const {connectionId} = await addBankAccount(
		agent,
		{
			iban,
			balance,
			syncCoveredFrom: from,
			syncCoveredThrough: through,
			transactions: rows.map(([bookingDate, amount, transactionDate]) =>
				bankRow(bookingDate, amount, {description: 'Example Shop', transactionDate}),
			),
		},
		{syncedAt: `${reportedOn}T12:00:00Z`, bankName: 'ABN AMRO'},
	);
	const synced = await bankingRepositories().accountRows.findOneOrFail({
		where: {bankConnection: {id: connectionId}},
		relations: {bankConnection: true},
	});
	await bankingRepositories().transactionRows.update(
		{bankAccountId: synced.id},
		{createdAt: new Date(`${reportedOn}T12:00:00Z`)},
	);
	if (booked) {
		const {balanceRows, syncRuns} = bankingRepositories();
		const run = await syncRuns.findOneByOrFail({bankConnection: {id: connectionId}});
		await balanceRows.insert({
			bankAccountId: synced.id,
			bankSyncRunId: run.id,
			balanceType: 'CLBD',
			amount: booked,
			currency: 'EUR',
			observedAt: new Date(`${reportedOn}T12:00:00Z`),
		});
	}
	if (syncedBefore) await storeBalance(synced, {...syncedBefore, type: 'CLBD', amount: syncedBefore.booked});
	if (laterBalance) {
		const observedAt = await storeBalance(synced, {...laterBalance, type: 'ITAV', withoutPayments: true});
		await bankingRepositories().accountRows.update(synced.id, {
			currentBalanceAmount: laterBalance.amount,
			balanceUpdatedAt: observedAt,
		});
	}
	const [candidate] = await joinCandidates(agent);
	if (candidate) {
		const {importedAccountId, syncedAccountId} = candidate;
		await requestJoin(agent, {join: [{importedAccountId, syncedAccountId}]}).expect(204);
	}
	if (removed) await agent.delete(`/bank-connections/${connectionId}`).send({keepAccounts: true}).expect(204);
	if (linkedAgain) await linkBank(agent, iban, linkedAgain);
}
