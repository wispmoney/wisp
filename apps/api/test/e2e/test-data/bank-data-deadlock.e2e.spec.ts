import {jest} from '@jest/globals';
import type {TestBankTransactionInput} from '@wisp/contracts';
import {EventEmitter, once} from 'node:events';

import {bankRow} from '../../utils/bank-rows';
import {bankingRepositories} from '../../utils/banking-repositories';
import {deadlockOnce} from '../../utils/deadlock';
import {haveRates} from '../../utils/fx-rates';
import {storedRow} from '../../utils/named-rows';
import {createOwner, storeBankData} from '../../utils/owner';
import {aroundQuery} from '../../utils/query-utils';
import {rowLock} from '../../utils/wait-utils';

describe('Test-mode bank data in a deadlock', () => {
	afterEach(() => jest.restoreAllMocks());

	it.each<{update: string; sql: string; overrides: Partial<TestBankTransactionInput>; saved: object}>([
		{
			update: 'the category results',
			sql: '"categoryAppliedInputHash" = "categoryInputHash"',
			overrides: {},
			saved: {category: 'SHOPPING', categoryStatus: 'COMPLETED'},
		},
		{
			update: 'the unfinished states',
			sql: 'AND "categoryStatus" = ',
			overrides: {category: null, categoryStatus: 'PENDING'},
			saved: {category: null, categoryStatus: 'PENDING'},
		},
	])('stores $update after Postgres cancelled their update once', async ({sql, overrides, saved}) => {
		const {id: accountId, agent} = await createOwner();
		const update = new EventEmitter();
		const reached = once(update, 'reached');
		aroundQuery(sql, {
			before: async () => {
				update.emit('reached');
				await once(update, 'goOn');
			},
		});
		const storing = storeBankData(agent, {
			accounts: [{transactions: [bankRow('2026-08-11', '-12.00', overrides)]}],
		});
		await reached;
		const {id} = await bankingRepositories().transactionRows.findOneByOrFail({
			bankAccount: {bankConnection: {accountId}},
		});

		await deadlockOnce(
			{
				held: rowLock('bank_transactions', id),
				wanted: ['LOCK TABLE "bank_transactions" IN SHARE MODE'],
			},
			() => {
				update.emit('goOn');
				return storing;
			},
		);

		expect(await storedRow(id)).toMatchObject(saved);
	});

	it('converts the amounts after Postgres cancelled the write once', async () => {
		const {
			id: ownerId,
			agent,
			bankData,
		} = await createOwner({
			bankData: [
				{accounts: [{}]},
				{accounts: [{currency: 'USD', transactions: [bankRow('2026-08-11', '-10.00')]}]},
			],
		});
		await agent.put('/reporting-currency').send({currency: 'EUR'}).expect(200);
		const [id] = bankData[1].bankAccounts[0].transactionIds;
		await haveRates('USD', {'2026-08-11': '0.8'});

		await deadlockOnce(
			{
				held: rowLock('bank_transactions', id),
				wanted: [`SELECT pg_advisory_xact_lock(hashtext('reporting-currency:' || $1))`, ownerId],
			},
			() => storeBankData(agent, {accounts: [{}]}),
		);

		expect(await storedRow(id)).toMatchObject({baseAmountMethod: 'ECB', baseAmountRateDate: '2026-08-11'});
	});
});
