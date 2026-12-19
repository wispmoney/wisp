import {Injectable} from '@nestjs/common';
import {ModuleRef} from '@nestjs/core';
import type {
	TestBankAccountInput,
	TestBankDataRequest,
	TestBankDataResponse,
	TestBankTransactionInput,
} from '@wisp/contracts';
import {DataSource} from 'typeorm';

import {Account} from '@modules/account/account.entity';
import {BANK_TRANSACTION_TYPES} from '@modules/banking/bank-transaction-type';
import {BankTransaction} from '@modules/banking/bank-transaction.entity';
import {createBankTransactionCategorizationInputHash} from '@modules/banking/categorization/bank-transaction-categorization-input';
import {convertOwnerAmounts} from '@modules/banking/converted-amounts';
import {lockReportingCurrencyForAmountWrites} from '@modules/banking/reporting-currency';
import {DerivedDataRefreshService} from '@modules/banking/services/derived-data-refresh.service';
import {BankTransactionTag} from '@modules/banking/tags/bank-transaction-tag.entity';
import {Tag} from '@modules/banking/tags/tag.entity';

import {BankingFixtures} from '../../../../scripts/seed-data/banking-fixtures';

@Injectable()
export class TestDataService {
	constructor(
		private readonly moduleRef: ModuleRef,
		private readonly dataSource: DataSource,
		private readonly derivedDataRefresh: DerivedDataRefreshService,
	) {}

	async createBankData(ownerId: Account['id'], request: TestBankDataRequest): Promise<TestBankDataResponse> {
		const fixtures = new BankingFixtures({get: (token) => this.moduleRef.get(token, {strict: false})});
		const syncedAt = new Date();
		const connection = await fixtures.createConnection(
			{id: ownerId},
			{
				lastSyncedAt: syncedAt,
				...(request.bankName === undefined ? {} : {aspspName: request.bankName}),
				...(request.bankCountry === undefined ? {} : {aspspCountry: request.bankCountry}),
			},
		);
		await fixtures.createSyncRun(connection, {startedAt: syncedAt, finishedAt: syncedAt});
		const bankAccounts = [];
		for (const input of request.accounts) {
			const bankAccount = await fixtures.createBankAccount(connection, accountValues(input));
			const transactions = await fixtures.createTransactions(
				bankAccount,
				(input.transactions ?? []).map(({amount, bookingDate, pending, tags: _tags, ...stored}) => ({
					amount,
					bookingDate,
					valueDate: bookingDate,
					creditDebitIndicator: amount.startsWith('-') ? ('DBIT' as const) : ('CRDT' as const),
					transactionStatus: pending ? 'PDNG' : 'BOOK',
					transactionType: BANK_TRANSACTION_TYPES.OTHER,
					...stored,
				})),
			);
			await this.dataSource
				.createQueryBuilder()
				.update(BankTransaction)
				.set({categoryInputHash: () => 'CAST(:hashes AS jsonb) ->> CAST("id" AS text)'})
				.whereInIds(transactions.map(({id}) => id))
				.setParameter(
					'hashes',
					JSON.stringify(
						Object.fromEntries(
							transactions.map((transaction) => [
								transaction.id,
								createBankTransactionCategorizationInputHash({
									...transaction,
									bankAccount: {...bankAccount, bankConnection: connection},
								}),
							]),
						),
					),
				)
				.execute();
			await this.tagTransactions(
				ownerId,
				transactions.map(({id}, index) => ({id, tags: input.transactions![index].tags ?? []})),
			);
			bankAccounts.push({id: bankAccount.id, transactionIds: transactions.map(({id}) => id)});
		}

		const writtenIds = bankAccounts.flatMap(({transactionIds}) => transactionIds);
		await this.derivedDataRefresh.refresh(ownerId, {kind: 'sync-write', writtenIds, formerCounterpartIds: []});
		await this.convertAmounts(ownerId);
		return {connectionId: connection.id, bankAccounts};
	}

	private async tagTransactions(
		ownerId: Account['id'],
		rows: Array<{id: string; tags: NonNullable<TestBankTransactionInput['tags']>}>,
	): Promise<void> {
		const tags = this.dataSource.getRepository(Tag);
		for (const {id, tags: wanted} of rows) {
			for (const {name, color} of wanted) {
				const tag =
					(await tags.findOneBy({accountId: ownerId, name})) ??
					(await tags.save({accountId: ownerId, name, color}));
				await this.dataSource.getRepository(BankTransactionTag).insert({transactionId: id, tagId: tag.id});
			}
		}
	}

	private async convertAmounts(ownerId: Account['id']): Promise<void> {
		await this.dataSource.transaction(async (manager) => {
			await lockReportingCurrencyForAmountWrites(manager, ownerId);
			const owner = await manager.getRepository(Account).findOneByOrFail({id: ownerId});
			if (!owner.baseCurrency) return;
			await convertOwnerAmounts(manager, ownerId, owner.baseCurrency);
			await manager
				.getRepository(Account)
				.update({id: ownerId}, {baseAmountsRevision: owner.baseCurrencyRevision});
		});
	}
}

function accountValues({transactions: _transactions, ...values}: TestBankAccountInput) {
	return Object.fromEntries(Object.entries(values).filter(([, value]) => value !== undefined));
}
