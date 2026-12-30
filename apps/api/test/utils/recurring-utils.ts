import {getRepositoryToken} from '@nestjs/typeorm';
import type {
	BankTransaction,
	BankTransactionRecurring,
	RecurringExpectedPayments,
	RecurringSeries,
	ScopedRecurringSeriesLists,
	ScopedRecurringSummary,
	TestBankAccountInput,
	TestBankTransactionInput,
} from '@wisp/contracts';
import {randomUUID} from 'node:crypto';
import type TestAgent from 'supertest/lib/agent';
import {In} from 'typeorm';

import {dateInAppTimeZone} from '@core/time/app-time-zone';
import {MerchantLogoService} from '@modules/banking/merchant-logos/merchant-logo.service';
import {RecurringContinuationUnlink} from '@modules/banking/recurring/recurring-continuation-unlink.entity';
import {RecurringSeriesCancellation} from '@modules/banking/recurring/recurring-series-cancellation.entity';
import {RecurringSeriesHide} from '@modules/banking/recurring/recurring-series-hide.entity';
import {RecurringSeriesService} from '@modules/banking/recurring/recurring-series.service';
import {RecurringSnapshot} from '@modules/banking/recurring/recurring-snapshot.entity';
import {ReportScopeService} from '@modules/banking/reports/report-scope.service';
import type {EnableBankingTransaction} from '@modules/banking/sync/enable-banking.types';

import {getApp} from '../setup/e2e.setup';
import {connectBank, mockBankProvider, synchronizeDue} from './bank-provider';
import {bankRow, createOwnerReportingIn, named} from './bank-rows';
import {bankingRepositories} from './banking-repositories';
import {fetchedTransactions} from './banking-utils';

export const AS_OF = '2026-10-17';
export const MONTHS = ['2026-05', '2026-06', '2026-07', '2026-08', '2026-09', '2026-10'];

const SYNCED_SINCE = '2010-01-01';

type Row = TestBankTransactionInput;

export function sepaNaming(name: string): string {
	return `SEPA Incasso Naam: ${name} IBAN: NL91ABNA0417164300`;
}

export function bill(date: string, amount: string, name: string, overrides: Partial<Row> = {}): Row {
	return bankRow(date, amount, {category: 'SERVICES', ...named(name), ...overrides});
}

export function bills(dates: readonly string[], amount: string, name: string, overrides: Partial<Row> = {}): Row[] {
	return dates.map((date) => bill(date, amount, name, overrides));
}

export function monthly(day: string, amount: string, name: string, overrides: Partial<Row> = {}): Row[] {
	return bills(
		MONTHS.map((month) => `${month}-${day}`),
		amount,
		name,
		overrides,
	);
}

export function byName<T extends {name: string}>(series: readonly T[], name: string): T[] {
	return series.filter((entry) => entry.name === name);
}

export function recurringOf(agent: TestAgent) {
	const lists = async (asOf = AS_OF) =>
		(await agent.get('/recurring-series').query({asOf}).expect(200)).body as ScopedRecurringSeriesLists;
	const drill = async (key: string) => {
		const {body} = await agent
			.get('/bank-transactions')
			.query({filter: {recurringSeriesKey: key}, pagination: {pageIndex: 0, pageSize: 50}})
			.expect(200);
		const ids = (body.transactions as {id: string}[]).map(({id}) => id);
		if (body.total !== ids.length) throw new Error(`The series lists ${ids.length} of its ${body.total} payments.`);
		return ids.sort();
	};
	const recurringRows = async (pageSize = 50) => {
		const {body} = await agent
			.get('/bank-transactions')
			.query({pagination: {pageIndex: 0, pageSize}})
			.expect(200);
		return (body.transactions as BankTransaction[])
			.filter(({recurring}) => recurring)
			.map(({id}) => id)
			.sort();
	};
	const expenses = async (asOf?: string) => (await lists(asOf)).expenses;
	return {
		lists,
		expenses,
		income: async (asOf?: string) => (await lists(asOf)).income,
		named: async (name: string, asOf?: string): Promise<RecurringSeries[]> =>
			byName((await expenses(asOf)).series, name),
		hide: (key: string, hidden = true) => agent.patch(`/recurring-series/${key}/hidden`).send({hidden}),
		cancel: (key: string, cancelledOn: string | null = AS_OF, answered?: string[]) =>
			agent.patch(`/recurring-series/${key}/cancelled`).send({cancelledOn, answered}),
		link: (key: string, linked: boolean) => agent.patch(`/recurring-series/${key}/continuation`).send({linked}),
		drill,
		recurringRows,
		detail: async (transactionId: string, asOf = AS_OF) =>
			(
				await agent
					.get(`/bank-transactions/${transactionId}/recurring`)
					.query({asOf})
					.expect(200)
					.expect('Content-Type', /json/)
			).body as BankTransactionRecurring | null,
		expected: async (query: {asOf: string; from: string; to: string}) =>
			(await agent.get('/recurring-series/expected').query(query).expect(200)).body as RecurringExpectedPayments,
		summary: async (asOf = AS_OF) =>
			(await agent.get('/recurring-series/summary').query({asOf}).expect(200)).body as ScopedRecurringSummary,
	};
}

