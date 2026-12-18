export function ownedBankAccountSql(ownerIdPlaceholder: string, column = '"bankAccountId"'): string {
	return `${column} IN (
		SELECT owned_account."id" FROM "bank_accounts" owned_account
		JOIN "bank_connections" owned_connection ON owned_connection."id" = owned_account."bankConnectionId"
		WHERE owned_connection."accountId" = ${ownerIdPlaceholder}
	)`;
}

export function ownedTransactionSql(ownerIdPlaceholder: string, column: string): string {
	return `${column} IN (
		SELECT owned_transaction."id" FROM "bank_transactions" owned_transaction
		WHERE ${ownedBankAccountSql(ownerIdPlaceholder, 'owned_transaction."bankAccountId"')}
	)`;
}
