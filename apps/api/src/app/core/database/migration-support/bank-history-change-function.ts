export const CHANGES_TABLE = 'bank_history_changes';
const UNTRACKED_COLUMNS = [
	'categoryStatus',
	'categorySource',
	'categoryConfidence',
	'categoryInputHash',
	'categoryAppliedInputHash',
	'categoryProvider',
	'categoryModel',
	'categoryPromptVersion',
	'categoryUpdatedAt',
	'categoryLastError',
	'categorySearchTrace',
	'financialEventSource',
	'financialEventRuleVersion',
	'ownTransferOverride',
	'ownTransferCounterpartId',
	'currencyExchangeCounterpartId',
	'updatedAt',
];
const OWNER_OF = (rows: string) => `SELECT DISTINCT connection."accountId", txid_current()
	FROM (${rows}) changed
	JOIN "bank_accounts" account ON account."id" = changed."bankAccountId"
	JOIN "bank_connections" connection ON connection."id" = account."bankConnectionId"`;
export const UNTRACKED = `ARRAY[${UNTRACKED_COLUMNS.map((column) => `'${column}'`).join(', ')}]::text[]`;
export const PAIRED_CHANGED_ROWS = `SELECT moved."bankAccountId"
						FROM old_rows old_row
						JOIN new_rows new_row ON new_row."id" = old_row."id"
						CROSS JOIN LATERAL (VALUES (old_row."bankAccountId"), (new_row."bankAccountId")) moved("bankAccountId")
						WHERE to_jsonb(old_row) - ${UNTRACKED} IS DISTINCT FROM to_jsonb(new_row) - ${UNTRACKED}`;

export const noteBankHistoryChangeFunction = (
	changedRows: string,
) => `CREATE OR REPLACE FUNCTION note_bank_history_change() RETURNS trigger
			LANGUAGE plpgsql AS $$
			BEGIN
				IF TG_OP = 'INSERT' THEN
					INSERT INTO "${CHANGES_TABLE}" ("accountId", "transactionId")
					${OWNER_OF('SELECT "bankAccountId" FROM new_rows')}
					ON CONFLICT DO NOTHING;
				ELSIF TG_OP = 'DELETE' THEN
					INSERT INTO "${CHANGES_TABLE}" ("accountId", "transactionId")
					${OWNER_OF('SELECT "bankAccountId" FROM old_rows')}
					ON CONFLICT DO NOTHING;
				ELSE
					INSERT INTO "${CHANGES_TABLE}" ("accountId", "transactionId")
					${OWNER_OF(changedRows)}
					ON CONFLICT DO NOTHING;
				END IF;
				RETURN NULL;
			END
			$$`;
