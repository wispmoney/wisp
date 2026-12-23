import {jest} from '@jest/globals';
import {Logger} from '@nestjs/common';
import {BANK_CONNECTION_ERROR_MESSAGES, BankImportSummary} from '@wisp/contracts';
import Redis from 'ioredis';
import {Repository} from 'typeorm';

import {REDIS} from '@core/redis/redis.constants';
import {dateInAppTimeZone, dateInTimeZone} from '@core/time/app-time-zone';
import {addDays} from '@core/time/days';
import {nameBankIdentity} from '@modules/banking/bank-identity';
import {BANK_TRANSACTION_FINANCIAL_EVENT_TYPES} from '@modules/banking/bank-transaction-financial-event';
import type {EnableBankingTransaction} from '@modules/banking/sync/enable-banking.types';

import {type CamtStatement, EXAMPLE_IBAN, camt053} from '../../fixtures/statement-file.fixture';
import {enableFileImportE2e, getApp} from '../../setup/e2e.setup';
import {
	BankProvider,
	authorizeBank,
	bankSession,
	connectBank,
	connectThroughBank,
	connectionsOf,
	enableBankProviderHttpE2e,
	finishedSyncs,
	mockBankProvider,
	refuseSessionClose,
	returnFromBank,
	sampleBalances,
	sampleTransactions,
} from '../../utils/bank-provider';
import {bankRow} from '../../utils/bank-rows';
import {BankingRepositories, bankingRepositories} from '../../utils/banking-repositories';
import {fetchedTransactions, pendingProviderDeletes, sweepPendingProviderDeletes} from '../../utils/banking-utils';
import {deadlockOnce} from '../../utils/deadlock';
import {importFile} from '../../utils/import-utils';
import {createOwner, storeBankData} from '../../utils/owner';
import {refusal} from '../../utils/refusal';
import {holdSyncLease, syncLeaseHeld} from '../../utils/sync-lease';
import {rowLock} from '../../utils/wait-utils';

enableFileImportE2e();
enableBankProviderHttpE2e();

