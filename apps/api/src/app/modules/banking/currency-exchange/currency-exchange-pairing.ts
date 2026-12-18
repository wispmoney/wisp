import type {BankGroup} from '../bank-group';
import {compareIds} from '../own-transfer/own-transfer-detection';

export type CurrencyExchangeGroup = BankGroup;

export type CurrencyExchangeLeg = {
	id: string;
	exchangeGroup: CurrencyExchangeGroup;
	date: string | null;
	indicator: string | null;
	amount: string;
	currency: string;
	targetCurrency: string | null;
	baseAmount: string | null;
};

export type CurrencyExchangeCandidate = {
	id: string;
	exchangeGroup: CurrencyExchangeGroup;
	bankAccountId: string;
	date: string | null;
	indicator: 'DBIT' | 'CRDT';
	currency: string;
	targetCurrency: string | null;
};

export function confirmCurrencyExchanges(candidates: readonly CurrencyExchangeCandidate[]): Map<string, string | null> {
	const byDay = new Map<string, CurrencyExchangeCandidate[]>();
	for (const candidate of candidates) {
		if (!candidate.date || candidate.exchangeGroup === null) continue;
		const key = JSON.stringify([candidate.exchangeGroup, candidate.date]);
		byDay.set(key, [...(byDay.get(key) ?? []), candidate]);
	}

	const answers = (debit: CurrencyExchangeCandidate, credit: CurrencyExchangeCandidate) =>
		debit.bankAccountId !== credit.bankAccountId &&
		debit.currency !== credit.currency &&
		(debit.targetCurrency === null || debit.targetCurrency === credit.currency);

	const confirmed = new Map<string, string | null>();
	for (const legs of byDay.values()) {
		const debits = legs.filter(({indicator}) => indicator === 'DBIT');
		const credits = legs.filter(({indicator}) => indicator === 'CRDT');
		for (const debit of debits) {
			const currencies = new Set(
				credits.filter((credit) => answers(debit, credit)).map(({currency}) => currency),
			);
			if (currencies.size === 0) continue;
			confirmed.set(debit.id, debit.targetCurrency ?? (currencies.size === 1 ? [...currencies][0] : null));
		}
		for (const credit of credits) {
			if (debits.some((debit) => answers(debit, credit))) confirmed.set(credit.id, credit.currency);
		}
	}
	return confirmed;
}

export const CURRENCY_EXCHANGE_MAX_GROUP_SIZE = 6;

export const CURRENCY_EXCHANGE_MIN_MARGIN = 0.03;

type Assignment = {cost: number; creditIndexes: number[]};

export function pairCurrencyExchanges(legs: readonly CurrencyExchangeLeg[]): Map<string, string> {
	const groups = new Map<string, {debits: CurrencyExchangeLeg[]; credits: CurrencyExchangeLeg[]}>();
	for (const leg of [...legs].sort((first, second) => compareIds(first.id, second.id))) {
		if (!leg.date || !leg.targetCurrency || leg.exchangeGroup === null) continue;
		const key = JSON.stringify([leg.exchangeGroup, leg.date, leg.targetCurrency]);
		const group = groups.get(key) ?? {debits: [], credits: []};
		if (leg.indicator === 'DBIT') group.debits.push(leg);
		else if (leg.indicator === 'CRDT') group.credits.push(leg);
		else continue;
		groups.set(key, group);
	}

	const pairs = new Map<string, string>();
	for (const {debits, credits} of groups.values()) {
		for (const [debitIndex, creditIndex] of matchGroup(debits, credits).entries()) {
			pairs.set(debits[debitIndex].id, credits[creditIndex].id);
			pairs.set(credits[creditIndex].id, debits[debitIndex].id);
		}
	}
	return pairs;
}

function matchGroup(debits: CurrencyExchangeLeg[], credits: CurrencyExchangeLeg[]): number[] {
	const size = debits.length;
	if (size === 0 || size !== credits.length) return [];
	if (size === 1) return [0];
	if (size > CURRENCY_EXCHANGE_MAX_GROUP_SIZE) return [];

	const debitBases = debits.map(baseMagnitude);
	const creditBases = credits.map(baseMagnitude);
	if (debitBases.includes(null) || creditBases.includes(null)) return [];

	const bestByShape = new Map<string, Assignment>();
	for (const creditIndexes of permutations(size)) {
		const cost = creditIndexes.reduce(
			(total, creditIndex, debitIndex) =>
				total + Math.abs(Math.log(creditBases[creditIndex]! / debitBases[debitIndex]!)),
			0,
		);
		const shape = creditIndexes
			.map((creditIndex, debitIndex) => `${legKey(debits[debitIndex])}>${legKey(credits[creditIndex])}`)
			.sort()
			.join('|');
		const best = bestByShape.get(shape);
		if (!best || cost < best.cost) bestByShape.set(shape, {cost, creditIndexes});
	}

	const [best, runnerUp] = [...bestByShape.values()].sort((first, second) => first.cost - second.cost);
	if (runnerUp && runnerUp.cost - best.cost <= CURRENCY_EXCHANGE_MIN_MARGIN) return [];
	return best.creditIndexes;
}

function baseMagnitude(leg: CurrencyExchangeLeg): number | null {
	const value = leg.baseAmount === null ? Number.NaN : Math.abs(Number(leg.baseAmount));
	return Number.isFinite(value) && value > 0 ? value : null;
}

function legKey(leg: CurrencyExchangeLeg): string {
	return `${leg.currency}:${Math.abs(Number(leg.amount))}`;
}

function* permutations(size: number): Generator<number[]> {
	const visit = function* (prefix: number[], remaining: number[]): Generator<number[]> {
		if (remaining.length === 0) {
			yield prefix;
			return;
		}
		for (const [index, value] of remaining.entries()) {
			yield* visit([...prefix, value], [...remaining.slice(0, index), ...remaining.slice(index + 1)]);
		}
	};
	yield* visit([], [...Array(size).keys()]);
}
