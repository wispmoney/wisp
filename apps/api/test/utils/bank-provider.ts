import {jest} from '@jest/globals';
import Redis from 'ioredis';
import {randomUUID} from 'node:crypto';
import request from 'supertest';
import TestAgent from 'supertest/lib/agent';
import {DataSource} from 'typeorm';

import {REDIS} from '@core/redis/redis.constants';
import {BankAccount} from '@modules/banking/bank-account.entity';
import {BankConnection} from '@modules/banking/bank-connection.entity';
import {BankConnectionCallbackResult} from '@modules/banking/connections/bank-connection-callback-result';
import {BankingEncryptionService} from '@modules/banking/connections/banking-encryption.service';
import {BankingSyncService} from '@modules/banking/sync/banking-sync.service';
import {EnableBankingClient} from '@modules/banking/sync/enable-banking.client';
import type {
	EnableBankingBalance,
	EnableBankingSession,
	EnableBankingTransaction,
} from '@modules/banking/sync/enable-banking.types';

import {getApp} from '../setup/e2e.setup';
import {fetchedTransactions} from './banking-utils';

export const PROVIDER_BANK = {name: 'ABN AMRO', country: 'NL'};

export type BankProvider = Awaited<ReturnType<typeof mockBankProvider>>;

export async function mockBankProvider() {
	await getApp().get<Redis>(REDIS).del(`banking:aspsp-catalog:${PROVIDER_BANK.country}`);
	const client = getApp().get(EnableBankingClient);
	const accountIdsBySession = new Map<string, string[]>();
	const sessionsByCode = new Map<string, EnableBankingSession>();
	return {
		accountIdsBySession,
		sessionsByCode,
		getAspsps: jest
			.spyOn(client, 'getAspsps')
			.mockResolvedValue([{...PROVIDER_BANK, maximumConsentValiditySeconds: 90 * 86_400}]),
		startAuthorization: jest.spyOn(client, 'startAuthorization').mockImplementation(async () => ({
			url: 'https://auth.example.test/authorize',
			authorizationId: randomUUID(),
		})),
		createSession: jest.spyOn(client, 'createSession').mockImplementation(async (code) => {
			const session = sessionsByCode.get(code);
			if (!session) throw new Error(`No session for code ${code}.`);
			return session;
		}),
		getSessionAccounts: jest.spyOn(client, 'getSessionAccounts').mockImplementation(async (sessionId) => ({
			status: 'AUTHORIZED',
			accountIds: accountIdsBySession.get(sessionId) ?? [],
		})),
		getAccountBalances: jest.spyOn(client, 'getAccountBalances').mockResolvedValue([]),
		getAccountTransactions: jest
			.spyOn(client, 'getAccountTransactions')
			.mockImplementation(async () => fetchedTransactions([])),
		deleteSession: jest.spyOn(client, 'deleteSession').mockResolvedValue(undefined),
	};
}

export async function authorizeBank(agent: TestAgent, provider: BankProvider): Promise<string> {
	const {name: aspspName, country: aspspCountry} = PROVIDER_BANK;
	await agent.post('/bank-connections/authorize').send({aspspName, aspspCountry}).expect(201);
	return provider.startAuthorization.mock.calls.at(-1)![0].state;
}

export function returnFromBank(query: Record<string, string | undefined>, result: BankConnectionCallbackResult) {
	return request(getApp().getHttpServer())
		.get('/bank-connections/callback')
		.query(query)
		.expect(302)
		.expect('Location', `http://localhost:5173/accounts?result=${result}`);
}

export async function openBankSession(
	provider: BankProvider,
	connectionId: BankConnection['id'],
	{sessionId = `session-${randomUUID()}`, due = true}: {sessionId?: string; due?: boolean} = {},
): Promise<{sessionId: string; providerAccountIds: string[]}> {
	const dataSource = getApp().get(DataSource);
	// apps/api/docs/e2e-and-seeding.md, "Reusing test setup": the route can't store a bank's session or a due sync, so they are set here.
	await dataSource.getRepository(BankConnection).update(connectionId, {
		providerSessionId: getApp().get(BankingEncryptionService).encrypt(sessionId),
		...(due ? {nextSyncAt: new Date(Date.now() - 60_000)} : {}),
	});
	const bankAccounts = await dataSource
		.getRepository(BankAccount)
		.find({where: {bankConnection: {id: connectionId}}, order: {createdAt: 'ASC'}});
	const providerAccountIds = bankAccounts.map(({providerAccountId}) => providerAccountId);
	provider.accountIdsBySession.set(sessionId, providerAccountIds);
	return {sessionId, providerAccountIds};
}

export async function synchronizeDue(connectionId: BankConnection['id']) {
	await getApp()
		.get(DataSource)
		.getRepository(BankConnection)
		.update(connectionId, {nextSyncAt: new Date(Date.now() - 1), syncStatus: 'QUEUED'});
	return getApp().get(BankingSyncService).synchronizeAutomatically(connectionId);
}

export function sampleBalances(): EnableBankingBalance[] {
	return [
		{
			name: 'Available balance',
			balanceType: 'AVAILABLE',
			amount: '123.45',
			currency: 'EUR',
			lastChangeDateTime: '2026-08-26T12:00:00.000Z',
			referenceDate: '2026-08-26',
			lastCommittedTransaction: 'provider-entry-sync-last',
		},
		{
			name: 'Booked balance',
			balanceType: 'BOOKED',
			amount: '120.00',
			currency: 'EUR',
			referenceDate: '2026-08-26',
		},
	];
}

export function sampleTransactions(prefix: string): EnableBankingTransaction[] {
	return Array.from({length: 5}, (_, index) => ({
		providerTransactionId: `provider-transaction-${prefix}-${index}`,
		entryReference: `provider-entry-${prefix}-${index}`,
		merchantCategoryCode: '5411',
		amount: index === 0 ? '12.50' : '4.00',
		currency: 'EUR',
		creditDebitIndicator: index === 0 ? 'DBIT' : 'CRDT',
		status: 'BOOK',
		bookingDate: `2026-08-${String(26 - index).padStart(2, '0')}`,
		valueDate: `2026-08-${String(26 - index).padStart(2, '0')}`,
		description: `Provider description ${index}`,
		counterpartyName: `Counterparty ${index}`,
		remittanceInformation: `Payment ${index}`,
		transactionDate: index === 0 ? '2026-08-24' : `2026-08-${String(26 - index).padStart(2, '0')}`,
		bankTransactionCode: index === 0 ? 'PMNT' : undefined,
		bankTransactionSubCode: index === 0 ? 'CARD' : undefined,
		bankTransactionDescription: index === 0 ? 'Card payment' : undefined,
		balanceAfterAmount: index === 0 ? '110.95' : undefined,
		balanceAfterCurrency: index === 0 ? 'EUR' : undefined,
		instructedAmount: index === 0 ? '12.00' : undefined,
		instructedCurrency: index === 0 ? 'USD' : undefined,
		exchangeRate: index === 0 ? '0.9234' : undefined,
		exchangeRateUnitCurrency: index === 0 ? 'USD' : undefined,
		exchangeRateType: index === 0 ? 'SPOT' : undefined,
		referenceNumber: index === 0 ? 'reference-sync-0' : undefined,
		referenceNumberScheme: index === 0 ? 'RF' : undefined,
	}));
}
