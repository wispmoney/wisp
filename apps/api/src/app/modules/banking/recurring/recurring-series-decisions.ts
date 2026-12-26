import {type EntityManager, In} from 'typeorm';

import {rawQuery} from '@core/database/raw-query';
import type {Account} from '@modules/account/account.entity';

import type {BankAccount} from '../bank-account.entity';
import {ownedBankAccountSql} from '../owned-rows-sql';
import {RecurringSeriesCancellation} from './recurring-series-cancellation.entity';
import {
	type RecurringCandidate,
	type UndatedRecurringSeries,
	nearAmount,
	seriesOnRhythm,
} from './recurring-series-detection';
import {RecurringSeriesHide} from './recurring-series-hide.entity';

const DECISION_TABLES = {
	hidden: 'recurring_series_hides',
	cancelled: 'recurring_series_cancellations',
} as const;
type SeriesDecision = keyof typeof DECISION_TABLES;

type Decided = {seriesKey: string; transactionIds: string[]};

const DECISIONS = {
	hidden: {entity: RecurringSeriesHide, find: decidedSeries},
	cancelled: {entity: RecurringSeriesCancellation, find: cancelledSeries},
} as const;

export async function decideOnSeries(
	manager: EntityManager,
	ownerId: Account['id'],
	decided: SeriesDecision,
	detected: readonly UndatedRecurringSeries[],
	seriesKey: string,
	next: Partial<RecurringSeriesCancellation> | null,
): Promise<void> {
	const {entity, find} = DECISIONS[decided];
	const stored = await manager.find(entity, {where: {accountId: ownerId}});
	const superseded = assignDecisions(detected, stored, find).get(seriesKey) ?? [];
	if (superseded.length > 0) await manager.delete(entity, {id: In(superseded.map(({id}) => id)), accountId: ownerId});
	if (next) await manager.insert(entity, {...next, accountId: ownerId, seriesKey});
}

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

export function decidedSeries(
	detected: readonly UndatedRecurringSeries[],
	decision: Decided,
): UndatedRecurringSeries | undefined {
	return detected.find(({key}) => key === decision.seriesKey) ?? seriesSharingMostPayments(detected, decision);
}

export function cancelledSeries(
	detected: readonly UndatedRecurringSeries[],
	decision: Decided,
): UndatedRecurringSeries | undefined {
	const latest = decision.transactionIds.at(-1);
	return (
		detected.find(({transactionIds}) => latest !== undefined && transactionIds.includes(latest)) ??
		decidedSeries(detected, decision)
	);
}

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

// apps/api/docs/recurring-detection.md, "When the owner cancelled a bill": a bill the owner answered about stays listed,
// whatever detection makes of its payments now.
export function keptSeries(
	decision: RecurringSeriesCancellation,
	answers: readonly RecurringSeriesCancellation[],
	candidates: readonly RecurringCandidate[],
	detected: readonly UndatedRecurringSeries[],
): UndatedRecurringSeries[] {
	const {seriesKey, transactionIds, cancelledOn, cadence, amountKind} = decision;
	const inOthers = new Set(detected.flatMap(({transactionIds}) => transactionIds));
	const inOtherAnswers = new Set(answers.flatMap((answer) => (answer === decision ? [] : answer.transactionIds)));
	const free = candidates.filter(({id}) => !inOthers.has(id));
	const seenIds = new Set(transactionIds);
	const seen = free.filter(({id}) => seenIds.has(id));
	if (seen.length === 0) return [];
	const merchantKeys = new Set(seen.map(({merchantKey}) => merchantKey));
	const latest = seen.at(-1)!;
	const unseenFrom = cancelledOn !== null && cancelledOn < latest.date ? cancelledOn : latest.date;
	const isUnseenPayment = (row: RecurringCandidate) =>
		merchantKeys.has(row.merchantKey) &&
		row.date >= unseenFrom &&
		!inOtherAnswers.has(row.id) &&
		row.bankAccountId === latest.bankAccountId &&
		row.currency === latest.currency &&
		(amountKind === 'VARIABLE' || nearAmount(row.amountCents, latest.amountCents));
	const own = free.filter((row) => seenIds.has(row.id) || isUnseenPayment(row));
	return [{...seriesOnRhythm({cadence, amountKind}, own), key: seriesKey}];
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
