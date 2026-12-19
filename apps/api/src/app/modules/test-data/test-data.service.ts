import {Injectable} from '@nestjs/common';
import {ModuleRef} from '@nestjs/core';
import type {
	TestBankAccountInput,
	TestBankDataRequest,
	TestBankDataResponse,
	TestBankTransactionInput,
	TestMerchantInput,
} from '@wisp/contracts';
import {createHash} from 'node:crypto';
import {DataSource} from 'typeorm';

import {Account} from '@modules/account/account.entity';
import {BankAccount} from '@modules/banking/bank-account.entity';
import {BankConnection} from '@modules/banking/bank-connection.entity';
import {BANK_TRANSACTION_TYPES} from '@modules/banking/bank-transaction-type';
import {BankTransaction} from '@modules/banking/bank-transaction.entity';
import {createBankTransactionCategorizationInputHash} from '@modules/banking/categorization/bank-transaction-categorization-input';
import {getMerchantKeyName} from '@modules/banking/categorization/bank-transaction-merchant-key';
import {convertOwnerAmounts} from '@modules/banking/converted-amounts';
import {MerchantLogo} from '@modules/banking/merchant-logos/merchant-logo.entity';
import {Merchant} from '@modules/banking/merchant-logos/merchant.entity';
import {lockReportingCurrencyForAmountWrites} from '@modules/banking/reporting-currency';
import {
	BANK_CONNECTION_PROVIDERS,
	BANK_SYNC_STATUSES,
	FILE_CONNECTION_ASPSP,
} from '@modules/banking/services/banking-sync.constants';
import {DerivedDataRefreshService} from '@modules/banking/services/derived-data-refresh.service';
import {BankTransactionTag} from '@modules/banking/tags/bank-transaction-tag.entity';
import {Tag} from '@modules/banking/tags/tag.entity';
import {BankImport} from '@modules/file-import/bank-import.entity';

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
		const syncedAt = request.syncedAt === null ? null : new Date(request.syncedAt ?? Date.now());
		const connection = await fixtures.createConnection(
			{id: ownerId},
			request.statementFiles
				? {
						provider: BANK_CONNECTION_PROVIDERS.FILE,
						aspspName: FILE_CONNECTION_ASPSP.name,
						aspspCountry: FILE_CONNECTION_ASPSP.country,
						syncStatus: BANK_SYNC_STATUSES.IDLE,
						consentValidUntil: null,
					}
				: {
						lastSyncedAt: syncedAt,
						...(request.bankName === undefined ? {} : {aspspName: request.bankName}),
						...(request.bankCountry === undefined ? {} : {aspspCountry: request.bankCountry}),
						...(request.status === undefined ? {} : {status: request.status}),
						...(request.syncStatus === undefined ? {} : {syncStatus: request.syncStatus}),
						...(request.consentValidUntil === undefined
							? {}
							: {consentValidUntil: new Date(request.consentValidUntil)}),
					},
		);
		if (!request.statementFiles && syncedAt)
			await fixtures.createSyncRun(connection, {startedAt: syncedAt, finishedAt: syncedAt});
		const bankAccounts = [];
		for (const input of request.accounts) {
			const bankAccount = await fixtures.createBankAccount(connection, accountValues(input, syncedAt));
			const transactions = await fixtures.createTransactions(
				bankAccount,
				(input.transactions ?? []).map(
					({amount, bookingDate, pending, tags: _tags, merchant: _merchant, ...stored}) => ({
						amount,
						bookingDate,
						valueDate: bookingDate,
						creditDebitIndicator: amount.startsWith('-') ? ('DBIT' as const) : ('CRDT' as const),
						transactionStatus: pending ? 'PDNG' : 'BOOK',
						transactionType: BANK_TRANSACTION_TYPES.OTHER,
						currency: bankAccount.currency,
						...stored,
					}),
				),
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
			await this.identifyMerchants(
				ownerId,
				transactions.map(({merchantKey}, index) => ({
					merchantKey,
					merchant: input.transactions![index].merchant,
				})),
			);
			if (input.importedAt !== undefined)
				await this.recordImport(
					ownerId,
					connection,
					bankAccount,
					transactions.length,
					new Date(input.importedAt),
				);
			bankAccounts.push({id: bankAccount.id, transactionIds: transactions.map(({id}) => id)});
		}

		const writtenIds = bankAccounts.flatMap(({transactionIds}) => transactionIds);
		await this.derivedDataRefresh.refresh(ownerId, {kind: 'sync-write', writtenIds, formerCounterpartIds: []});
		await this.convertAmounts(ownerId);
		return {connectionId: connection.id, bankAccounts};
	}

	private async recordImport(
		ownerId: Account['id'],
		connection: BankConnection,
		bankAccount: BankAccount,
		rows: number,
		createdAt: Date,
	): Promise<void> {
		await this.dataSource.getRepository(BankImport).insert({
			accountId: ownerId,
			bankConnectionId: connection.id,
			fileHash: createHash('sha256').update(bankAccount.id).digest('hex'),
			format: 'csv',
			filesCount: 1,
			rowsParsed: rows,
			rowsAdded: rows,
			rowsAlreadyPresent: 0,
			bankAccountIds: [bankAccount.id],
			createdBankAccountIds: [bankAccount.id],
			createdAt,
		});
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

	private async identifyMerchants(
		ownerId: Account['id'],
		rows: Array<{merchantKey: string | null; merchant?: TestMerchantInput}>,
	): Promise<void> {
		const logos = this.dataSource.getRepository(MerchantLogo);
		const merchants = this.dataSource.getRepository(Merchant);
		for (const {merchantKey, merchant} of rows) {
			const key = getMerchantKeyName(merchantKey);
			if (!merchant || !key) continue;
			const domain = `${merchant.brand.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.example.test`;
			if (merchant.logo) {
				const image = Buffer.from(merchant.logo, 'base64');
				await logos.upsert(
					{
						domain,
						status: 'READY',
						image,
						version: createHash('sha256').update(image).digest('hex'),
						siteNames: [merchant.brand],
						homepageLoaded: true,
						sourceSize: 128,
						retryAfter: new Date(0),
					},
					['domain'],
				);
			}
			const logo = await logos.findOneBy({domain});
			await merchants.upsert(
				{
					accountId: ownerId,
					key,
					status: 'IDENTIFIED',
					kind: 'BUSINESS',
					brand: merchant.brand,
					domain,
					domainConfident: true,
					logoId: logo?.id ?? null,
				},
				['accountId', 'key'],
			);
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

function accountValues(
	{transactions: _transactions, balance, hidden, ...values}: TestBankAccountInput,
	syncedAt: Date | null,
) {
	return {
		...Object.fromEntries(Object.entries(values).filter(([, value]) => value !== undefined)),
		...(balance === undefined
			? {}
			: {currentBalanceAmount: balance, currentBalanceType: 'AVAILABLE', balanceUpdatedAt: syncedAt}),
		...(hidden === undefined ? {} : {isHidden: hidden}),
	};
}
