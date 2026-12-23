import {type EntityManager, IsNull} from 'typeorm';

import {KEEP_UPDATED_AT} from '@core/database/keep-updated-at';
import {rawQuery} from '@core/database/raw-query';

import {BankAccount} from '../bank-account.entity';
import {BankConnection} from '../bank-connection.entity';
import {bankGroupOf} from '../bank-group';
import {BankTransaction} from '../bank-transaction.entity';
import {BATCH_WRITE_CHUNK_SIZE, buildPostgresValuesList, chunkArray, sortInLockOrder} from '../banking.utils';
import {verifyIbanAgainstIdentificationHash} from '../sync/enable-banking-identification-hash';
import {OwnTransferAccount, OwnTransferTransaction, detectOwnTransfers} from './own-transfer-detection';

export type OwnTransferRecomputeResult = {
	accountIbansAdded: number;
	transactionsChanged: number;
	changedIds: string[];
};

export type OwnTransferRecomputeScope = {transactionIds: readonly string[]};

type AccountRow = Omit<OwnTransferAccount, 'bankGroup'> & {
	identificationHash: string;
	connectionId: string;
	provider: string;
	bankIdentity: string | null;
};
type TransactionRow = OwnTransferTransaction & {
	ownTransferEvidence: string | null;
	ownTransferCounterpartId: string | null;
};

const TRANSACTION_COLUMNS_SQL = `transaction."id", transaction."bankAccountId", transaction."amount"::text AS "amount",
	transaction."currency",
	to_char(COALESCE(transaction."bookingDate", transaction."transactionDate", transaction."valueDate"), 'YYYY-MM-DD') AS "date",
	transaction."transactionStatus", transaction."transactionType", transaction."financialEventType",
	transaction."counterpartyIban", transaction."counterpartyName", transaction."description",
	transaction."ownTransferOverride" AS "override", transaction."ownTransferEvidence",
	transaction."ownTransferCounterpartId"`;

const SCOPED_TRANSACTIONS_SQL = `WITH "changed" AS (
		SELECT "id", "currency", "amount", "ownTransferCounterpartId"
		FROM "bank_transactions"
		WHERE "bankAccountId" = ANY($1::uuid[]) AND "id" = ANY($2::uuid[])
	), "amounts" AS (
		SELECT upper("currency") AS "currency", abs("amount") AS "magnitude" FROM "changed"
		UNION
		SELECT upper(related."currency"), abs(related."amount")
		FROM "bank_transactions" related
		WHERE related."id" IN (SELECT "ownTransferCounterpartId" FROM "changed")
			AND related."bankAccountId" = ANY($1::uuid[])
	)
	SELECT ${TRANSACTION_COLUMNS_SQL}
	FROM "amounts"
	JOIN "bank_transactions" transaction ON transaction."bankAccountId" = ANY($1::uuid[])
		AND transaction."amount" IN ("amounts"."magnitude", -"amounts"."magnitude")
		AND upper(transaction."currency") = "amounts"."currency"`;

export async function lockOwnTransfers(manager: EntityManager, ownerId: string): Promise<void> {
	await rawQuery(manager, `SELECT pg_advisory_xact_lock(hashtext('own-transfer:' || $1))`, [ownerId]);
}

