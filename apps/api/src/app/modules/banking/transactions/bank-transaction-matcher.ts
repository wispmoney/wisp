import {normalizeIdentityAmount} from './bank-transaction-identity';

// apps/api/docs/file-import.md, "Matching": a reference matches only within 3 days, because monthly and weekly payments reuse theirs.
export const MATCH_WINDOW_DAYS = 3;

export type MatchStep = 'reference' | 'balance' | 'sameDay' | 'nearby' | 'sameDayGroup';

export type MatchIncomingRow = {
	text?: string | null;
	amount: string;
	currency: string;
	bookingDate: string | null;
	valueDate: string | null;
	balanceAfter: string | null;
	reference: string | null;
};

export type MatchExistingRow = MatchIncomingRow & {
	id: string;
	createdAt: Date;
	sameNumbering?: boolean;
	source?: string | null;
};

export type MatchOutcome =
	{kind: 'matched'; existingId: string; step: MatchStep} | {kind: 'new'} | {kind: 'doubtful'; candidateIds: string[]};

export type MatchOptions = {
	uniqueCandidatesOnly?: boolean;
};

export function matchDay(row: Pick<MatchIncomingRow, 'bookingDate' | 'valueDate'>): string | null {
	return row.bookingDate ?? row.valueDate;
}

export function matchTransactions(
	incomingRows: readonly MatchIncomingRow[],
	existingRows: readonly MatchExistingRow[],
	options: MatchOptions = {},
): MatchOutcome[] {
	const {incoming, existing} = identityReferences(incomingRows, existingRows);
	const outcomes: Array<MatchOutcome | undefined> = incoming.map(() => undefined);
	const claimed = new Set<string>();
	const ordered = [...existing].sort(
		(left, right) => left.createdAt.getTime() - right.createdAt.getTime() || left.id.localeCompare(right.id),
	);
	const byAmount = groupBy(ordered, amountKey);
	const unclaimed = (key: string) => (byAmount.get(key) ?? []).filter(({id}) => !claimed.has(id));
	const claim = (index: number, row: MatchExistingRow, step: MatchStep) => {
		claimed.add(row.id);
		outcomes[index] = {kind: 'matched', existingId: row.id, step};
	};
	const open = () => incoming.flatMap((row, index) => (outcomes[index] ? [] : [{row, index}]));

	for (const {row, index} of open()) {
		const day = matchDay(row);
		if (!row.reference || !day) continue;
		const candidates = unclaimed(amountKey(row)).filter((other) => {
			const otherDay = matchDay(other);
			return (
				other.reference === row.reference &&
				otherDay !== null &&
				daysBetween(day, otherDay) <= MATCH_WINDOW_DAYS
			);
		});
		if (candidates.length === 1) claim(index, candidates[0], 'reference');
	}

	for (const {row, index} of open()) {
		if (!row.valueDate || row.balanceAfter === null) continue;
		const balance = normalizeIdentityAmount(row.balanceAfter);
		const candidates = unclaimed(amountKey(row)).filter(
			(other) =>
				other.valueDate === row.valueDate &&
				other.balanceAfter !== null &&
				normalizeIdentityAmount(other.balanceAfter) === balance,
		);
		if (candidates.length === 1) claim(index, candidates[0], 'balance');
	}

	const existingByDay = groupBy(
		ordered.filter((row) => !claimed.has(row.id) && matchDay(row)),
		dayKey,
	);
	const incomingByDay = groupBy(
		open().filter(({row}) => matchDay(row)),
		({row}) => dayKey(row),
	);
	for (const [key, group] of incomingByDay) {
		const existingGroup = existingByDay.get(key) ?? [];
		if (options.uniqueCandidatesOnly && (group.length > 1 || existingGroup.length > 1)) continue;
		for (const {row, index} of group) {
			const position = existingGroup.findIndex((other) => !referencesConflict(row, other));
			if (position >= 0) claim(index, existingGroup.splice(position, 1)[0], 'sameDay');
		}
	}

	const remaining = open();
	const candidatesByIndex = new Map(
		remaining.map(({row, index}) => {
			const day = matchDay(row);
			const candidates = day
				? unclaimed(amountKey(row)).filter((other) => {
						const otherDay = matchDay(other);
						return otherDay !== null && daysBetween(day, otherDay) <= MATCH_WINDOW_DAYS;
					})
				: [];
			return [index, candidates] as const;
		}),
	);
	const claimants = new Map<string, number>();
	for (const candidates of candidatesByIndex.values()) {
		for (const {id} of candidates) claimants.set(id, (claimants.get(id) ?? 0) + 1);
	}
	for (const [index, candidates] of candidatesByIndex) {
		const [only] = candidates;
		if (!only) outcomes[index] = {kind: 'new'};
		else if (candidates.length === 1 && claimants.get(only.id) === 1 && !referencesConflict(incoming[index], only))
			outcomes[index] = {kind: 'matched', existingId: only.id, step: 'nearby'};
		else outcomes[index] = {kind: 'doubtful', candidateIds: candidates.map(({id}) => id)};
	}

	return outcomes as MatchOutcome[];
}

