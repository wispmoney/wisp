import {addDays, laterDate} from '@core/time/days';

import {toUnits} from '../connections/file-account-balance';
import type {BalanceUse, CoveredPeriod, HeldPending} from '../transactions/imported-row-records';
import type {Payments} from './payments-between';

export type DayBalance = {day: string; units: bigint; holds: HeldPending};

export type CurrentBalance = Omit<DayBalance, 'holds'> & {source: 'bank' | 'removed' | 'stated' | 'file'};

export type CoveredBlock = {from: string; through: string; parts: CoveredPeriod[]};

type StatedHolds = NonNullable<CoveredPeriod['stated']>['holds'];

type StatedBalance = Omit<DayBalance, 'day'> & {followsItsRows: boolean; use: BalanceUse | undefined};

export type BalanceStretch = {through: string; units: bigint | null; holds: HeldPending};

export const NO_LAST_DAY = '9999-12-31';

export function linkedDays(from: string): CoveredPeriod {
	return {from, through: NO_LAST_DAY, firstPayment: from, opening: null, stated: null};
}

export function balanceAfter({day, units, holds}: DayBalance, on: string, payments: Payments): bigint {
	return units + payments.between(day, on, holds) - payments.between(on, day, holds);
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
	payments: Payments,
): BalanceStretch[] {
	const stretches: BalanceStretch[] = [];
	let counted: DayBalance = {...current, holds: 'all'};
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
			counted.units - payments.between(through, counted.day, counted.holds),
			...openingBalances(later, through, payments),
		];
		const stated = lastStatedBalances(earlier, payments).filter(
			({followsItsRows, use}) => isBeforeGap || followsItsRows || use === 'decides alone' || (isNewest && use),
		);
		if (stated.length === 0 && isBeforeGap) continue;
		const restart = stated.find(({use}) => use !== 'confirms');
		const agrees = stated.some(({units}) => known.includes(units));
		if (restart && (kept || !agrees)) {
			const {units, holds} = restart;
			const inGap =
				uncoveredThrough && agrees ? units + payments.between(through, uncoveredThrough, holds) : null;
			if (uncoveredThrough) stretches.push({through: uncoveredThrough, units: inGap, holds});
			counted = {day: through, units, holds};
			stretches.push({through, units, holds});
		}
		later = earlier;
		uncoveredThrough = null;
	}
	if (uncoveredThrough) stretches.push({through: uncoveredThrough, units: null, holds: []});
	return current.source === 'stated' ? endedBefore(stretches, current.day, payments) : stretches;
}

export function withDayBalance(
	stretches: readonly BalanceStretch[],
	{day, units, holds}: DayBalance,
	current: CurrentBalance,
	payments: Payments,
): BalanceStretch[] {
	const later = stretches.filter(({through}) => through > day);
	const end: BalanceStretch = {through: current.day, units: current.units, holds: 'all'};
	return [...later, {through: day, units, holds}, ...endedBefore([...stretches, end], day, payments)];
}

function endedBefore(stretches: readonly BalanceStretch[], day: string, payments: Payments): BalanceStretch[] {
	const dayBefore = addDays(day, -1);
	const earlier = stretches.filter(({through}) => through < day);
	const [cut] = stretches
		.filter(({through}) => through >= day)
		.sort((one, other) => one.through.localeCompare(other.through));
	if (!cut || earlier.some(({through}) => through === dayBefore)) return earlier;
	const {holds} = cut;
	const units = cut.units === null ? null : cut.units - payments.between(dayBefore, cut.through, holds);
	return [{through: dayBefore, units, holds}, ...earlier];
}

function joinStatementsThatFollowOn(parts: readonly CoveredPeriod[]): CoveredPeriod[] {
	const joined: CoveredPeriod[] = [];
	for (const part of [...parts].sort(byFirstDay)) {
		const index = joined.findIndex((earlier) => followsOn(part, earlier));
		if (index < 0) joined.push(part);
		else {
			const {from, opening, firstPayment, stated} = joined[index];
			joined[index] = {
				...part,
				from,
				opening,
				firstPayment: firstPayment ?? part.firstPayment,
				stated: part.stated && {...part.stated, holds: heldByBoth(stated!.holds, part.stated.holds)},
			};
		}
	}
	return joined;
}

function heldByBoth(one: StatedHolds, other: StatedHolds): StatedHolds {
	if (typeof one === 'string') return one;
	return typeof other === 'string' ? other : [...one, ...other];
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

function openingBalances(block: CoveredBlock | null, day: string, payments: Payments): bigint[] {
	if (!block) return [];
	return block.parts.flatMap(({from, opening}) =>
		from === block.from && opening !== null ? toUnits(opening) - payments.between(day, addDays(from, -1), []) : [],
	);
}

export function provenStatement(part: CoveredPeriod, payments: Payments): CoveredPeriod | null {
	const holds = provenPending(part, payments);
	return holds && {...part, stated: {...part.stated!, holds}};
}

export function heldPending(part: CoveredPeriod, payments: Payments): HeldPending {
	const {stated} = part;
	if (stated && stated.holds !== 'as proven') return stated.holds;
	return provenPending(part, payments) ?? 'all';
}

function provenPending(part: CoveredPeriod, payments: Payments): HeldPending | null {
	const {from, opening, stated} = part;
	if (opening === null || !stated) return null;
	const {day, amount} = stated;
	const after = coversFirstDay(part) ? addDays(from, -1) : from;
	const paid = toUnits(amount) - toUnits(opening);
	const booked = payments.pendingBookedBy(day);
	if (payments.bookedBetween(after, day) === paid) return booked;
	return payments.between(after, day, 'all') === paid
		? [...new Set([...booked, ...payments.pendingMadeBetween(after, day)])]
		: null;
}

function lastStatedBalances({through, parts}: CoveredBlock, payments: Payments): StatedBalance[] {
	const kept = parts.filter(({stated}) => stated?.use === 'decides alone');
	const stated = (kept.length > 0 ? kept : parts).flatMap((part) => {
		const {stated: balance} = part;
		if (!balance) return [];
		const units = toUnits(balance.amount);
		const followsItsRows = provenPending(part, payments) !== null;
		return {day: balance.day, units, followsItsRows, use: balance.use, holds: heldPending(part, payments)};
	});
	const lastDay = stated.filter(({use}) => use !== 'confirms').reduce((last, {day}) => laterDate(last, day), '');
	return stated
		.filter(({day, use}) => day === lastDay || use === 'confirms')
		.sort((one, other) => Number(other.followsItsRows) - Number(one.followsItsRows))
		.map(({day, units, ...balance}) => ({
			...balance,
			units: units + payments.between(day, through, balance.holds),
		}));
}
