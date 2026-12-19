import {Injectable} from '@nestjs/common';
import {ModuleRef} from '@nestjs/core';
import type {TestBankAccountInput, TestBankDataRequest, TestBankDataResponse} from '@wisp/contracts';
import {DataSource} from 'typeorm';

import {Account} from '@modules/account/account.entity';
import {BANK_TRANSACTION_TYPES} from '@modules/banking/bank-transaction-type';
import {BankTransaction} from '@modules/banking/bank-transaction.entity';
import {createBankTransactionCategorizationInputHash} from '@modules/banking/categorization/bank-transaction-categorization-input';
import {convertOwnerAmounts} from '@modules/banking/converted-amounts';
import {lockReportingCurrencyForAmountWrites} from '@modules/banking/reporting-currency';
import {DerivedDataRefreshService} from '@modules/banking/services/derived-data-refresh.service';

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
		const connection = await fixtures.createConnection(
			{id: ownerId},
			{lastSyncedAt: new Date(), ...(request.bankName === undefined ? {} : {aspspName: request.bankName})},
		);
		const bankAccounts = [];
		for (const input of request.accounts) {
			const bankAccount = await fixtures.createBankAccount(connection, accountValues(input));
			const transactions = await fixtures.createTransactions(
				bankAccount,
				(input.transactions ?? []).map(({amount, bookingDate, pending, ...stored}) => ({
					amount,
					bookingDate,
					valueDate: bookingDate,
					creditDebitIndicator: amount.startsWith('-') ? ('DBIT' as const) : ('CRDT' as const),
					transactionStatus: pending ? 'PDNG' : 'BOOK',
					transactionType: BANK_TRANSACTION_TYPES.OTHER,
					...stored,
				})),
			);
			await this.dataSource.getRepository(BankTransaction).save(
				transactions.map((transaction) => ({
					id: transaction.id,
					categoryInputHash: createBankTransactionCategorizationInputHash({
						...transaction,
						bankAccount: {...bankAccount, bankConnection: connection},
					}),
				})),
			);
			bankAccounts.push({id: bankAccount.id, transactionIds: transactions.map(({id}) => id)});
		}

		const writtenIds = bankAccounts.flatMap(({transactionIds}) => transactionIds);
		await this.derivedDataRefresh.refresh(ownerId, {kind: 'sync-write', writtenIds, formerCounterpartIds: []});
		await this.convertAmounts(ownerId);
		return {connectionId: connection.id, bankAccounts};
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
