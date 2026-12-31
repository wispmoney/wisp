import {Injectable} from '@nestjs/common';
import {type ExampleAccount, type ExampleTransaction, exampleAccount} from '@wisp/contracts';
import {createHash} from 'node:crypto';
import type {EntityManager} from 'typeorm';

import {Account} from '@modules/account/account.entity';
import {endSetupWithData} from '@modules/account/first-setup';
import {BankTransactionAmountConversionService} from '@modules/banking/amount-conversion/bank-transaction-amount-conversion.service';
import {BankAccount} from '@modules/banking/bank-account.entity';
import {BankConnection} from '@modules/banking/bank-connection.entity';
import {namedBank} from '@modules/banking/bank-identity';
import {BankTransaction} from '@modules/banking/bank-transaction.entity';
import {ruleCategoryValues} from '@modules/banking/categorization/category-fields';
import {fileAccountProviderId, fileIdentificationHash} from '@modules/banking/connections/file-connection';
import {DerivedDataRefreshService} from '@modules/banking/derived-data-refresh.service';
import {MerchantLogoService} from '@modules/banking/merchant-logos/merchant-logo.service';
import {ownedBankAccountSql} from '@modules/banking/owned-rows-sql';
import {BankTransactionTag} from '@modules/banking/tags/bank-transaction-tag.entity';
import {Tag} from '@modules/banking/tags/tag.entity';
import {
	type AccountHistoryWrite,
	AccountHistoryWriterService,
} from '@modules/banking/transactions/account-history-writer.service';
import type {BankTransactionInput} from '@modules/banking/transactions/bank-transaction-persistence.service';
import {BankImport} from '@modules/file-import/importing/bank-import.entity';

import {ExampleAccountRefusedError} from './errors/example-account-refused.error';

const CATEGORY_PROVIDER = 'example-account';
const CATEGORY_RULE_VERSION = 'example-account-v1';

type LoadedRow = {id: string; row: ExampleTransaction};

@Injectable()
export class ExampleAccountService {
	constructor(
		private readonly historyWriter: AccountHistoryWriterService,
		private readonly derivedDataRefresh: DerivedDataRefreshService,
		private readonly amountConversion: BankTransactionAmountConversionService,
		private readonly merchantLogos: MerchantLogoService,
	) {}

	async load(ownerId: Account['id'], lastDay: string): Promise<{transactionsAdded: number}> {
		const example = exampleAccount(lastDay);
		const {writtenIds, pendingLogoIds} = await this.historyWriter.write(
			ownerId,
			{fileConnection: 'create'},
			async (write) => {
				const connection = write.fileConnection;
				if (!connection) throw new ExampleAccountRefusedError('no-account');
				await refuseAccountWithData(write.manager, ownerId);
				const rows: LoadedRow[] = [];
				const firstCreatedAt = Date.now();
				for (const [index, account] of example.accounts.entries()) {
					const createdAt = new Date(firstCreatedAt + index);
					rows.push(...(await this.addAccount(write, connection, example, account, createdAt)));
				}
				await storeCategories(write, rows);
				await storeNotes(write, rows);
				await storeTags(write, example.tags, rows);
				const pendingLogoIds = await this.merchantLogos.addKnownMerchants(
					write.manager,
					ownerId,
					example.merchants,
				);
				await endSetupWithData(write.manager, ownerId, new Date());
				return {writtenIds: rows.map(({id}) => id), pendingLogoIds};
			},
		);
		await this.merchantLogos.enqueueLogosSafely(pendingLogoIds);
		await this.derivedDataRefresh.refresh(ownerId, {kind: 'file-write', writtenIds});
		await this.amountConversion.convertOwner(ownerId);
		return {transactionsAdded: writtenIds.length};
	}