export const REFERENCE_FALLBACK_MIN_PROBED_ROWS = 20;

export const REFERENCE_FALLBACK_MIN_PROBED_ROWS_BETWEEN_FILES = 5;

export type ReferenceProbe = {
	probedRows: number;
	rowsWithStoredReference: number;
};

export function probeReferences(
	incomingRows: readonly MatchIncomingRow[],
	existingRows: readonly MatchExistingRow[],
): ReferenceProbe {
	const {incoming, existing} = identityReferences(incomingRows, existingRows);
	const others = existing.filter((row) => !row.sameNumbering && row.reference);
	const storedReferences = new Set(others.map(({reference}) => reference!));
	const referencedByAmount = groupBy(
		others.filter((row) => matchDay(row)),
		amountKey,
	);
	let probedRows = 0;
	let rowsWithStoredReference = 0;
	for (const row of incoming) {
		const reference = row.reference;
		if (!reference) continue;
		if (storedReferences.has(reference)) rowsWithStoredReference += 1;
		const day = matchDay(row);
		const lookAlikes = referencedByAmount.get(amountKey(row)) ?? [];
		if (day && lookAlikes.some((other) => daysBetween(day, matchDay(other)!) <= MATCH_WINDOW_DAYS)) probedRows += 1;
	}
	return {probedRows, rowsWithStoredReference};
}

export type ReferenceFallbackMatch = {outcomes: MatchOutcome[]; referencesSetAside: boolean};

export type ReferenceFallbackOptions = MatchOptions & {
	pairLookAlikeGroups?: boolean;
	minProbedRows?: number;
};

export function matchWithReferenceFallback(
	incomingRows: readonly MatchIncomingRow[],
	existingRows: readonly MatchExistingRow[],
	{
		pairLookAlikeGroups: pairGroups = false,
		minProbedRows = REFERENCE_FALLBACK_MIN_PROBED_ROWS,
		...options
	}: ReferenceFallbackOptions = {},
): ReferenceFallbackMatch {
	const {incoming, existing} = identityReferences(incomingRows, existingRows);
	const {probedRows, rowsWithStoredReference} = probeReferences(incoming, existing);
	const referencesSetAside = probedRows >= minProbedRows && rowsWithStoredReference === 0;
	const compared = referencesSetAside
		? existing.map((row) => (row.sameNumbering ? row : {...row, reference: null}))
		: existing;
	const outcomes = matchTransactions(incoming, compared, referencesSetAside ? {uniqueCandidatesOnly: true} : options);
	return {
		outcomes: pairGroups ? pairLookAlikeGroups(incoming, compared, outcomes) : outcomes,
		referencesSetAside,
	};
}

export type MatchSituation =
	| 'confirmedStatement'
	| 'statementBetweenNumberings'
	| 'plainStatement'
	| 'syncTakeover'
	| 'syncJoin'
	| 'syncContinuedPayment';

const SITUATION_OPTIONS: Record<MatchSituation, ReferenceFallbackOptions | null> = {
	confirmedStatement: {pairLookAlikeGroups: true},
	statementBetweenNumberings: {
		pairLookAlikeGroups: true,
		minProbedRows: REFERENCE_FALLBACK_MIN_PROBED_ROWS_BETWEEN_FILES,
	},
	plainStatement: null,
	syncTakeover: {uniqueCandidatesOnly: true, pairLookAlikeGroups: true},
	syncJoin: {uniqueCandidatesOnly: true, pairLookAlikeGroups: true},
	syncContinuedPayment: {uniqueCandidatesOnly: true},
};

export function matchFor(
	situation: MatchSituation,
	incoming: readonly MatchIncomingRow[],
	existing: readonly MatchExistingRow[],
): ReferenceFallbackMatch {
	const options = SITUATION_OPTIONS[situation];
	if (!options) return {outcomes: matchTransactions(incoming, existing), referencesSetAside: false};
	return matchWithReferenceFallback(incoming, existing, options);
}

export function pairLookAlikeGroups(
	incomingRows: readonly MatchIncomingRow[],
	existingRows: readonly MatchExistingRow[],
	outcomes: readonly MatchOutcome[],
): MatchOutcome[] {
	const {incoming, existing} = identityReferences(incomingRows, existingRows);
	const paired = [...outcomes];
	const claimed = new Set(outcomes.flatMap((outcome) => (outcome.kind === 'matched' ? [outcome.existingId] : [])));
	const ordered = [...existing].sort(
		(left, right) => left.createdAt.getTime() - right.createdAt.getTime() || left.id.localeCompare(right.id),
	);
	const existingByDay = groupBy(
		ordered.filter((row) => !claimed.has(row.id) && matchDay(row)),
		dayKey,
	);
	const doubtfulByDay = groupBy(
		incoming.flatMap((row, index) => (outcomes[index].kind === 'doubtful' && matchDay(row) ? [index] : [])),
		(index) => dayKey(incoming[index]),
	);
	for (const [key, indexes] of doubtfulByDay) {
		const group = existingByDay.get(key) ?? [];
		if (group.length !== indexes.length) continue;
		if (indexes.some((index) => group.some((row) => referencesConflict(incoming[index], row)))) continue;
		const pairs = indexes
			.flatMap((index, position) =>
				group.map((row, rank) => ({
					index,
					position,
					row,
					rank,
					score: textSimilarity(incoming[index].text, row.text),
				})),
			)
			.sort(
				(left, right) => right.score - left.score || left.position - right.position || left.rank - right.rank,
			);
		const taken = new Set<string>();
		const done = new Set<number>();
		for (const {index, row} of pairs) {
			if (done.has(index) || taken.has(row.id)) continue;
			done.add(index);
			taken.add(row.id);
			paired[index] = {kind: 'matched', existingId: row.id, step: 'sameDayGroup'};
		}
	}
	return paired;
}

