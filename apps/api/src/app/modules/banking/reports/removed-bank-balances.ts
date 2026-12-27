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
	balanceDays,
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

type OwnPeriod = Omit<RemovedBankPeriod, 'firstBalance'>;

type Kept = Map<CoveredPeriod, 'first balance' | 'last balance'>;

type Connection = 'to the newest balance' | 'to a newer balance' | null;

// apps/api/docs/totals-and-reports.md, "What a removed bank leaves": days connected to a newer balance count back from it, all others from the balance stored for their period.
export function accountStretches(history: AccountHistory, bookedBetween: BookedBetween): BalanceStretch[] {
	const current = history.current ?? newestLastBalance(history);
	if (!current) return [];
	const blocks = joinCoveredDays(partsToCount(history, current, bookedBetween));
	const stretches = countBackOverCoveredDays(current, blocks, bookedBetween);
	return history.current ? stretches : [{through: current.day, units: current.units}, ...stretches];
}

function newestLastBalance({removed}: AccountHistory): CurrentBalance | null {
	const latestFirst = removed.toReversed();
	const [newest] = latestFirst.filter(({lastBalance}) => lastBalance !== null).sort(newestFirst);
	return newest ? {day: newest.through, units: toUnits(newest.lastBalance!), source: 'bank'} : null;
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
	const added = own.map((period) => {
		const {from, through, lastBalance} = period;
		const units = history.current && balanceOn(history, through, bookedBetween);
		const dayBefore = addDays(from, -1);
		if (units === null) {
			const movesDaysBefore = balanceOn(history, dayBefore, bookedBetween) !== null;
			return {...period, lastBalance: movesDaysBefore ? null : lastBalance};
		}
		const hadNoBalance = history.linked.some((days) => days.through === through && !days.stated);
		if (hadNoBalance && history.removed.some((older) => older.through === dayBefore))
			return {...period, lastBalance: null};
		const firstBalance = formatUnits(units);
		const isKnownInside = history.current!.day >= from;
		return {...period, lastBalance: lastBalance ?? (isKnownInside ? firstBalance : null), firstBalance};
	});
	return [...settledPeriods(history.removed), ...added];
}

function keptDays({current, removed}: AccountHistory): Kept {
	const isNewest = current?.source === 'removed';
	const kept = removed.map(({from, through, lastBalance, firstBalance, onlyBalance}, index) => {
		const days = onlyBalance ? balanceDays(from) : linkedDays(from);
		if (isNewest && index === removed.length - 1) return [days, 'first balance'] as const;
		const isFirst = isNewest && firstBalance !== undefined;
		const amount = isFirst ? firstBalance : lastBalance;
		const stated = amount === null ? null : {day: through, amount, byBank: 'keeps' as const};
		return [{...days, through, stated}, isFirst ? 'first balance' : 'last balance'] as const;
	});
	return new Map(kept.reverse());
}

function partsToCount(history: AccountHistory, current: CurrentBalance, bookedBetween: BookedBetween): CoveredPeriod[] {
	const {linked, statements} = history;
	if (history.removed.length === 0) return [...linked, ...statements];
	const isProven = (days: CoveredPeriod) => followsFromPayments(days, bookedBetween);
	const kept = keptDays(history);
	const blocks = joinCoveredDays([...linked, ...statements.filter(isProven), ...kept.keys()]);
	const withLast = blocksWithLastBalance(blocks, kept);
	const counted: CoveredPeriod[] = [];
	let unproven = statements.filter((days) => !isProven(days));
	let newer: {block: CoveredBlock; connection: Connection} | null = null;
	for (const block of blocks.toReversed()) {
		const connection = connectionOf(block, newer, current, kept);
		const hasLast = withLast.has(block);
		const hasFirst = block.parts.some((part) => part.stated && kept.get(part) === 'first balance');
		if (
			hasLast ||
			(hasFirst && !connection && isJoinedToNewest(block, [...blocks.flatMap(({parts}) => parts), ...unproven]))
		)
			unproven = unproven.flatMap((part) => separatedFrom(block, part));
		if (hasLast || connection === 'to the newest balance') counted.push(...withOneBalance(block, connection, kept));
		else counted.push(...block.parts);
		const ownConnection = block.parts.some(({stated}) => stated) ? 'to a newer balance' : null;
		newer = {block, connection: connection ?? ownConnection};
	}
	return [...counted, ...unproven];
}

function blocksWithLastBalance(blocks: readonly CoveredBlock[], kept: Kept): Set<CoveredBlock> {
	const found = new Set<CoveredBlock>();
	for (const [index, block] of blocks.entries()) {
		const earlier = blocks[index - 1];
		const continuesOne = found.has(earlier) && continues(block, earlier);
		if (continuesOne || block.parts.some((part) => kept.get(part) === 'last balance')) found.add(block);
	}
	return found;
}

function connectionOf(
	block: CoveredBlock,
	newer: {block: CoveredBlock; connection: Connection} | null,
	{source, day}: CurrentBalance,
	kept: Kept,
): Connection {
	const holdsNewest = block.parts.some(
		(part) =>
			part.through === NO_LAST_DAY ||
			(source === 'file' && !kept.has(part) && part.from <= day && part.through >= day),
	);
	if (holdsNewest) return 'to the newest balance';
	return newer && continues(newer.block, block) ? newer.connection : null;
}

function continues({from, parts}: CoveredBlock, earlier: CoveredBlock): boolean {
	const hasPayments = parts.some((part) => part.from === from && (part.firstPayment ?? part.opening) !== null);
	return hasPayments && from <= addDays(earlier.through, 1);
}

function withOneBalance({parts}: CoveredBlock, connection: Connection, kept: Kept): CoveredPeriod[] {
	const latestRemovalFirst = [...kept.keys()].filter((part) => parts.includes(part));
	const [newest] = [...parts.filter((part) => !kept.has(part)), ...latestRemovalFirst]
		.filter(({stated}) => stated && !connection)
		.sort(newestFirst);
	return parts.map((part) => {
		if (part === newest && !kept.has(part)) return {...part, stated: {byBank: 'keeps', ...newest.stated!}};
		if (part === newest || !kept.has(part) || !part.stated) return part;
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
