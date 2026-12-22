import {getQueueToken} from '@nestjs/bullmq';
import {Queue} from 'bullmq';
import {DataSource, In} from 'typeorm';

import {BankAccount} from '@modules/banking/bank-account.entity';
import {BankConnection} from '@modules/banking/bank-connection.entity';
import {BankTransaction} from '@modules/banking/bank-transaction.entity';
import {BankingEncryptionService} from '@modules/banking/connections/banking-encryption.service';
import {BankSyncRun} from '@modules/banking/sync/bank-sync-run.entity';
import {
	BANK_CONNECTION_SYNC_QUEUE,
	DISPATCH_BANK_CONNECTION_SYNCS_JOB,
} from '@modules/banking/sync/banking-sync-queue.constants';
import {EnableBankingClient} from '@modules/banking/sync/enable-banking.client';
import type {EnableBankingTransaction} from '@modules/banking/sync/enable-banking.types';

import {getApp} from '../setup/e2e.setup';
import {runJob} from './job-utils';
import {waitFor} from './wait-utils';

const SYNC_TIMEOUT_MS = 20_000;

type Fetched = {transactions: EnableBankingTransaction[]; unparseableCount: number};

const spies: jest.SpyInstance[] = [];
afterEach(() => spies.splice(0).forEach((spy) => spy.mockRestore()));

/** Enable Banking: gives a connection an open session, whose accounts then answer with what `deliver` was last given. */
export async function openBankSession(connectionId: string) {
	const app = getApp();
	const database = app.get(DataSource);
	await database.getRepository(BankConnection).update(connectionId, {
		providerSessionId: app.get(BankingEncryptionService).encrypt(`example-session-${connectionId}`),
	});
	const accounts = await database.getRepository(BankAccount).findBy({bankConnection: {id: connectionId}});
	const answers = new Map<string, Fetched>();
	const client = app.get(EnableBankingClient);
	spies.push(
		jest.spyOn(client, 'getSessionAccounts').mockResolvedValue({
			status: 'AUTHORIZED',
			accountIds: accounts.map(({providerAccountId}) => providerAccountId),
		}),
		jest.spyOn(client, 'getAccountBalances').mockResolvedValue([]),
		jest
			.spyOn(client, 'getAccountTransactions')
			.mockImplementation(
				async (providerAccountId) => answers.get(providerAccountId) ?? {transactions: [], unparseableCount: 0},
			),
	);
	return {
		deliver: (
			bankAccountId: string,
			transactions: EnableBankingTransaction[],
			{unparseableCount = 0}: {unparseableCount?: number} = {},
		) => {
			const {providerAccountId} = accounts.find(({id}) => id === bankAccountId)!;
			answers.set(providerAccountId, {transactions, unparseableCount});
		},
		// apps/api/docs/e2e-and-seeding.md, "Reusing test setup": a bank session never asks for all days again by itself.
		fetchFromTheStart: (bankAccountId: string) =>
			database.getRepository(BankAccount).update({id: bankAccountId}, {transactionsFetchedThrough: null}),
		sync: async () => {
			const before = new Set(await storedRowIds(accounts));
			const {status} = await syncDueConnection(connectionId);
			const added = (await storedRowIds(accounts)).filter((id) => !before.has(id));
			return {status, rowsAdded: added.length};
		},
	};
}

async function storedRowIds(accounts: BankAccount[]): Promise<string[]> {
	const rows = await getApp()
		.get(DataSource)
		.getRepository(BankTransaction)
		.find({select: {id: true}, where: {bankAccountId: In(accounts.map(({id}) => id))}});
	return rows.map(({id}) => id);
}

async function syncDueConnection(connectionId: string): Promise<BankSyncRun> {
	const app = getApp();
	const database = app.get(DataSource);
	const queue = app.get<Queue>(getQueueToken(BANK_CONNECTION_SYNC_QUEUE));
	const runs = () =>
		database
			.getRepository(BankSyncRun)
			.find({where: {bankConnection: {id: connectionId}}, order: {startedAt: 'DESC'}});
	const earlier = (await runs()).length;
	await database.getRepository(BankConnection).update(connectionId, {nextSyncAt: new Date(Date.now() - 1)});
	await runJob({queue: BANK_CONNECTION_SYNC_QUEUE, job: DISPATCH_BANK_CONNECTION_SYNCS_JOB});
	const [finished] = await waitFor(
		async () => ((await queue.getJobCountByTypes('active', 'waiting', 'prioritized')) === 0 ? runs() : []),
		(found) => found.length > earlier && found[0].finishedAt !== null,
		SYNC_TIMEOUT_MS,
	);
	return finished;
}

export function bookedPayment(
	providerTransactionId: string,
	amount: string,
	day: string,
	description: string,
	overrides: Partial<EnableBankingTransaction> = {},
): EnableBankingTransaction {
	return {
		providerTransactionId,
		amount,
		currency: 'EUR',
		creditDebitIndicator: 'DBIT',
		status: 'BOOK',
		transactionDate: day,
		bookingDate: day,
		valueDate: day,
		description,
		...overrides,
	};
}