export type StoredMatchFields = {
	amount: string;
	currency: string;
	bookingDate: string | null;
	valueDate: string | null;
	balanceAfterAmount?: string | null;
	entryReference: string | null;
	counterpartyName?: string | null;
	description?: string | null;
};

export function storedMatchRow(row: StoredMatchFields): MatchIncomingRow {
	return {
		text: matchText(row.counterpartyName, row.description),
		amount: row.amount,
		currency: row.currency,
		bookingDate: row.bookingDate,
		valueDate: row.valueDate,
		balanceAfter: row.balanceAfterAmount ?? null,
		reference: row.entryReference,
	};
}

export function storedMatchCandidate(
	row: StoredMatchFields & {id: string; createdAt: Date; importId: string | null},
): MatchExistingRow {
	return {...storedMatchRow(row), id: row.id, createdAt: row.createdAt, source: row.importId};
}

export function matchText(
	counterpartyName: string | null | undefined,
	description: string | null | undefined,
): string | null {
	return [counterpartyName, description].filter(Boolean).join(' ') || null;
}

function textSimilarity(left: string | null | undefined, right: string | null | undefined): number {
	const [leftWords, rightWords] = [words(left), words(right)];
	const shared = [...leftWords].filter((word) => rightWords.has(word)).length;
	return shared / (leftWords.size + rightWords.size - shared || 1);
}

function words(text: string | null | undefined): Set<string> {
	return new Set(
		(text ?? '')
			.toLowerCase()
			.split(/[^\p{L}\p{N}]+/u)
			.filter(Boolean),
	);
}

function referencesConflict(left: MatchIncomingRow, right: MatchIncomingRow): boolean {
	return !!left.reference && !!right.reference && left.reference !== right.reference;
}

const PLACEHOLDER_REFERENCE = /^(?:NONREF|NOREF|NOREFERENCE|NOTPROVIDED|NOTAVAILABLE|NONE|NA|NULL|UNKNOWN|0*)$/;

// apps/api/docs/file-import.md, "Matching": a reference counts only when no other row of its own source among the rows compared carries it.
function identityReferences<Incoming extends MatchIncomingRow, Existing extends MatchExistingRow>(
	incoming: readonly Incoming[],
	existing: readonly Existing[],
): {incoming: Incoming[]; existing: Existing[]} {
	const kept = <Row extends MatchIncomingRow>(rows: readonly Row[], sourceOf: (row: Row) => string): Row[] => {
		const trimmed = rows.map((row) => {
			const reference = row.reference?.trim() ?? '';
			return PLACEHOLDER_REFERENCE.test(reference.toUpperCase().replace(/[^\p{L}\p{N}]/gu, ''))
				? null
				: reference;
		});
		const counts = new Map<string, number>();
		for (const [index, reference] of trimmed.entries()) {
			if (reference === null) continue;
			const key = JSON.stringify([sourceOf(rows[index]), reference]);
			counts.set(key, (counts.get(key) ?? 0) + 1);
		}
		return rows.map((row, index) => {
			const reference = trimmed[index];
			const identity =
				reference !== null && counts.get(JSON.stringify([sourceOf(row), reference])) === 1 ? reference : null;
			return identity === row.reference ? row : {...row, reference: identity};
		});
	};
	return {
		incoming: kept(incoming, () => ''),
		existing: kept(existing, ({source}) => source ?? ''),
	};
}

function amountKey(row: Pick<MatchIncomingRow, 'amount' | 'currency'>): string {
	return JSON.stringify([normalizeIdentityAmount(row.amount), row.currency.trim().toUpperCase()]);
}

function dayKey(row: MatchIncomingRow): string {
	return JSON.stringify([amountKey(row), matchDay(row)]);
}

function daysBetween(left: string, right: string): number {
	return Math.abs(Date.parse(`${left}T00:00:00Z`) - Date.parse(`${right}T00:00:00Z`)) / 86_400_000;
}

function groupBy<T>(rows: readonly T[], key: (row: T) => string): Map<string, T[]> {
	const groups = new Map<string, T[]>();
	for (const row of rows) {
		const group = groups.get(key(row)) ?? [];
		group.push(row);
		groups.set(key(row), group);
	}
	return groups;
}
