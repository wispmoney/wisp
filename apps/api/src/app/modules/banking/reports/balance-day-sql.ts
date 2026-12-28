import {BANK_CONNECTION_PROVIDERS} from '../banking-sync.constants';

type Aliases = {bankAccount: string; connection: string; timeZone: string};

// apps/api/docs/totals-and-reports.md, "Reports": a balance's day is the owner's, in their time zone; an imported balance keeps the day it stores.
export function sqlBalanceDay({bankAccount, connection, timeZone}: Aliases): string {
	return `(${bankAccount}."balanceUpdatedAt" AT TIME ZONE
		CASE WHEN ${connection}."provider" = '${BANK_CONNECTION_PROVIDERS.FILE}' THEN 'UTC' ELSE ${timeZone} END)::date`;
}