export async function recomputeOwnTransfers(
	manager: EntityManager,
	ownerId: string,
	scope?: OwnTransferRecomputeScope,
	{bankIdentityColumnExists = true}: {bankIdentityColumnExists?: boolean} = {},
): Promise<OwnTransferRecomputeResult> {
	if (scope?.transactionIds.length === 0) return {accountIbansAdded: 0, transactionsChanged: 0, changedIds: []};
	await lockOwnTransfers(manager, ownerId);

	const accounts = await loadAccounts(manager, ownerId, bankIdentityColumnExists);
	if (accounts.length === 0) return {accountIbansAdded: 0, transactionsChanged: 0, changedIds: []};

	const accountIds = accounts.map(({id}) => id);
	const transactions = scope
		? (await rawQuery<TransactionRow>(manager, SCOPED_TRANSACTIONS_SQL, [accountIds, scope.transactionIds])).rows
		: await manager
				.getRepository(BankTransaction)
				.createQueryBuilder('transaction')
				.select(TRANSACTION_COLUMNS_SQL)
				.where('transaction."bankAccountId" = ANY(:accountIds::uuid[])', {accountIds})
				.getRawMany<TransactionRow>();

	const accountIbansAdded = await addVerifiedAccountIbans(manager, accounts, transactions);
	const results = detectForAccounts(accounts, transactions);

	const changes = transactions.flatMap((transaction) => {
		const result = results.get(transaction.id);
		const evidence = result?.evidence ?? null;
		const counterpartId = result?.counterpartId ?? null;
		if (transaction.ownTransferEvidence === evidence && transaction.ownTransferCounterpartId === counterpartId) {
			return [];
		}
		return [{id: transaction.id, evidence, counterpartId}];
	});
	sortInLockOrder(changes);

	for (const batch of chunkArray(changes, BATCH_WRITE_CHUNK_SIZE)) {
		const values = buildPostgresValuesList(
			batch.map(({id, evidence, counterpartId}) => [id, evidence, counterpartId]),
			['uuid', 'varchar', 'uuid'],
		);
		await rawQuery(
			manager,
			`UPDATE "bank_transactions" AS transaction
			SET "ownTransferEvidence" = change."evidence", "ownTransferCounterpartId" = change."counterpartId"
			FROM (VALUES ${values.sql}) AS change("id", "evidence", "counterpartId")
			WHERE transaction."id" = change."id"`,
			values.parameters,
		);
	}

	return {accountIbansAdded, transactionsChanged: changes.length, changedIds: changes.map(({id}) => id)};
}

export async function recognizesOwnTransfer(
	manager: EntityManager,
	ownerId: string,
	transactionId: string,
): Promise<boolean | null> {
	const accounts = await loadAccounts(manager, ownerId, true);
	if (accounts.length === 0) return null;
	const {rows: transactions} = await rawQuery<TransactionRow>(manager, SCOPED_TRANSACTIONS_SQL, [
		accounts.map(({id}) => id),
		[transactionId],
	]);
	// PostgreSQL: answers a uuid in lowercase, whatever case it was asked in.
	const id = transactionId.toLowerCase();
	if (!transactions.some((transaction) => transaction.id === id)) return null;
	return detectForAccounts(
		accounts,
		transactions.map((transaction) => (transaction.id === id ? {...transaction, override: null} : transaction)),
	).has(id);
}

function detectForAccounts(accounts: AccountRow[], transactions: OwnTransferTransaction[]) {
	return detectOwnTransfers({
		accounts: accounts.map((account) => ({...account, bankGroup: bankGroupOf(account)})),
		transactions,
	});
}

async function loadAccounts(
	manager: EntityManager,
	ownerId: string,
	bankIdentityColumnExists: boolean,
): Promise<AccountRow[]> {
	return manager
		.getRepository(BankConnection)
		.createQueryBuilder('connection')
		.innerJoin(BankAccount, 'account', 'account."bankConnectionId" = connection.id')
		.select('account.id', 'id')
		.addSelect('account.currency', 'currency')
		.addSelect('account.iban', 'iban')
		.addSelect('account.name', 'holderName')
		.addSelect('account.identificationHash', 'identificationHash')
		.addSelect('account."bankConnectionId"', 'connectionId')
		.addSelect('connection.provider', 'provider')
		.addSelect(bankIdentityColumnExists ? 'account."bankIdentity"' : 'NULL::varchar', 'bankIdentity')
		.where('connection.accountId = :ownerId', {ownerId})
		.getRawMany<AccountRow>();
}

async function addVerifiedAccountIbans(
	manager: EntityManager,
	accounts: AccountRow[],
	transactions: TransactionRow[],
): Promise<number> {
	const accountsWithoutIban = accounts.filter((account) => !account.iban && account.identificationHash);
	if (accountsWithoutIban.length === 0) return 0;

	const candidateIbans = [
		...new Set(transactions.flatMap(({counterpartyIban}) => (counterpartyIban ? [counterpartyIban] : []))),
	].sort();
	let added = 0;
	for (const account of accountsWithoutIban) {
		const iban = candidateIbans.find((candidate) =>
			verifyIbanAgainstIdentificationHash(account.identificationHash, candidate, account.currency),
		);
		if (!iban) continue;

		await manager.getRepository(BankAccount).update({id: account.id, iban: IsNull()}, {...KEEP_UPDATED_AT, iban});
		account.iban = iban;
		added += 1;
	}
	return added;
}