export async function createRecurringOwner(...accounts: Array<Row[] | TestBankAccountInput>) {
	const owner = await createOwnerReportingIn('EUR', [
		{accounts: accounts.map((account) => (Array.isArray(account) ? {transactions: account} : account))},
	]);
	const [{connectionId, bankAccounts}] = owner.bankData;
	return {
		...owner,
		...recurringOf(owner.agent),
		connectionId,
		bankAccounts,
		ids: bankAccounts.flatMap(({transactionIds}) => transactionIds),
	};
}

export async function createSyncedRecurringOwner(...accounts: Row[][]) {
	const provider = await mockBankProvider();
	const owner = await createOwnerReportingIn('EUR');
	const {connection, bankAccounts, transactionIds} = await connectBank(provider, {
		owner,
		accounts: accounts.map((transactions) => ({
			transactions,
			syncCoveredFrom: SYNCED_SINCE,
			syncCoveredThrough: dateInAppTimeZone(new Date()),
		})),
	});

	async function pay(rows: readonly Row[], accountIndex = 0): Promise<string[]> {
		const sent = rows.map(syncedRow);
		const {providerAccountId, id: bankAccountId} = bankAccounts[accountIndex];
		provider.getAccountTransactions.mockImplementation(async (requested) =>
			fetchedTransactions(requested === providerAccountId ? sent : []),
		);
		await synchronizeDue(connection.id);
		const stored = await bankingRepositories().transactionRows.findBy({
			bankAccountId,
			providerTransactionId: In(sent.map(({providerTransactionId}) => providerTransactionId!)),
		});
		const ids = sent.map(({providerTransactionId}) => {
			const row = stored.find((found) => found.providerTransactionId === providerTransactionId);
			if (!row) throw new Error(`The sync stored no row for ${providerTransactionId}.`);
			return row.id;
		});
		for (const [index, {category}] of rows.entries())
			if (category)
				await owner.agent.patch(`/bank-transactions/${ids[index]}/category`).send({category}).expect(200);
		return ids;
	}

	return {
		...owner,
		...recurringOf(owner.agent),
		connectionId: connection.id,
		bankAccounts,
		accountIds: transactionIds,
		ids: transactionIds.flat(),
		pay,
	};
}

function syncedRow(row: Row): EnableBankingTransaction {
	return {
		providerTransactionId: randomUUID(),
		amount: row.amount.replace('-', ''),
		currency: row.currency ?? 'EUR',
		creditDebitIndicator: row.amount.startsWith('-') ? 'DBIT' : 'CRDT',
		status: 'BOOK',
		bookingDate: row.bookingDate!,
		valueDate: row.bookingDate!,
		transactionDate: row.transactionDate ?? undefined,
		description: row.description ?? undefined,
		counterpartyName: row.counterpartyName ?? undefined,
		bankTransactionCode: row.transactionType,
	};
}

export async function storedRows(ids: readonly string[]) {
	return bankingRepositories().transactionRows.find({where: {id: In([...ids])}, order: {id: 'ASC'}});
}

export async function paymentsOf(ids: readonly string[]) {
	const stored = await storedRows(ids);
	return ids.map((wanted) => {
		const {id, transactionDate, bookingDate, amount, currency} = stored.find((row) => row.id === wanted)!;
		return {id, transactionDate, bookingDate, amount, currency};
	});
}

export function restartedRecurringSeries(): RecurringSeriesService {
	const app = getApp();
	return new RecurringSeriesService(
		bankingRepositories().transactionRows,
		app.get(getRepositoryToken(RecurringSeriesHide)),
		app.get(getRepositoryToken(RecurringSeriesCancellation)),
		app.get(getRepositoryToken(RecurringContinuationUnlink)),
		app.get(getRepositoryToken(RecurringSnapshot)),
		app.get(MerchantLogoService),
		app.get(ReportScopeService),
	);
}
