import {parseMerchantKey} from '../categorization/bank-transaction-merchant-key';
import {parseCents} from '../reports/bank-transaction-summary';
import {normalizedPayeeName} from './recurring-payee-identity';
import {
	type RecurringCandidate,
	type UndatedRecurringSeries,
	detectUndatedRecurringSeries,
	foldName,
	hasSettledMonthlyPrice,
	isPersonTransferCategory,
	monthlyContinuationPart,
	nearAmount,
	occupiesMonthlySlots,
} from './recurring-series-detection';
import {isOrdinaryRetailExpense} from './recurring-series-eligibility';

export type ContinuationPair = {
	older: UndatedRecurringSeries;
	newer: UndatedRecurringSeries;
	joined: UndatedRecurringSeries;
};

function joinContinuation(
	older: UndatedRecurringSeries,
	newer: UndatedRecurringSeries,
	candidatesById: ReadonlyMap<string, RecurringCandidate>,
): UndatedRecurringSeries | null {
	const recurringPayeeKey = `${older.direction}:continuation:${older.key}:${newer.key}`;
	const ids = new Set([...older.transactionIds, ...newer.transactionIds]);
	const rows = [...ids].map((id) => ({...candidatesById.get(id)!, recurringPayeeKey}));
	const joined = detectUndatedRecurringSeries(rows);
	if (joined.length !== 1 || joined[0].transactionIds.length !== ids.size) return null;
	return joined[0];
}

// apps/api/docs/recurring-detection.md, "When a series goes on under a new name": neither series may have a second
// possible partner.
export function findContinuationPairs(
	series: readonly UndatedRecurringSeries[],
	candidatesById: ReadonlyMap<string, RecurringCandidate>,
): ContinuationPair[] {
	const pairs: ContinuationPair[] = [];
	const recognized = new Set(series.flatMap(({transactionIds}) => transactionIds));
	const tails = new Map<string, RecurringCandidate[]>();
	for (const row of candidatesById.values()) {
		if (recognized.has(row.id)) continue;
		const key = JSON.stringify([row.bankAccountId, row.merchantKey, row.currency, row.category]);
		const tail = tails.get(key) ?? [];
		tail.push(row);
		tails.set(key, tail);
	}
	for (const older of series) {
		for (const group of tails.values()) {
			const nearPriceRows = group.filter(({amountCents}) =>
				nearAmount(amountCents, parseCents(older.typicalAmount)),
			);
			if (nearPriceRows.length === 0) continue;
			if (!fixedMonthlyContinuation(older, nearPriceRows, candidatesById)) continue;
			const newer = monthlyContinuationPart(nearPriceRows);
			const joined = joinContinuation(older, newer, candidatesById);
			if (joined) pairs.push({older, newer, joined});
		}
		for (const newer of series) {
			if (older === newer || older.lastDate >= newer.firstDate) continue;
			if (!(
				fixedMonthlyContinuation(
					older,
					newer.transactionIds.map((id) => candidatesById.get(id)!),
					candidatesById,
				) ||
				(compatible(older, newer, candidatesById) && continuesName(older, newer))
			))
				continue;
			const joined = joinContinuation(older, newer, candidatesById);
			if (joined) pairs.push({older, newer, joined});
		}
	}
	const uses = new Map<string, number>();
	for (const {older, newer} of pairs) {
		for (const {key} of [older, newer]) uses.set(key, (uses.get(key) ?? 0) + 1);
	}
	return pairs.filter(({older, newer}) => uses.get(older.key) === 1 && uses.get(newer.key) === 1);
}

// apps/api/docs/recurring-detection.md, "When a series goes on under a new name": a name with extra words in it
// continues a monthly bill only at its settled price.
function fixedMonthlyContinuation(
	older: UndatedRecurringSeries,
	newRows: readonly RecurringCandidate[],
	candidatesById: ReadonlyMap<string, RecurringCandidate>,
): boolean {
	if (older.cadence !== 'MONTHLY' || older.amountKind !== 'FIXED') return false;
	if (newRows.some(({date}) => date <= older.lastDate)) return false;
	const oldRows = older.transactionIds.map((id) => candidatesById.get(id)!);
	const rows = [...oldRows, ...newRows];
	if (
		newRows.some(
			({merchantKey, currency}) =>
				parseMerchantKey(merchantKey).direction !== older.direction || currency !== older.currency,
		)
	)
		return false;
	if (new Set(rows.map(({bankAccountId}) => bankAccountId)).size !== 1) return false;
	if (!sharesPayeeEvidence(rows) || isOrdinaryRetailExpense(older, candidatesById)) return false;
	const price = parseCents(older.typicalAmount);
	if (!hasSettledMonthlyPrice(oldRows, price) || newRows.some(({amountCents}) => amountCents !== price)) return false;
	const words = ({merchantKey, personTransfer}: RecurringCandidate) => {
		const name = foldName(parseMerchantKey(merchantKey).name);
		return (personTransfer ? name.replace(/^transfer (?:to|from)\s+/, '') : name).split(/[\s-]+/);
	};
	const a = words(oldRows[0]);
	const b = words(newRows[0]);
	const [shorter, longer] = a.length < b.length ? [a, b] : [b, a];
	if (shorter.length < 2 || shorter.length === longer.length || a[0] !== b[0] || a.at(-1) !== b.at(-1)) return false;
	let index = 0;
	for (const word of longer) if (word === shorter[index]) index++;
	return index === shorter.length && occupiesMonthlySlots(oldRows, newRows);
}

function compatible(
	older: UndatedRecurringSeries,
	newer: UndatedRecurringSeries,
	candidatesById: ReadonlyMap<string, RecurringCandidate>,
): boolean {
	if (
		older.direction !== newer.direction ||
		older.currency !== newer.currency ||
		older.cadence !== newer.cadence ||
		older.amountKind !== 'FIXED' ||
		newer.amountKind !== 'FIXED'
	)
		return false;
	const rows = [...older.transactionIds, ...newer.transactionIds].map((id) => candidatesById.get(id)!);
	if (!sharesPayeeEvidence(rows) || rows.some(({personTransfer}) => personTransfer)) return false;
	if (isOrdinaryRetailExpense(older, candidatesById)) return false;
	const oldPrice = parseCents(older.typicalAmount);
	const newPrice = parseCents(newer.typicalAmount);
	return nearAmount(newPrice, oldPrice);
}

function sharesPayeeEvidence(rows: readonly RecurringCandidate[]): boolean {
	const purposes = new Set(rows.map(({category}) => category));
	return (
		purposes.size === 1 &&
		!purposes.has(null) &&
		!rows.some(isPersonTransferCategory) &&
		new Set(rows.flatMap(({recipientIbans}) => recipientIbans ?? [])).size <= 1
	);
}

function continuesName(olderSeries: UndatedRecurringSeries, newerSeries: UndatedRecurringSeries): boolean {
	const older = normalizedPayeeName(olderSeries.name, olderSeries.direction);
	const newer = normalizedPayeeName(newerSeries.name, olderSeries.direction);
	if (!older || !newer || older === newer) return false;
	return older.startsWith(`${newer} `) || newer.startsWith(`${older} `);
}
