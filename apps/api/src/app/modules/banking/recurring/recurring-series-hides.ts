import type {EntityManager} from 'typeorm';

import {rawQuery} from '@core/database/raw-query';
import type {Account} from '@modules/account/account.entity';

import type {BankAccount} from '../bank-account.entity';
import {RecurringSeriesHide} from './recurring-series-hide.entity';

export async function replaceHiddenSeriesPayments(
	manager: EntityManager,
	ownerId: Account['id'],
	bankAccountId: BankAccount['id'],
	replacement: ReadonlyMap<string, string | null>,
): Promise<void> {
	if (replacement.size === 0) return;
	const {rows: hides} = await rawQuery<{id: string; transactionIds: string[]}>(
		manager,
		`SELECT hide."id", hide."transactionIds" FROM "recurring_series_hides" hide
		INNER JOIN "bank_connections" connection ON connection."accountId" = hide."accountId"
		INNER JOIN "bank_accounts" bank_account ON bank_account."bankConnectionId" = connection."id"
		WHERE bank_account."id" = $1 AND hide."accountId" = $3 AND hide."transactionIds" && $2::uuid[]
		FOR UPDATE OF hide`,
		[bankAccountId, [...replacement.keys()], ownerId],
	);
	for (const hide of hides) {
		const transactionIds = [
			...new Set(hide.transactionIds.flatMap((id) => (replacement.has(id) ? (replacement.get(id) ?? []) : [id]))),
		];
		await manager.update(RecurringSeriesHide, {id: hide.id, accountId: ownerId}, {transactionIds});
	}
}

export async function copySeriesHides(manager: EntityManager, ownerId: Account['id']): Promise<unknown[]> {
	const {
		rows: [{hides}],
	} = await rawQuery<{hides: unknown[]}>(
		manager,
		`SELECT COALESCE(jsonb_agg(to_jsonb(hide) ORDER BY hide."id"), '[]'::jsonb) AS "hides"
		FROM "recurring_series_hides" hide WHERE hide."accountId" = $1`,
		[ownerId],
	);
	return hides;
}

export async function changedSeriesHides(
	manager: EntityManager,
	ownerId: Account['id'],
	copy: readonly unknown[],
): Promise<unknown[]> {
	const {
		rows: [{hides}],
	} = await rawQuery<{hides: unknown[]}>(
		manager,
		`SELECT COALESCE(jsonb_agg(earlier), '[]'::jsonb) AS "hides" FROM jsonb_array_elements($1::jsonb) earlier
		WHERE NOT EXISTS (
			SELECT 1 FROM "recurring_series_hides" hide
			WHERE hide."id" = (earlier->>'id')::uuid AND hide."accountId" = $2 AND to_jsonb(hide) = earlier
		)`,
		[JSON.stringify(copy), ownerId],
	);
	return hides;
}

export async function restoreSeriesHides(
	manager: EntityManager,
	ownerId: Account['id'],
	copy: readonly unknown[],
): Promise<void> {
	await rawQuery(
		manager,
		`UPDATE "recurring_series_hides" hide
		SET "transactionIds" = earlier."transactionIds", "updatedAt" = earlier."updatedAt"
		FROM jsonb_populate_recordset(NULL::"recurring_series_hides", $1::jsonb) earlier
		WHERE hide."id" = earlier."id" AND hide."accountId" = $2`,
		[JSON.stringify(copy), ownerId],
	);
}
