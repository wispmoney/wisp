import {addDays, laterDate} from '@core/time/days';

import {toUnits} from '../connections/file-account-balance';
import type {CoveredPeriod} from '../transactions/imported-row-records';

export type DayBalance = {day: string; units: bigint};

export type CoveredBlock = {from: string; through: string; parts: CoveredPeriod[]};

type StatedBalance = {units: bigint; followsItsRows: boolean};

type BalanceStretch = {through: string; units: bigint | null};

export function joinCoveredDays(parts: readonly CoveredPeriod[]): CoveredBlock[] {
	const blocks: CoveredBlock[] = [];
	for (const part of [...parts].sort(byFirstDay)) {
		const last = blocks.at(-1);
		if (last && (part.from < last.through || (part.from === last.through && coversFirstDay(part)))) {
			last.through = laterDate(last.through, part.through);
			last.parts.push(part);
		} else blocks.push({from: part.from, through: part.through, parts: [part]});
	}
	return blocks;
}

// apps/api/docs/totals-and-reports.md, "Balances over time": a balance counts back over covered days, and an older stated balance is asked only at uncovered days, or where a statement's own payments prove it.
export function countBackOverCoveredDays(
	current: DayBalance,
	blocks: readonly CoveredBlock[],
	bookedBetween: (after: string, through: string) => bigint,
): BalanceStretch[] {
	const stretches: BalanceStretch[] = [];
	let counted = current;
	let later: CoveredBlock | null = null;
	let uncoveredThrough: string | null = null;

	for (const earlier of [...blocks].reverse()) {
		const {through} = earlier;
		if (!later && through >= current.day) {
			later = earlier;
			continue;
		}
		if (later && later.from > addDays(through, 1)) uncoveredThrough = addDays(later.from, -1);
		const isUncovered = !later || uncoveredThrough !== null;
		const stated = lastStatedBalances(earlier, bookedBetween)
			.filter(({followsItsRows}) => isUncovered || followsItsRows)
			.map(({units}) => units);
		if (stated.length === 0) {
			if (!uncoveredThrough) later = earlier;
			continue;
		}
		const known = [
			counted.units - bookedBetween(through, counted.day),
			...openingBalances(later, through, bookedBetween),
		];
		if (!stated.some((units) => known.includes(units))) {
			if (uncoveredThrough) stretches.push({through: uncoveredThrough, units: null});
			counted = {day: through, units: stated[0]};
			stretches.push({through, units: stated[0]});
		}
		later = earlier;
		uncoveredThrough = null;
	}
	if (uncoveredThrough) stretches.push({through: uncoveredThrough, units: null});
	return stretches;
}

function byFirstDay(one: CoveredPeriod, other: CoveredPeriod): number {
	return (
		one.from.localeCompare(other.from) ||
		Number(coversFirstDay(other)) - Number(coversFirstDay(one)) ||
		one.through.localeCompare(other.through) ||
		(one.stated?.amount ?? '').localeCompare(other.stated?.amount ?? '')
	);
}

function coversFirstDay({from, firstPayment}: CoveredPeriod): boolean {
	return firstPayment === from;
}

function openingBalances(
	block: CoveredBlock | null,
	day: string,
	bookedBetween: (after: string, through: string) => bigint,
): bigint[] {
	if (!block) return [];
	return block.parts.flatMap(({from, opening}) =>
		from === block.from && opening !== null ? toUnits(opening) - bookedBetween(day, addDays(from, -1)) : [],
	);
}

function lastStatedBalances(
	{through, parts}: CoveredBlock,
	bookedBetween: (after: string, through: string) => bigint,
): StatedBalance[] {
	const stated = parts.flatMap(({from, opening, stated: balance}) => {
		if (!balance) return [];
		const units = toUnits(balance.amount);
		const followsItsRows =
			opening !== null && toUnits(opening) + bookedBetween(addDays(from, -1), balance.day) === units;
		return {day: balance.day, units, followsItsRows};
	});
	const day = stated.reduce((last, balance) => laterDate(last, balance.day), '');
	return stated
		.filter((balance) => balance.day === day)
		.sort((one, other) => Number(other.followsItsRows) - Number(one.followsItsRows))
		.map(({units, followsItsRows}) => ({units: units + bookedBetween(day, through), followsItsRows}));
}
