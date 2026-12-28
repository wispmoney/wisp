import {BANK_CONNECTION_PROVIDERS} from '../banking-sync.constants';

type Aliases = {bankAccount: string; connection: string; timeZone: string};

// apps/api/docs/totals-and-reports.md, "Data coverage": a balance's day is the owner's, and a statement balance's the stored one.
export function sqlBalanceDay({bankAccount, connection, timeZone}: Aliases): string {
	return `(${bankAccount}."balanceUpdatedAt" AT TIME ZONE
		CASE WHEN ${connection}."provider" = '${BANK_CONNECTION_PROVIDERS.FILE}' THEN 'UTC' ELSE ${timeZone} END)::date`;
}
