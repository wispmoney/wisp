import {addDays, laterDate} from '@core/time/days';

import {toUnits} from '../connections/file-account-balance';
import type {CoveredPeriod} from '../transactions/imported-row-records';
import {type BalanceStretch, type CurrentBalance, type Fact, provenBy} from './balance-sources';
import type {Payments} from './payments-between';

export type CoveredBlock = {from: string; through: string; parts: CoveredPeriod[]};

type StatedBalance = {units: bigint; followsItsRows: boolean};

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
	let counted: Fact = current;
	let later: CoveredBlock | null = null;
	let uncoveredThrough: string | null = null;

	for (const earlier of [...blocks].reverse()) {
		const {through} = earlier;
		const holdsCurrent = !later && through >= current.day;
		if (holdsCurrent && current.source !== 'stated') {
			later = earlier;
			continue;
		}
		if (later && later.from > addDays(through, 1)) uncoveredThrough = addDays(later.from, -1);
		const isBeforeGap = uncoveredThrough !== null;
		const known = [
			counted.units - payments.madeBetween(through, counted.day),
			...openingBalances(later, through, payments),
		];
		const stated = lastStatedBalances(earlier, payments).filter(
			({followsItsRows}) => isBeforeGap || followsItsRows,
		);
		if (stated.length === 0 && isBeforeGap) continue;
		const agrees = stated.some(({units}) => known.includes(units));
		if (stated.length > 0 && !agrees) {
			const [{units}] = stated;
			if (uncoveredThrough) stretches.push(stretch(uncoveredThrough, null));
			counted = {day: through, units};
			stretches.push(stretch(through, units));
		}
		later = earlier;
		uncoveredThrough = null;
	}
	if (uncoveredThrough) stretches.push(stretch(uncoveredThrough, null));
	return current.source === 'stated' ? endedBefore(stretches, current.day, payments) : stretches;
}

function endedBefore(stretches: readonly BalanceStretch[], day: string, payments: Payments): BalanceStretch[] {
	const dayBefore = addDays(day, -1);
	const earlier = stretches.filter(({through}) => through < day);
	const [cut] = stretches
		.filter(({through}) => through >= day)
		.sort((one, other) => one.through.localeCompare(other.through));
	if (!cut || earlier.some(({through}) => through === dayBefore)) return earlier;
	const units = cut.units === null ? null : cut.units - payments.madeBetween(dayBefore, cut.through);
	return [stretch(dayBefore, units), ...earlier];
}

function stretch(through: string, units: bigint | null): BalanceStretch {
	return {through, units, holdsPending: false};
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

function coversFirstDay({from, firstPayment}: Pick<CoveredPeriod, 'from' | 'firstPayment'>): boolean {
	return firstPayment === from;
}

function openingBalances(block: CoveredBlock | null, day: string, payments: Payments): bigint[] {
	if (!block) return [];
	return block.parts.flatMap(({from, opening}) =>
		from === block.from && opening !== null ? toUnits(opening) - payments.madeBetween(day, addDays(from, -1)) : [],
	);
}

function lastStatedBalances({through, parts}: CoveredBlock, payments: Payments): StatedBalance[] {
	const stated = parts.flatMap((part) =>
		part.stated ? {...part.stated, followsItsRows: provenBy(part, payments) !== null} : [],
	);
	const lastDay = stated.reduce((last, {day}) => laterDate(last, day), '');
	return stated
		.filter(({day}) => day === lastDay)
		.sort((one, other) => Number(other.followsItsRows) - Number(one.followsItsRows))
		.map(({day, amount, followsItsRows}) => ({
			followsItsRows,
			units: toUnits(amount) + payments.madeBetween(day, through),
		}));
}
