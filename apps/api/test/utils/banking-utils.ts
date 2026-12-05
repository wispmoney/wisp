import {jest} from '@jest/globals';
import {getQueueToken} from '@nestjs/bullmq';
import {INestApplication} from '@nestjs/common';
import {getRepositoryToken} from '@nestjs/typeorm';
import {Queue} from 'bullmq';
import {DataSource, Repository} from 'typeorm';

import {PENDING_PROVIDER_DELETE_QUEUE, RETRY_PENDING_PROVIDER_DELETES_JOB} from '@core/queue/queue.constants';
import {Clock} from '@core/time/clock';
import {Account} from '@modules/account/account.entity';
import {EnableBankingTransaction, EnableBankingTransactionsResult} from '@modules/banking/enable-banking.types';
import {PendingProviderDelete} from '@modules/banking/pending-provider-delete.entity';
import {CONSENT_REVOCATION_TIMEOUT_MS} from '@modules/banking/services/banking-consent-revocation.service';
import {BankingEncryptionService} from '@modules/banking/services/banking-encryption.service';

import {BankingFixtures} from '../../scripts/seed-data/banking-fixtures';
import {createVerifiedAccount} from './auth-utils';
import {MAILPIT_API_URL} from './email-utils';
import {waitFor} from './wait-utils';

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

/**
 * Runs one pending provider delete sweep through the real queue and worker, with the clock `ahead` milliseconds on: by
 * default just past a new row's first wait.
 */
export async function sweepPendingProviderDeletes(
	app: INestApplication,
	ahead = CONSENT_REVOCATION_TIMEOUT_MS + 1_000,
): Promise<Date> {
	const sweptAt = new Date(Date.now() + ahead);
	const now = jest.spyOn(app.get(Clock), 'now').mockReturnValue(sweptAt);
	try {
		const job = await app
			.get<Queue>(getQueueToken(PENDING_PROVIDER_DELETE_QUEUE))
			.add(RETRY_PENDING_PROVIDER_DELETES_JOB, {}, {removeOnComplete: 100, removeOnFail: 100});
		const state = await waitFor(
			() => job.getState(),
			(current) => current === 'completed' || current === 'failed',
			20_000,
		);
		if (state !== 'completed') throw new Error(`The pending provider delete sweep ended ${state}.`);
		return sweptAt;
	} finally {
		now.mockRestore();
	}
}