	private async addAccount(
		write: AccountHistoryWrite,
		connection: BankConnection,
		{bankName, firstDay, lastDay, transactions}: ExampleAccount,
		{key, name, cashAccountType, currency, closingBalance}: ExampleAccount['accounts'][number],
		createdAt: Date,
	): Promise<LoadedRow[]> {
		const {ownerId, manager} = write;
		const rows = transactions.filter(({account}) => account === key);
		const bankAccounts = manager.getRepository(BankAccount);
		const account = await bankAccounts.save(
			bankAccounts.create({
				bankConnection: {id: connection.id},
				providerAccountId: fileAccountProviderId(key, currency),
				identificationHash: fileIdentificationHash(`${CATEGORY_PROVIDER}:${key}`),
				name,
				cashAccountType,
				currency,
				...namedBank(bankName),
				createdAt,
			}),
		);
		const {identifiers} = await manager.getRepository(BankImport).insert({
			accountId: ownerId,
			bankConnectionId: connection.id,
			fileHash: createHash('sha256').update(account.id).digest('hex'),
			format: 'csv',
			filesCount: 1,
			rowsParsed: rows.length,
			rowsAdded: rows.length,
			rowsAlreadyPresent: 0,
			dateFrom: firstDay,
			dateTo: lastDay,
			bankAccountIds: [account.id],
			createdBankAccountIds: [account.id],
			closingBalances: [{bankAccountId: account.id, date: lastDay, amount: closingBalance}],
			accountLastDays: [{bankAccountId: account.id, date: lastDay}],
		});
		const {result: ids} = await this.historyWriter.addFileRows(
			write,
			{account, connection, importId: identifiers[0].id as string},
			({insert}) =>
				insert(
					rows.map((row) => bankRow(row, currency)),
					{statementNumbering: null},
				),
		);
		return rows.map((row, index) => ({id: ids[index], row}));
	}
}

async function refuseAccountWithData(manager: EntityManager, ownerId: Account['id']): Promise<void> {
	const hasData = await manager.getRepository(BankAccount).existsBy({bankConnection: {accountId: ownerId}});
	if (hasData) throw new ExampleAccountRefusedError('has-bank-accounts');
}

function bankRow(
	{date, name, type, amount, original, ownTransfer}: ExampleTransaction,
	currency: string,
): BankTransactionInput {
	return {
		amount: unsigned(amount),
		currency,
		creditDebitIndicator: amount.startsWith('-') ? 'DBIT' : 'CRDT',
		status: 'BOOK',
		bookingDate: date,
		valueDate: date,
		bankTransactionCode: type,
		description: name,
		...(!ownTransfer && {counterpartyName: name}),
		...(original && {instructedAmount: unsigned(original.amount), instructedCurrency: original.currency}),
	};
}

function unsigned(amount: string): string {
	return amount.replace(/^-/, '');
}

async function storeCategories({manager, ownerId}: AccountHistoryWrite, rows: readonly LoadedRow[]): Promise<void> {
	const groups = new Map<string, LoadedRow[]>();
	for (const loaded of rows) {
		if (loaded.row.category === null) continue;
		const key = [loaded.row.category, ...loaded.row.suggestions].join();
		groups.set(key, [...(groups.get(key) ?? []), loaded]);
	}
	for (const group of groups.values()) {
		const {category, suggestions} = group[0].row;
		await manager
			.createQueryBuilder()
			.update(BankTransaction)
			.set({
				...ruleCategoryValues({
					categorySql: ':category',
					provider: CATEGORY_PROVIDER,
					ruleVersion: CATEGORY_RULE_VERSION,
				}),
				categorySuggestions: suggestions.length > 0 ? [...suggestions] : null,
			})
			.whereInIds(group.map(({id}) => id))
			.andWhere(ownedBankAccountSql(':ownerId'), {ownerId})
			.setParameter('category', category)
			.execute();
	}
}

async function storeNotes({manager, ownerId}: AccountHistoryWrite, rows: readonly LoadedRow[]): Promise<void> {
	for (const {id, row} of rows) {
		if (row.note === null) continue;
		await manager
			.createQueryBuilder()
			.update(BankTransaction)
			.set({note: row.note})
			.where('"id" = :id', {id})
			.andWhere(ownedBankAccountSql(':ownerId'), {ownerId})
			.execute();
	}
}

async function storeTags(
	{manager, ownerId}: AccountHistoryWrite,
	tags: ExampleAccount['tags'],
	rows: readonly LoadedRow[],
): Promise<void> {
	const stored = await manager
		.getRepository(Tag)
		.save(tags.map(({name, color}) => ({accountId: ownerId, name, color})));
	const tagIds = new Map(stored.map(({id, name}) => [name, id]));
	await manager
		.getRepository(BankTransactionTag)
		.insert(rows.flatMap(({id, row}) => row.tags.map((tag) => ({transactionId: id, tagId: tagIds.get(tag)!}))));
}
