import {addDays} from '@core/time/days';

import {formatUnits, toUnits} from '../connections/file-account-balance';
import {type RemovedBankPeriod, settledPeriods} from '../sync/removed-bank-periods';
import type {CoveredPeriod} from '../transactions/imported-row-records';
import {
	type BalanceStretch,
	type BookedBetween,
	type CoveredBlock,
	type CurrentBalance,
	NO_LAST_DAY,
	countBackOverCoveredDays,
	followsFromPayments,
	followsOn,
	joinCoveredDays,
	linkedDays,
} from './balances-across-gaps';

export type AccountHistory = {
	current: CurrentBalance | null;
	linked: readonly CoveredPeriod[];
	removed: readonly RemovedBankPeriod[];
	statements: readonly CoveredPeriod[];
};

type Days = Pick<CoveredPeriod, 'from' | 'through'>;

type OwnPeriod = Pick<RemovedBankPeriod, 'from' | 'through' | 'balance'>;

type Uses = Map<CoveredPeriod, 'first balance' | 'last balance'>;

type Connection = 'to the newest balance' | 'to a newer balance' | null;

// apps/api/docs/totals-and-reports.md, "What a removed bank leaves": days connected to a newer balance count back from it, all others from the balance stored for their period.
export function accountStretches(history: AccountHistory, bookedBetween: BookedBetween): BalanceStretch[] {
	const {current} = history;
	if (current)
		return countBackOverCoveredDays(
			current,
			joinCoveredDays(partsToCount(history, current, bookedBetween)),
			bookedBetween,
		);
	const [newest] = history.removed.filter(({balance}) => balance !== null).sort(newestFirst);
	if (!newest) return [];
	const own = {day: newest.through, units: toUnits(newest.balance!), source: 'bank' as const};
	const blocks = joinCoveredDays(partsToCount(history, own, bookedBetween));
	return [{through: own.day, units: own.units}, ...countBackOverCoveredDays(own, blocks, bookedBetween)];
}

export function balanceOn(history: AccountHistory, day: string, bookedBetween: BookedBetween): bigint | null {
	const [stretch] = accountStretches(history, bookedBetween)
		.filter(({through}) => through >= day)
		.sort((one, other) => one.through.localeCompare(other.through));
	const counted = stretch ?? (history.current && {through: history.current.day, units: history.current.units});
	if (!counted || counted.units === null) return null;
	return counted.units - bookedBetween(day, counted.through);
}

export function periodsOnceRemoved(
	history: AccountHistory,
	own: readonly OwnPeriod[],
	bookedBetween: BookedBetween,
): RemovedBankPeriod[] {
	const added = own.map(({from, through, balance}) => {
		const units = history.current && balanceOn(history, through, bookedBetween);
		const dayBefore = addDays(from, -1);
		if (units === null) {
			const movesDaysBefore = balanceOn(history, dayBefore, bookedBetween) !== null;
			return {from, through, balance: movesDaysBefore ? null : balance};
		}
		const hadNoBalance = history.linked.some((days) => days.through === through && !days.stated);
		if (hadNoBalance && history.removed.some((older) => older.through === dayBefore))
			return {from, through, balance: null};
		const untilNewer = formatUnits(units);
		const isKnownInside = history.current!.day >= from;
		return {from, through, balance: balance ?? (isKnownInside ? untilNewer : null), untilNewer};
	});
	return [...settledPeriods(history.removed), ...added];
}

function removedDays({current, removed}: AccountHistory): Uses {
	const isNewest = current?.source === 'removed';
	return new Map(
		removed.map(({from, through, balance, untilNewer}, index) => {
			if (isNewest && index === removed.length - 1) return [linkedDays(from), 'first balance'];
			const isFirst = isNewest && untilNewer !== undefined;
			const amount = isFirst ? untilNewer : balance;
			const stated = amount === null ? null : {day: through, amount, byBank: 'keeps' as const};
			const days = {from, through, firstPayment: from, opening: null, stated};
			return [days, isFirst ? 'first balance' : 'last balance'];
		}),
	);
}

