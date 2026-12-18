/**
 * Keeps a statement to the owner's rows: `column` names a bank account id, and `ownerId` is the placeholder (such as
 * `$3` or `:ownerId`) that binds the owner's account id.
 */
export function ownedBankAccountSql(ownerId: string, column = '"bankAccountId"'): string {
	return `${column} IN (
		SELECT owned_account."id" FROM "bank_accounts" owned_account
		JOIN "bank_connections" owned_connection ON owned_connection."id" = owned_account."bankConnectionId"
		WHERE owned_connection."accountId" = ${ownerId}
	)`;
}

/** As `ownedBankAccountSql`, for a column that names a transaction id. */
export function ownedTransactionSql(ownerId: string, column: string): string {
	return `${column} IN (
		SELECT owned_transaction."id" FROM "bank_transactions" owned_transaction
		WHERE ${ownedBankAccountSql(ownerId, 'owned_transaction."bankAccountId"')}
	)`;
}
