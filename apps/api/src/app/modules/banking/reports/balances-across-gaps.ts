import {addDays, laterDate} from '@core/time/days';

import {toUnits} from '../connections/file-account-balance';
import type {BankBalanceUse, CoveredPeriod} from '../transactions/imported-row-records';

export type DayBalance = {day: string; units: bigint};

export type CoveredBlock = {from: string; through: string; parts: CoveredPeriod[]};

type BookedBetween = (after: string, through: string) => bigint;

type StatedBalance = {units: bigint; followsItsRows: boolean; byBank: BankBalanceUse | undefined};

type BalanceStretch = {through: string; units: bigint | null};

export function joinCoveredDays(parts: readonly CoveredPeriod[]): CoveredBlock[] {
	const blocks: CoveredBlock[] = [];
	for (const part of joinStatementsThatFollowOn(parts)) {
		const last = blocks.at(-1);
		if (last && (part.from < last.through || (part.from === last.through && coversFirstDay(part)))) {
			last.through = laterDate(last.through, part.through);
			last.parts.push(part);
		} else blocks.push({from: part.from, through: part.through, parts: [part]});
	}
	return blocks;
}

// apps/api/docs/totals-and-reports.md, "Balances over time": a balance counts back over covered days, and only a proven older balance restarts the count, apart from the exceptions named there.
export function countBackOverCoveredDays(
	current: DayBalance,
	blocks: readonly CoveredBlock[],
	bookedBetween: BookedBetween,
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
		const isBeforeGap = uncoveredThrough !== null;
		const isNewest = !later;
		const stated = lastStatedBalances(earlier, bookedBetween).filter(
			({followsItsRows, byBank}) => isBeforeGap || followsItsRows || (isNewest && byBank),
		);
		if (stated.length === 0 && isBeforeGap) continue;
		const known = [
			counted.units - bookedBetween(through, counted.day),
			...openingBalances(later, through, bookedBetween),
			...bankBalances(later, through, bookedBetween),
		];
		const restart = stated.find(({byBank}) => byBank !== 'confirms');
		if (restart && !stated.some(({units}) => known.includes(units))) {
			if (uncoveredThrough) stretches.push({through: uncoveredThrough, units: null});
			counted = {day: through, units: restart.units};
			stretches.push({through, units: restart.units});
		}
		later = earlier;
		uncoveredThrough = null;
	}
	if (uncoveredThrough) stretches.push({through: uncoveredThrough, units: null});
	return stretches;
}

function joinStatementsThatFollowOn(parts: readonly CoveredPeriod[]): CoveredPeriod[] {
	const joined: CoveredPeriod[] = [];
	for (const part of [...parts].sort(byFirstDay)) {
		const index = joined.findIndex((earlier) => followsOn(part, earlier));
		if (index < 0) joined.push(part);
		else {
			const {from, opening, firstPayment} = joined[index];
			joined[index] = {...part, from, opening, firstPayment: firstPayment ?? part.firstPayment};
		}
	}
	return joined;
}

function followsOn({from, opening}: CoveredPeriod, earlier: CoveredPeriod): boolean {
	const {through, stated} = earlier;
	return (
		opening !== null &&
		earlier.opening !== null &&
		stated !== null &&
		toUnits(stated.amount) === toUnits(opening) &&
		from >= through &&
		from <= addDays(through, 1)
	);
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

function openingBalances(block: CoveredBlock | null, day: string, bookedBetween: BookedBetween): bigint[] {
	if (!block) return [];
	return block.parts.flatMap(({from, opening}) =>
		from === block.from && opening !== null ? toUnits(opening) - bookedBetween(day, addDays(from, -1)) : [],
	);
}

function bankBalances(block: CoveredBlock | null, day: string, bookedBetween: BookedBetween): bigint[] {
	if (!block) return [];
	return lastStatedBalances(block, bookedBetween).flatMap(({byBank, units}) =>
		byBank ? [units - bookedBetween(day, block.through)] : [],
	);
}

function lastStatedBalances({through, parts}: CoveredBlock, bookedBetween: BookedBetween): StatedBalance[] {
	const stated = parts.flatMap((part) => {
		const {from, opening, stated: balance} = part;
		if (!balance) return [];
		const units = toUnits(balance.amount);
		const followsItsRows =
			opening !== null &&
			toUnits(opening) + bookedBetween(coversFirstDay(part) ? addDays(from, -1) : from, balance.day) === units;
		return {day: balance.day, units, followsItsRows, byBank: balance.byBank};
	});
	const lastDay = stated
		.filter(({byBank}) => byBank !== 'confirms')
		.reduce((last, {day}) => laterDate(last, day), '');
	return stated
		.filter(({day, byBank}) => day === lastDay || byBank === 'confirms')
		.sort((one, other) => Number(other.followsItsRows) - Number(one.followsItsRows))
		.map(({day, units, ...balance}) => ({...balance, units: units + bookedBetween(day, through)}));
}
