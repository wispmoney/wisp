import {getQueueToken} from '@nestjs/bullmq';
import {INestApplication} from '@nestjs/common';
import {getRepositoryToken} from '@nestjs/typeorm';
import {Queue} from 'bullmq';
import {DataSource, Repository} from 'typeorm';

import {PENDING_PROVIDER_DELETE_QUEUE, RETRY_PENDING_PROVIDER_DELETES_JOB} from '@core/queue/queue.constants';
import {Account} from '@modules/account/account.entity';
import {EnableBankingTransaction, EnableBankingTransactionsResult} from '@modules/banking/enable-banking.types';
import {PendingProviderDelete} from '@modules/banking/pending-provider-delete.entity';
import {BankingEncryptionService} from '@modules/banking/services/banking-encryption.service';
import {PendingProviderDeleteService} from '@modules/banking/services/pending-provider-delete.service';

import {BankingFixtures} from '../../scripts/seed-data/banking-fixtures';
import {createVerifiedAccount} from './auth-utils';
import {MAILPIT_API_URL} from './email-utils';

/**
 * A real verified owner with one empty bank account; transaction history stays with the scenario. A base currency
 * passed here counts as one the owner chose.
 */
export async function createBankingOwner(
	app: INestApplication,
	{baseCurrency}: {baseCurrency: Account['baseCurrency']},
) {
	const fresh = await createVerifiedAccount(app.getHttpServer(), MAILPIT_API_URL);
	const accounts = app.get<Repository<Account>>(getRepositoryToken(Account));
	await accounts.update({id: fresh.id}, {baseCurrency, baseCurrencyState: baseCurrency ? 'CONFIRMED' : null});
	const owner = await accounts.findOneByOrFail({id: fresh.id});
	const fixtures = new BankingFixtures(app);
	const connection = await fixtures.createConnection(owner);
	const bankAccount = await fixtures.createBankAccount(connection);
	return {owner, agent: fresh.agent, connection, bankAccount};
}

/** What a mocked transaction fetch resolves to: these rows, plus how many unreadable rows the provider sent. */
export function fetchedTransactions(
	transactions: EnableBankingTransaction[],
	unparseableCount = 0,
): EnableBankingTransactionsResult {
	return {transactions, unparseableCount};
}

/** The pending provider deletes whose decrypted reference is `reference`. */
export async function pendingProviderDeletes(
	app: INestApplication,
	reference: string,
): Promise<Array<Omit<PendingProviderDelete, 'reference'>>> {
	const encryption = app.get(BankingEncryptionService);
	const rows = await app
		.get(DataSource)
		.getRepository(PendingProviderDelete)
		.find({order: {createdAt: 'ASC'}});
	return rows
		.filter((row) => encryption.decrypt(row.reference) === reference)
		.map(({reference: _encrypted, ...row}) => row);
}

/** Runs the pending provider delete sweep as if `ahead` milliseconds had passed, so every waiting retry is due. */
export function sweepPendingProviderDeletes(app: INestApplication, ahead = 1_000): Promise<number> {
	return app.get(PendingProviderDeleteService).sweep(new Date(Date.now() + ahead));
}

/** Queues one sweep job on the real pending provider delete queue, for its worker to run. */
export async function queuePendingProviderDeleteSweep(app: INestApplication): Promise<void> {
	await app
		.get<Queue>(getQueueToken(PENDING_PROVIDER_DELETE_QUEUE))
		.add(RETRY_PENDING_PROVIDER_DELETES_JOB, {}, {removeOnComplete: true});
}
