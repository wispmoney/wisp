import type {EntityManager} from 'typeorm';

import {rawQuery} from '@core/database/raw-query';
import type {Account} from '@modules/account/account.entity';

import type {BankAccount} from '../bank-account.entity';
import {ownedBankAccountSql} from '../owned-rows-sql';
import type {UndatedRecurringSeries} from './recurring-series-detection';

const DECISION_TABLES = {
	hidden: 'recurring_series_hides',
	cancelled: 'recurring_series_cancellations',
} as const;
type SeriesDecision = keyof typeof DECISION_TABLES;

type Decided = {seriesKey: string; transactionIds: string[]};

export async function replaceDecidedSeriesPayments(
	manager: EntityManager,
	ownerId: Account['id'],
	bankAccountId: BankAccount['id'],
	replacement: ReadonlyMap<string, string | null>,
): Promise<void> {
	if (replacement.size === 0) return;
	for (const table of Object.values(DECISION_TABLES)) {
		const {rows: decisions} = await rawQuery<{id: string; transactionIds: string[]}>(
			manager,
			`SELECT decision."id", decision."transactionIds" FROM "${table}" decision
			WHERE decision."accountId" = $3 AND ${ownedBankAccountSql('$3', '$1::uuid')} AND decision."transactionIds" && $2::uuid[]
			FOR UPDATE OF decision`,
			[bankAccountId, [...replacement.keys()], ownerId],
		);
		for (const decision of decisions) {
			const transactionIds = [
				...new Set(
					decision.transactionIds.flatMap((id) => (replacement.has(id) ? (replacement.get(id) ?? []) : [id])),
				),
			];
			await manager.update(table, {id: decision.id, accountId: ownerId}, {transactionIds});
		}
	}
}

export async function copySeriesDecisions(
	manager: EntityManager,
	decided: SeriesDecision,
	ownerId: Account['id'],
): Promise<unknown[]> {
	const {
		rows: [{decisions}],
	} = await rawQuery<{decisions: unknown[]}>(
		manager,
		`SELECT COALESCE(jsonb_agg(to_jsonb(decision) ORDER BY decision."id"), '[]'::jsonb) AS "decisions"
		FROM "${DECISION_TABLES[decided]}" decision WHERE decision."accountId" = $1`,
		[ownerId],
	);
	return decisions;
}

export async function changedSeriesDecisions(
	manager: EntityManager,
	decided: SeriesDecision,
	ownerId: Account['id'],
	copy: readonly unknown[],
): Promise<unknown[]> {
	const {
		rows: [{decisions}],
	} = await rawQuery<{decisions: unknown[]}>(
		manager,
		`SELECT COALESCE(jsonb_agg(earlier), '[]'::jsonb) AS "decisions" FROM jsonb_array_elements($1::jsonb) earlier
		WHERE NOT EXISTS (
			SELECT 1 FROM "${DECISION_TABLES[decided]}" decision
			WHERE decision."id" = (earlier->>'id')::uuid AND decision."accountId" = $2 AND to_jsonb(decision) = earlier
		)`,
		[JSON.stringify(copy), ownerId],
	);
	return decisions;
}

export async function restoreSeriesDecisions(
	manager: EntityManager,
	decided: SeriesDecision,
	ownerId: Account['id'],
	copy: readonly unknown[],
): Promise<void> {
	await rawQuery(
		manager,
		`UPDATE "${DECISION_TABLES[decided]}" decision
		SET "transactionIds" = earlier."transactionIds", "updatedAt" = earlier."updatedAt"
		FROM jsonb_populate_recordset(NULL::"${DECISION_TABLES[decided]}", $1::jsonb) earlier
		WHERE decision."id" = earlier."id" AND decision."accountId" = $2`,
		[JSON.stringify(copy), ownerId],
	);
}

type FindDecided = (
	detected: readonly UndatedRecurringSeries[],
	decision: Decided,
) => UndatedRecurringSeries | undefined;

export const decidedSeries: FindDecided = (detected, decision) =>
	detected.find(({key}) => key === decision.seriesKey) ?? seriesSharingMostPayments(detected, decision);

export const cancelledSeries: FindDecided = (detected, decision) => {
	const latest = decision.transactionIds.at(-1);
	return (
		detected.find(({transactionIds}) => latest !== undefined && transactionIds.includes(latest)) ??
		decidedSeries(detected, decision)
	);
};

export function assignDecisions<Decision extends Decided>(
	detected: readonly UndatedRecurringSeries[],
	decisions: readonly Decision[],
	find: FindDecided,
): Map<string, Decision[]> {
	const result = new Map<string, Decision[]>();
	for (const decision of decisions) {
		const series = find(detected, decision);
		if (!series) continue;
		const assigned = result.get(series.key) ?? [];
		assigned.push(decision);
		result.set(series.key, assigned);
	}
	return result;
}

function seriesSharingMostPayments(
	detected: readonly UndatedRecurringSeries[],
	{transactionIds}: Decided,
): UndatedRecurringSeries | undefined {
	const chosen = new Set(transactionIds);
	let best: UndatedRecurringSeries | undefined;
	let bestShared = 0;
	for (const series of detected) {
		const shared = series.transactionIds.filter((id) => chosen.has(id)).length;
		const lowerKeyOnTie = shared === bestShared && shared > 0 && best && series.key < best.key;
		if (shared > bestShared || lowerKeyOnTie) {
			best = series;
			bestShared = shared;
		}
	}
	return best;
}
