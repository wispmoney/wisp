import {addDays, earlierDate} from '@core/time/days';

import type {CoveredPeriod} from '../transactions/imported-row-records';
import {
	type BalanceStretch,
	type BookedBetween,
	type CurrentBalance,
	type DayBalance,
	countBackOverCoveredDays,
	joinCoveredDays,
	openingBalances,
	provenBalances,
} from './balances-across-gaps';

export type RemovedBank = {
	from: string;
	through: string;
	last: (DayBalance & {isBooked: boolean}) | null;
	shown: DayBalance | null;
	before: CoveredPeriod[];
};

export type AccountHistory = {
	current: CurrentBalance | null;
	removed: readonly RemovedBank[];
	parts: readonly CoveredPeriod[];
};

const NO_LAST_DAY = '9999-12-31';

// apps/api/docs/totals-and-reports.md, "What a removed bank leaves": the days up to its last one count from the bank's own balance, as while it was linked; nothing from after them changes more than which of its balances that is.
export function accountStretches(
	{current, removed, parts}: AccountHistory,
	bookedBetween: BookedBetween,
): BalanceStretch[] {
	const [bank, ...older] = [...removed].sort((one, other) => other.through.localeCompare(one.through));
	if (!bank) return current ? countBackOverCoveredDays(current, joinCoveredDays(parts), bookedBetween) : [];
	const asWhileLinked = (from: DayBalance, before: readonly CoveredPeriod[]) =>
		accountStretches(
			{
				current: {...from, source: 'bank'},
				removed: older,
				parts: [...parts.filter((part) => part.from <= bank.through), ...before, linkedDays(bank.from)],
			},
			bookedBetween,
		);
	if (current?.source === 'removed' && bank.shown) return asWhileLinked(bank.shown, bank.before);
	if (!bank.last)
		return accountStretches(
			{
				current,
				removed: older,
				parts: [...parts, ...bank.before, {...linkedDays(bank.from), through: bank.through}],
			},
			bookedBetween,
		);

	const lastDay = current ? earlierDate(bank.through, addDays(current.day, -1)) : bank.through;
	const {later, start, isBlank} = daysAfter(bank, bank.last, {current, parts, lastDay}, bookedBetween);
	const before = bank.last.isBooked && start === bank.last ? bank.before.filter(isNotOnlyShown) : bank.before;
	const own = asWhileLinked(start, before).filter(({through}) => through < lastDay);
	const at = (day: string) => start.units + bookedBetween(start.day, day) - bookedBetween(day, start.day);
	const gap = later.from && later.from > addDays(lastDay, 1) ? addDays(later.from, -1) : null;
	return [
		...later.stretches,
		...(gap ? [{through: gap, units: isBlank ? null : at(gap)}] : []),
		{through: lastDay, units: at(lastDay)},
		...own,
	];
}

function daysAfter(
	{shown}: RemovedBank,
	last: NonNullable<RemovedBank['last']>,
	{current, parts, lastDay}: Pick<AccountHistory, 'current' | 'parts'> & {lastDay: string},
	bookedBetween: BookedBetween,
) {
	const blocks = joinCoveredDays(parts.filter(({through}) => through > lastDay));
	if (!current || blocks.length === 0) return {later: {from: null, stretches: []}, start: last, isBlank: false};
	const stretches = countBackOverCoveredDays(current, blocks, bookedBetween).filter(({through}) => through > lastDay);
	const {from} = blocks[0];
	const counted = stretches.filter(({through}) => through >= from).at(-1) ?? {
		through: current.day,
		units: current.units,
	};
	const agreesWith = ({day, units}: DayBalance) =>
		counted.units !== null &&
		counted.units - bookedBetween(day, counted.through) + bookedBetween(counted.through, day) === units;
	const isShownStill =
		shown !== null && current.source === 'bank' && counted.units === current.units && agreesWith(shown);
	const [byStatement] = last.isBooked ? [] : provenBalances(blocks[0], last.day, bookedBetween);
	const proven = byStatement === undefined ? last : {day: last.day, units: byStatement};
	const isOpened = openingBalances(blocks[0], last.day, bookedBetween).includes(proven.units);
	return {
		later: {from, stretches},
		start: isShownStill ? shown : proven,
		isBlank: !isShownStill && !isOpened && !agreesWith(proven),
	};
}

function isNotOnlyShown({stated}: CoveredPeriod): boolean {
	return stated?.byBank !== 'confirms';
}

function linkedDays(from: string): CoveredPeriod {
	return {from, through: NO_LAST_DAY, firstPayment: from, opening: null, stated: null};
}
