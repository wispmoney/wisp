import {addDays, laterDate} from '@core/time/days';

import {toUnits} from '../connections/file-account-balance';
import type {BalanceUse, CoveredPeriod} from '../transactions/imported-row-records';

export type DayBalance = {day: string; units: bigint; holdsPending: boolean};

export type CurrentBalance = Omit<DayBalance, 'holdsPending'> & {source: 'bank' | 'removed' | 'stated' | 'file'};

export type CoveredBlock = {from: string; through: string; parts: CoveredPeriod[]};

export type BookedBetween = (after: string, through: string, withPending?: boolean) => bigint;

type StatedBalance = Omit<DayBalance, 'day'> & {followsItsRows: boolean; use: BalanceUse | undefined};

export type BalanceStretch = {through: string; units: bigint | null; holdsPending: boolean};

export const NO_LAST_DAY = '9999-12-31';

export function linkedDays(from: string): CoveredPeriod {
	return {from, through: NO_LAST_DAY, firstPayment: from, opening: null, stated: null};
}

export function balanceAfter({day, units, holdsPending}: DayBalance, on: string, bookedBetween: BookedBetween): bigint {
	return units + bookedBetween(day, on, holdsPending) - bookedBetween(on, day, holdsPending);
}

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
	current: CurrentBalance,
	blocks: readonly CoveredBlock[],
	bookedBetween: BookedBetween,
): BalanceStretch[] {
	const stretches: BalanceStretch[] = [];
	let counted: DayBalance = {...current, holdsPending: true};
	let later: CoveredBlock | null = null;
	let uncoveredThrough: string | null = null;

	for (const earlier of [...blocks].reverse()) {
		const {through} = earlier;
		const holdsCurrent = !later && through >= current.day;
		const kept = earlier.parts.some(({stated}) => stated?.use === 'decides alone');
		if (holdsCurrent && current.source !== 'stated' && !kept) {
			later = earlier;
			continue;
		}
		if (later && later.from > addDays(through, 1)) uncoveredThrough = addDays(later.from, -1);
		const isBeforeGap = uncoveredThrough !== null;
		const isNewest = !later;
		const known = [
			counted.units - bookedBetween(through, counted.day, counted.holdsPending),
			...openingBalances(later, through, bookedBetween),
		];
		const stated = lastStatedBalances(earlier, bookedBetween).filter(
			({followsItsRows, use}) => isBeforeGap || followsItsRows || use === 'decides alone' || (isNewest && use),
		);
		if (stated.length === 0 && isBeforeGap) continue;
		const restart = stated.find(({use}) => use !== 'confirms');
		const agrees = stated.some(({units}) => known.includes(units));
		if (restart && (kept || !agrees)) {
			const {units, holdsPending} = restart;
			const inGap = uncoveredThrough && agrees ? units + bookedBetween(through, uncoveredThrough) : null;
			if (uncoveredThrough) stretches.push({through: uncoveredThrough, units: inGap, holdsPending});
			counted = {day: through, units, holdsPending};
			stretches.push({through, units, holdsPending});
		}
		later = earlier;
		uncoveredThrough = null;
	}
	if (uncoveredThrough) stretches.push({through: uncoveredThrough, units: null, holdsPending: false});
	return current.source === 'stated' ? endedBefore(stretches, current.day, bookedBetween) : stretches;
}

export function withDayBalance(
	stretches: readonly BalanceStretch[],
	{day, units, holdsPending}: DayBalance,
	current: CurrentBalance,
	bookedBetween: BookedBetween,
): BalanceStretch[] {
	const later = stretches.filter(({through}) => through > day);
	const end = {through: current.day, units: current.units, holdsPending: true};
	return [...later, {through: day, units, holdsPending}, ...endedBefore([...stretches, end], day, bookedBetween)];
}

function endedBefore(
	stretches: readonly BalanceStretch[],
	day: string,
	bookedBetween: BookedBetween,
): BalanceStretch[] {
	const dayBefore = addDays(day, -1);
	const earlier = stretches.filter(({through}) => through < day);
	const [cut] = stretches
		.filter(({through}) => through >= day)
		.sort((one, other) => one.through.localeCompare(other.through));
	if (!cut || earlier.some(({through}) => through === dayBefore)) return earlier;
	const {holdsPending} = cut;
	const units = cut.units === null ? null : cut.units - bookedBetween(dayBefore, cut.through, holdsPending);
	return [{through: dayBefore, units, holdsPending}, ...earlier];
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

export function followsFromPayments(part: CoveredPeriod, bookedBetween: BookedBetween): boolean {
	const {from, opening, stated} = part;
	if (opening === null || !stated) return false;
	const after = coversFirstDay(part) ? addDays(from, -1) : from;
	return toUnits(opening) + bookedBetween(after, stated.day) === toUnits(stated.amount);
}

function lastStatedBalances({through, parts}: CoveredBlock, bookedBetween: BookedBetween): StatedBalance[] {
	const kept = parts.filter(({stated}) => stated?.use === 'decides alone');
	const stated = (kept.length > 0 ? kept : parts).flatMap((part) => {
		const {stated: balance} = part;
		if (!balance) return [];
		const units = toUnits(balance.amount);
		const followsItsRows = followsFromPayments(part, bookedBetween);
		return {day: balance.day, units, followsItsRows, use: balance.use, holdsPending: balance.holdsPending ?? false};
	});
	const lastDay = stated.filter(({use}) => use !== 'confirms').reduce((last, {day}) => laterDate(last, day), '');
	return stated
		.filter(({day, use}) => day === lastDay || use === 'confirms')
		.sort((one, other) => Number(other.followsItsRows) - Number(one.followsItsRows))
		.map(({day, units, ...balance}) => ({
			...balance,
			units: units + bookedBetween(day, through, balance.holdsPending),
		}));
}