function partsToCount(history: AccountHistory, current: CurrentBalance, bookedBetween: BookedBetween): CoveredPeriod[] {
	const {linked, statements} = history;
	if (history.removed.length === 0) return [...linked, ...statements];
	const isProven = (days: CoveredPeriod) => followsFromPayments(days, bookedBetween);
	const uses = removedDays(history);
	const blocks = joinCoveredDays([...linked, ...statements.filter(isProven), ...uses.keys()]);
	const leading = blocksLeadingToLast(blocks, uses);
	const counted: CoveredPeriod[] = [];
	let unproven = statements.filter((days) => !isProven(days));
	let newer: {from: string; connection: Connection} | null = null;
	for (const block of blocks.reverse()) {
		const connection = connectionOf(block, newer, current, uses);
		const isLast = leading.has(block);
		const isFirst = block.parts.some((part) => part.stated && uses.get(part) === 'first balance');
		if (
			isLast ||
			(isFirst && !connection && isJoinedToNewest(block, [...blocks.flatMap(({parts}) => parts), ...unproven]))
		)
			unproven = unproven.flatMap((part) => separatedFrom(block, part));
		counted.push(
			...(isLast || connection === 'to the newest balance'
				? withOneBalance(block, connection, uses)
				: block.parts),
		);
		const isCounted = connection !== null || block.parts.some(({stated}) => stated);
		newer = {from: block.from, connection: connection ?? (isCounted ? 'to a newer balance' : null)};
	}
	return [...counted, ...unproven];
}

function blocksLeadingToLast(blocks: readonly CoveredBlock[], uses: Uses): Set<CoveredBlock> {
	const leading = new Set<CoveredBlock>();
	for (const [index, block] of blocks.entries()) {
		const earlier = blocks[index - 1];
		const followsOne = leading.has(earlier) && block.from <= addDays(earlier.through, 1);
		if (followsOne || block.parts.some((part) => uses.get(part) === 'last balance')) leading.add(block);
	}
	return leading;
}

function connectionOf(
	{through, parts}: CoveredBlock,
	newer: {from: string; connection: Connection} | null,
	current: CurrentBalance,
	uses: Uses,
): Connection {
	const holdsNewest = parts.some(
		(part) =>
			part.through === NO_LAST_DAY ||
			(current.source === 'file' && !uses.has(part) && part.from <= current.day && part.through >= current.day),
	);
	if (holdsNewest) return 'to the newest balance';
	return newer && newer.from <= addDays(through, 1) ? newer.connection : null;
}

function withOneBalance({parts}: CoveredBlock, connection: Connection, uses: Uses): CoveredPeriod[] {
	const [last] = connection
		? []
		: parts
				.filter(({stated}) => stated)
				.sort((one, other) => newestFirst(one, other) || Number(uses.has(one)) - Number(uses.has(other)));
	return parts.map((part) => {
		if (part === last && !last.stated!.byBank) return {...part, stated: {...last.stated!, byBank: 'keeps'}};
		if (part === last || !uses.has(part) || !part.stated) return part;
		return {...part, stated: connection ? {...part.stated, byBank: 'restarts'} : null};
	});
}

function separatedFrom(block: CoveredBlock, part: CoveredPeriod): CoveredPeriod[] {
	return splitAfter(part, block.through).map((each) =>
		block.parts.some((other) => followsOn(each, other) || followsOn(other, each)) ? {...each, opening: null} : each,
	);
}

function isJoinedToNewest({through}: CoveredBlock, parts: readonly CoveredPeriod[]): boolean {
	return joinCoveredDays(parts).find((block) => block.through >= through)?.through === NO_LAST_DAY;
}

function splitAfter(part: CoveredPeriod, day: string): CoveredPeriod[] {
	if (part.from > day || part.through < day) return [part];
	const nextDay = addDays(day, 1);
	const upToDay = {...part, through: day, stated: null};
	return part.through === day ? [upToDay] : [upToDay, {...part, from: nextDay, firstPayment: nextDay, opening: null}];
}

function newestFirst(one: Days, other: Days): number {
	return other.through.localeCompare(one.through);
}
