import type {
	TestBankAccountInput,
	TestBankDataRequest,
	TestBankDataResponse,
	TestBankTransactionInput,
} from '@wisp/contracts';

import {bankingRepositories} from './banking-repositories';
import {type TestOwner, createOwner, storeBankData} from './owner';

export const HOLDER = 'Jane Example';
export const TO_OWN_ACCOUNT = {counterpartyName: HOLDER, category: null} as const;

export function named(name: string) {
	return {counterpartyName: name, description: name};
}

export function bankRow(
	bookingDate: string,
	amount: string,
	{category = 'SHOPPING', ...overrides}: Partial<TestBankTransactionInput> = {},
): TestBankTransactionInput {
	return {
		amount,
		bookingDate,
		...(category ? {category, categoryStatus: 'COMPLETED', categorySource: 'AI'} : {}),
		...overrides,
	};
}

export async function createOwnerReportingIn(
	currency: string,
	bankData: TestBankDataRequest[] = [],
): Promise<TestOwner & {bankData: TestBankDataResponse[]}> {
	const owner = await createOwner();
	await owner.agent.put('/reporting-currency').send({currency}).expect(200);
	const stored: TestBankDataResponse[] = [];
	for (const data of bankData) stored.push(await storeBankData(owner.agent, data));
	return {...owner, bankData: stored};
}

export function createOwnerWithoutMainCurrency(account: TestBankAccountInput) {
	return createOwner({bankData: [{accounts: [account, {currency: 'GBP'}]}]});
}

// PostgreSQL: every write to a row gives it a new `xmin`.
export function rowVersions(ids: string[]): Promise<Array<{id: string; version: string}>> {
	return bankingRepositories()
		.transactionRows.createQueryBuilder('row')
		.select(['row.id AS "id"', 'row.xmin::text AS "version"'])
		.whereInIds(ids)
		.orderBy('row.id')
		.getRawMany();
}
