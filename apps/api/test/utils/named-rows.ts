import type {TestBankAccountInput, TestBankTransactionInput} from '@wisp/contracts';
import type TestAgent from 'supertest/lib/agent';

import type {BankTransaction} from '@modules/banking/bank-transaction.entity';

import {bankingRepositories} from './banking-repositories';
import {storeBankData} from './owner';

export async function storeNamedRows<Name extends string>(
	agent: TestAgent,
	rows: Record<Name, TestBankTransactionInput>,
	account: Omit<TestBankAccountInput, 'transactions'> = {},
	otherAccounts: TestBankAccountInput[] = [],
): Promise<{connectionId: string; bankAccountId: string; ids: Record<Name, string>}> {
	const names = Object.keys(rows) as Name[];
	const {connectionId, bankAccounts} = await storeBankData(agent, {
		accounts: [{...account, transactions: names.map((name) => rows[name])}, ...otherAccounts],
	});
	const [{id: bankAccountId, transactionIds}] = bankAccounts;
	const ids = Object.fromEntries(names.map((name, index) => [name, transactionIds[index]])) as Record<Name, string>;
	return {connectionId, bankAccountId, ids};
}

export function storedRow(id: string): Promise<BankTransaction> {
	return bankingRepositories().transactionRows.findOneByOrFail({id});
}

export function categoryState({category, categorySource, categoryStatus, categoryUpdatedAt}: BankTransaction) {
	return {category, categorySource, categoryStatus, categoryUpdatedAt};
}

// apps/api/docs/e2e-and-seeding.md, "Reusing test setup": no request deletes a single transaction.
export async function deleteStoredRow(id: string): Promise<void> {
	await bankingRepositories().transactionRows.delete(id);
}