describe('Removing a bank connection', () => {
	let provider: BankProvider;
	let redis: Redis;
	let connectionRows: BankingRepositories['connectionRows'];
	let accountRows: BankingRepositories['accountRows'];
	let transactionRows: BankingRepositories['transactionRows'];
	let syncRuns: BankingRepositories['syncRuns'];
	let balanceRows: BankingRepositories['balanceRows'];

	beforeAll(() => {
		({connectionRows, accountRows, transactionRows, syncRuns, balanceRows} = bankingRepositories());
		redis = getApp().get<Redis>(REDIS);
	});

	beforeEach(async () => {
		jest.restoreAllMocks();
		provider = await mockBankProvider();
	});

	it('rejects destructive removal while synchronization owns the connection lock', async () => {
		const {agent, connection} = await connectBank(provider);
		const other = await createOwner();
		await holdSyncLease(connection.id);

		await other.agent
			.delete(`/bank-connections/${connection.id}`)
			.send({confirmation: 'DELETE'})
			.expect(404, refusal(404, 'connection_not_found'));
		await agent
			.delete(`/bank-connections/${connection.id}`)
			.send({confirmation: 'DELETE'})
			.expect(409, refusal(409, 'sync_running'));
		expect(await connectionRows.findOneBy({id: connection.id})).not.toBeNull();
		expect(provider.deleteSession).not.toHaveBeenCalled();
	});

	it('keeps the connection, its pending re-authorization and a free sync lease when the deletion fails', async () => {
		const {owner, agent, connection} = await connectBank(provider);
		const state = await authorizeBank(agent, provider);
		const [pendingConnection] = await connectionsOf(owner.id, 'PENDING_AUTHORIZATION');
		jest.spyOn(Repository.prototype, 'remove').mockRejectedValueOnce(new Error('deletion failed'));

		await agent.delete(`/bank-connections/${connection.id}`).send({confirmation: 'DELETE'}).expect(500);

		expect(await connectionRows.findOneByOrFail({id: connection.id})).toEqual(connection);
		expect(await connectionRows.findOneByOrFail({id: pendingConnection.id})).toEqual(pendingConnection);
		expect(await redis.exists(`banking:authorization:${state}`)).toBe(1);
		expect(await syncLeaseHeld(connection.id)).toBe(false);
	});

	it('removes the connection after Postgres cancelled the deletion once for a deadlock, closing its session once', async () => {
		const {owner, agent, connection, transactionIds} = await connectBank(provider, {
			accounts: [{transactions: [bankRow('2026-08-11', '-12.00')]}],
		});

		await deadlockOnce(
			{held: rowLock('bank_transactions', transactionIds[0][0]), wanted: rowLock('accounts', owner.id)},
			() => agent.delete(`/bank-connections/${connection.id}`).send({confirmation: 'DELETE'}).expect(204),
		);

		expect(await connectionRows.findOneBy({id: connection.id})).toBeNull();
		expect(provider.deleteSession).toHaveBeenCalledTimes(1);
	});

	it('cancels pending reauthorization before removing its existing connection', async () => {
		const {owner, agent, connection} = await connectBank(provider);
		const state = await authorizeBank(agent, provider);
		const [pendingConnection] = await connectionsOf(owner.id, 'PENDING_AUTHORIZATION');

		await agent.delete(`/bank-connections/${connection.id}`).send({confirmation: 'DELETE'}).expect(204);
		expect(await connectionRows.findOneBy({id: pendingConnection.id})).toMatchObject({
			status: 'CANCELLED',
			authorizationStateHash: null,
		});
		expect(await redis.exists(`banking:authorization:${state}`)).toBe(0);

		await returnFromBank({state, code: 'late-reauthorization-code'}, 'error');
		expect(provider.createSession).not.toHaveBeenCalled();
	});

	it('refuses a re-authorization whose connection is removed while the bank creates its session', async () => {
		const {owner, agent, connection} = await connectBank(provider);
		const state = await authorizeBank(agent, provider);
		const [pendingConnection] = await connectionsOf(owner.id, 'PENDING_AUTHORIZATION');
		provider.createSession.mockImplementationOnce(async () => {
			await agent.delete(`/bank-connections/${connection.id}`).send({confirmation: 'DELETE'}).expect(204);
			return bankSession('provider-session-superseded', [
				{uid: 'provider-account-superseded', identificationHash: 'hash-superseded', currency: 'EUR'},
			]);
		});
		const warn = jest.spyOn(Logger.prototype, 'warn');

		await returnFromBank({state, code: 'superseded-code'}, 'error');

		expect(warn.mock.calls.map(([message]) => String(message))).toContain(
			'Enable Banking authorization failed: authorization_state_state_superseded',
		);
		expect(await connectionRows.findOneBy({id: connection.id})).toBeNull();
		expect(await connectionRows.findOneBy({id: pendingConnection.id})).toMatchObject({
			status: 'CANCELLED',
			providerSessionId: null,
		});
		expect(await connectionsOf(owner.id, 'AUTHORIZED')).toEqual([]);
		expect(await accountRows.count({where: {providerAccountId: 'provider-account-superseded'}})).toBe(0);
		expect(await redis.exists(`banking:authorization:${state}:consumed`)).toBe(1);
	});

	it('cleans all pending reauthorizations when removing an existing connection', async () => {
		const {owner, agent, connection} = await connectBank(provider);
		const states = [await authorizeBank(agent, provider), await authorizeBank(agent, provider)];
		const pendingConnections = await connectionsOf(owner.id, 'PENDING_AUTHORIZATION');
		expect(pendingConnections).toHaveLength(2);
		const indexes = pendingConnections.map(({id}) => `banking:authorization-index:connection:${id}`);
		expect(await redis.exists(...indexes)).toBe(2);

		await agent.delete(`/bank-connections/${connection.id}`).send({confirmation: 'DELETE'}).expect(204);

		expect(await connectionRows.findOneBy({id: connection.id})).toBeNull();
		for (const pendingConnection of pendingConnections) {
			expect(await connectionRows.findOneBy({id: pendingConnection.id})).toMatchObject({
				status: 'CANCELLED',
				authorizationStateHash: null,
			});
		}
		for (const state of states) expect(await redis.exists(`banking:authorization:${state}`)).toBe(0);
		expect(await redis.exists(...indexes)).toBe(0);
	});

	it('removes owned incomplete connections without allowing unauthorized data deletion', async () => {
		const {id: ownerId, agent} = await createOwner();
		await authorizeBank(agent, provider);
		const cancelled = await authorizeBank(agent, provider);
		await returnFromBank({state: cancelled, error: 'access_denied'}, 'cancelled');
		const failed = await authorizeBank(agent, provider);
		await returnFromBank({state: failed, error: 'server_error'}, 'error');

		for (const status of ['PENDING_AUTHORIZATION', 'FAILED', 'CANCELLED'] as const) {
			const incomplete = await connectionsOf(ownerId, status);
			expect(incomplete).toHaveLength(1);
			await agent.delete(`/bank-connections/${incomplete[0].id}`).expect(204);
			expect(await connectionRows.findOneBy({id: incomplete[0].id})).toBeNull();
		}

		const {connectionId} = await storeBankData(agent, {
			status: 'PENDING_AUTHORIZATION',
			accounts: [{name: 'Pending child account'}],
		});
		await agent.delete(`/bank-connections/${connectionId}`).expect(409, refusal(409, 'connection_not_removable'));
		expect(await connectionRows.findOneBy({id: connectionId})).not.toBeNull();
	});

	it.each(['AUTHORIZED', 'EXPIRED'] as const)(
		'revokes the bank consent, then permanently removes an %s connection and cascades its bank data',
		async (status) => {
			const {agent, connection, bankAccount, sessionId, transactionIds} = await connectBank(provider, {
				status,
				syncedAt: '2026-08-26T12:00:00.000Z',
				accounts: [{transactions: [{amount: '-4.00', bookingDate: '2026-08-20'}]}],
			});
			const [[transactionId]] = transactionIds;
			const syncRun = await syncRuns.findOneByOrFail({bankConnection: {id: connection.id}});
			const other = await createOwner();

			await other.agent.delete(`/bank-connections/${connection.id}`).expect(404);
			const unconfirmed = {
				statusCode: 400,
				code: 'removal_unconfirmed',
				message: BANK_CONNECTION_ERROR_MESSAGES.removal_unconfirmed,
			};
			expect((await agent.delete(`/bank-connections/${connection.id}`).expect(400)).body).toEqual(unconfirmed);
			for (const confirmation of ['DELETE ME', 'delete', ' DELETE', 'DELETE '])
				expect(
					(await agent.delete(`/bank-connections/${connection.id}`).send({confirmation}).expect(400)).body,
				).toEqual(unconfirmed);
			expect(await connectionRows.findOneBy({id: connection.id})).not.toBeNull();
			expect(await accountRows.findOneBy({id: bankAccount.id})).not.toBeNull();
			expect(await transactionRows.findOneBy({id: transactionId})).not.toBeNull();
			expect(provider.deleteSession).not.toHaveBeenCalled();

			let connectionExistedAtRevocation = false;
			provider.deleteSession.mockImplementationOnce(async () => {
				connectionExistedAtRevocation = (await connectionRows.findOneBy({id: connection.id})) !== null;
			});
			await agent.delete(`/bank-connections/${connection.id}`).send({confirmation: 'DELETE'}).expect(204);

			expect(provider.deleteSession).toHaveBeenCalledTimes(1);
			expect(provider.deleteSession).toHaveBeenCalledWith(sessionId, expect.any(AbortSignal));
			expect(connectionExistedAtRevocation).toBe(true);

			expect(await connectionRows.findOneBy({id: connection.id})).toBeNull();
			expect(await accountRows.findOneBy({id: bankAccount.id})).toBeNull();
			expect(await transactionRows.findOneBy({id: transactionId})).toBeNull();
			expect(await syncRuns.findOneBy({id: syncRun.id})).toBeNull();
		},
	);

	it.each([
		['the same bank account identity', {identificationHash: 'stable-account-kept'}],
		['another identity but the same IBAN', {identificationHash: 'stable-account-kept-new', iban: EXAMPLE_IBAN}],
	])(
		'keeps a removed bank’s accounts and history as imported files, and connecting the bank again with %s syncs into them',
		async (_, reconnectedAccount) => {
			const timeZone = 'America/New_York';
			const owner = await createOwner({signup: {timeZone}});
			const iban = EXAMPLE_IBAN;
			const [booked, other, , , later] = sampleTransactions('kept').map((row) => ({
				...row,
				balanceAfterAmount: undefined,
				balanceAfterCurrency: undefined,
			}));
			const pending = {
				...other,
				providerTransactionId: 'provider-transaction-kept-pending',
				entryReference: 'provider-entry-kept-pending',
				amount: '9.99',
				description: 'Pending card payment',
				status: 'PDNG',
			};
			const exchangeDebit: EnableBankingTransaction = {
				providerTransactionId: 'provider-transaction-kept-exchange',
				entryReference: 'provider-entry-kept-exchange',
				amount: '20.00',
				currency: 'EUR',
				creditDebitIndicator: 'DBIT',
				status: 'BOOK',
				bookingDate: '2026-08-25',
				valueDate: '2026-08-25',
				description: 'Exchanged to USD',
			};
			provider.getAccountBalances.mockResolvedValue(sampleBalances());
			provider.getAccountTransactions.mockResolvedValue(
				fetchedTransactions([booked, other, pending, exchangeDebit]),
			);

			await connectThroughBank(
				owner.agent,
				provider,
				bankSession('provider-session-kept-first', [
					{
						uid: 'provider-account-kept-first',
						identificationHash: 'stable-account-kept',
						iban,
						currency: 'EUR',
					},
				]),
			);
			const [connection] = await connectionsOf(owner.id, 'AUTHORIZED');
			await finishedSyncs(connection.id);
			const synced = await accountRows.findOneByOrFail({bankConnection: {id: connection.id}});
			expect(synced.bankIdentity).toBe('name:abn amro');
			const bookedRow = await transactionRows.findOneByOrFail({
				bankAccountId: synced.id,
				providerTransactionId: booked.providerTransactionId,
			});
			await owner.agent
				.patch(`/bank-transactions/${bookedRow.id}/category`)
				.send({category: 'GROCERIES'})
				.expect(200);
			expect(synced.currentBalanceAmount).not.toBeNull();
			expect(await transactionRows.countBy({bankAccountId: synced.id})).toBe(4);
			const importStatement = async (statement: CamtStatement) =>
				(await importFile(owner.agent, Buffer.from(camt053([statement])))).body as BankImportSummary;
			const dropStatement = (amount: string, bookingDate: string) =>
				importStatement({iban, entries: [{amount, indicator: 'DBIT', bookingDate, info: 'Example Shop'}]});
			const earlier = await dropStatement('3.00', '2026-08-20');
			const {
				accounts: [dollarAccount],
			} = await importStatement({
				iban: 'GB82WEST12345698765432',
				currency: 'USD',
				servicerBic: 'ABNANL2A',
				closing: '23.00',
				closingDate: '2026-09-01',
				entries: [{amount: '23.00', indicator: 'CRDT', bookingDate: '2026-08-25', info: 'Exchanged to USD'}],
			});
			const exchangeRows = async () =>
				Promise.all([
					transactionRows.findOneByOrFail({
						bankAccountId: synced.id,
						providerTransactionId: exchangeDebit.providerTransactionId,
					}),
					transactionRows.findOneByOrFail({bankAccountId: dollarAccount.id}),
				]);
			const exchangeLabels = async () =>
				(await exchangeRows()).map(({financialEventType, currencyExchangeCounterpartId}) => ({
					financialEventType,
					currencyExchangeCounterpartId,
				}));
			const unpaired = {financialEventType: null, currencyExchangeCounterpartId: null};
			const paired = async () => {
				const [debit, credit] = await exchangeRows();
				const exchange = BANK_TRANSACTION_FINANCIAL_EVENT_TYPES.CURRENCY_EXCHANGE;
				return [
					{financialEventType: exchange, currencyExchangeCounterpartId: credit.id},
					{financialEventType: exchange, currencyExchangeCounterpartId: debit.id},
				];
			};
			expect(await exchangeLabels()).toEqual([unpaired, unpaired]);
			// apps/api/docs/e2e-and-seeding.md, "Reusing test setup": picking the bank through the API pairs the exchange at once, so it is set here to leave the pairing to the removal.
			await accountRows.update(dollarAccount.id, {bankIdentity: nameBankIdentity('ABN AMRO')});

			await owner.agent.delete(`/bank-connections/${connection.id}`).send({keepAccounts: true}).expect(204);

			expect(provider.deleteSession).toHaveBeenCalledWith('provider-session-kept-first', expect.any(AbortSignal));
			expect(await connectionRows.findOneBy({id: connection.id})).toBeNull();
			const kept = await accountRows.findOneOrFail({
				where: {id: synced.id},
				relations: {bankConnection: true},
			});
			expect(kept).toMatchObject({
				bankConnection: {provider: 'file'},
				bankIdentity: 'name:abn amro',
				currentBalanceAmount: synced.currentBalanceAmount,
			});
			expect(await exchangeLabels()).toEqual(await paired());
			const keptRows = await transactionRows.findBy({bankAccountId: synced.id});
			expect(keptRows.map(({providerTransactionId}) => providerTransactionId).sort()).toEqual(
				[
					booked.providerTransactionId,
					other.providerTransactionId,
					pending.providerTransactionId,
					exchangeDebit.providerTransactionId,
					null,
				].sort(),
			);
			expect(keptRows.find(({id}) => id === bookedRow.id)).toMatchObject({
				category: 'GROCERIES',
				categorySource: 'MANUAL',
			});
			expect(await balanceRows.countBy({bankAccountId: synced.id})).toBe(0);
			const listed = (await owner.agent.get('/bank-connections').expect(200)).body as Array<{
				provider: string;
				bankAccounts: Array<{id: string; currentBalanceAmount: string | null; balanceSource: string | null}>;
			}>;
			expect(listed).toEqual([
				expect.objectContaining({
					provider: 'file',
					bankAccounts: expect.arrayContaining([
						expect.objectContaining({
							id: synced.id,
							currentBalanceAmount: synced.currentBalanceAmount,
							balanceSource: 'stated',
						}),
						expect.objectContaining({id: dollarAccount.id}),
					]),
				}),
			]);

			const listedImports = (await owner.agent.get('/bank-imports').expect(200)).body as {
				imports: Array<{id: string}>;
			};
			expect(listedImports.imports.map(({id}) => id)).toContain(earlier.id);
			await owner.agent.delete(`/bank-imports/${earlier.id}`).expect(204);
			expect(await transactionRows.countBy({bankAccountId: synced.id, importId: earlier.id})).toBe(0);
			expect(await accountRows.findOneByOrFail({id: synced.id})).toMatchObject({
				bankIdentity: 'name:abn amro',
			});

			const dropped = await dropStatement('7.00', '2026-09-01');
			const keptBalanceDay = (await accountRows.findOneByOrFail({id: synced.id}))
				.balanceUpdatedAt!.toISOString()
				.slice(0, 10);
			expect(dropped.accounts.map(({id}) => id)).toEqual([synced.id]);
			const importedRow = await transactionRows.findOneByOrFail({
				bankAccountId: synced.id,
				importId: dropped.id,
			});
			expect(await exchangeLabels()).toEqual(await paired());
			const dollarsBefore = await accountRows.findOneByOrFail({id: dollarAccount.id});
			expect(dollarsBefore.balanceUpdatedAt).not.toBeNull();

			let releaseSync = () => {};
			const syncReleased = new Promise<void>((resolve) => (releaseSync = resolve));
			provider.getAccountTransactions.mockImplementation(async () => {
				await syncReleased;
				return fetchedTransactions([booked, other, later, exchangeDebit]);
			});
			try {
				await connectThroughBank(
					owner.agent,
					provider,
					bankSession(
						'provider-session-kept-again',
						[{uid: 'provider-account-kept-again', currency: 'EUR', ...reconnectedAccount}],
						`${addDays(dateInAppTimeZone(new Date()), 180)}T00:00:00.000Z`,
					),
				);
				expect(await exchangeLabels()).toEqual([unpaired, unpaired]);
				const {balanceUpdatedAt} = await accountRows.findOneByOrFail({id: synced.id});
				expect(dateInTimeZone(balanceUpdatedAt!, timeZone)).toBe(keptBalanceDay);
				expect(await accountRows.findOneByOrFail({id: dollarAccount.id})).toMatchObject({
					balanceUpdatedAt: dollarsBefore.balanceUpdatedAt,
				});
			} finally {
				releaseSync();
			}
			const [reconnected] = (await connectionsOf(owner.id, 'AUTHORIZED')).filter(
				({provider: source}) => source !== 'file',
			);
			await finishedSyncs(reconnected.id);
			expect(await accountRows.countBy({bankConnection: {accountId: owner.id}})).toBe(2);
			expect(
				await accountRows.findOneOrFail({where: {id: synced.id}, relations: {bankConnection: true}}),
			).toMatchObject({
				bankConnection: {id: reconnected.id},
				bankIdentity: 'name:abn amro',
				iban,
			});
			const resynced = await transactionRows.findBy({bankAccountId: synced.id});
			expect(resynced.map(({providerTransactionId}) => providerTransactionId).sort()).toEqual(
				[
					booked.providerTransactionId,
					other.providerTransactionId,
					later.providerTransactionId,
					exchangeDebit.providerTransactionId,
					null,
				].sort(),
			);
			expect(resynced.map(({id}) => id)).toContain(importedRow.id);
			expect(resynced.find(({id}) => id === bookedRow.id)).toMatchObject({categorySource: 'MANUAL'});
		},
		30_000,
	);

	it('removes the connection when the provider refuses to close its consent, and a later sweep closes it', async () => {
		const {agent, connection, bankAccount, sessionId} = await connectBank(provider);
		const transport = refuseSessionClose(
			provider,
			{error: 'INTERNAL_ERROR', message: 'Example provider failure'},
			503,
		);
		const warn = jest.spyOn(Logger.prototype, 'warn');

		await agent.delete(`/bank-connections/${connection.id}`).send({confirmation: 'DELETE'}).expect(204);

		expect(transport).toHaveBeenCalledTimes(1);
		expect(String(transport.mock.calls[0][0])).toBe(`https://provider.example.test/sessions/${sessionId}`);
		expect(await connectionRows.findOneBy({id: connection.id})).toBeNull();
		expect(await accountRows.findOneBy({id: bankAccount.id})).toBeNull();
		const logged = warn.mock.calls.map(([message]) => String(message));
		expect(logged).toContain('Bank consent revocation failed: provider_refused (HTTP 503)');
		expect(logged.join('\n')).not.toContain(sessionId);
		expect(logged.join('\n')).not.toContain('Example provider failure');
		expect(await pendingProviderDeletes(getApp(), sessionId)).toEqual([
			expect.objectContaining({provider: 'enable-banking', kind: 'session', tries: 0, givenUpAt: null}),
		]);
		transport.mockRestore();
		provider.deleteSession.mockReset().mockResolvedValue(undefined);
		await sweepPendingProviderDeletes(getApp());

		expect(provider.deleteSession).toHaveBeenCalledWith(sessionId, expect.any(AbortSignal));
		expect(await pendingProviderDeletes(getApp(), sessionId)).toEqual([]);
	});

	it('removes the pending authorization state with an incomplete connection', async () => {
		const {id: ownerId, agent} = await createOwner();
		const state = await authorizeBank(agent, provider);
		const [pendingConnection] = await connectionsOf(ownerId, 'PENDING_AUTHORIZATION');
		const stateKey = `banking:authorization:${state}`;

		expect(await redis.exists(stateKey)).toBe(1);
		await agent.delete(`/bank-connections/${pendingConnection.id}`).expect(204);
		expect(await redis.exists(stateKey)).toBe(0);
		expect(await connectionRows.findOneBy({id: pendingConnection.id})).toBeNull();
	});
});
