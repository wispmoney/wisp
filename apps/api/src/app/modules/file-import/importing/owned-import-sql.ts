export function ownedImportSql(ownerIdPlaceholder: string, column = '"importId"'): string {
	return `${column} IN (
		SELECT owned_import."id" FROM "bank_imports" owned_import WHERE owned_import."accountId" = ${ownerIdPlaceholder}
	)`;
}
