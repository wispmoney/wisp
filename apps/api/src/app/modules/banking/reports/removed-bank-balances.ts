import {addDays, earlierDate, laterDate} from '@core/time/days';

import {formatUnits, toUnits} from '../connections/file-account-balance';
import type {ShownBalances} from '../sync/last-account-sync.service';
import {
	type OwnBalance,
	type RemovedBankPeriod,
	periodsWithPayments,
	settledPeriods,
} from '../sync/removed-bank-periods';
import {
	type AccountHistory,
	type Balance,
	type OwnPeriod,
	countOn,
	firstSource,
	isIn,
	onScreen,
	provenBy,
	signed,
	sourcesOf,
} from './balance-sources';
import {
	type BalanceStretch,
	type CurrentBalance,
	NO_LAST_DAY,
	countBackOverCoveredDays,
	joinCoveredDays,
} from './balances-across-gaps';
import type {Payments} from './payments-between';

export function accountStretches(history: AccountHistory, payments: Payments): BalanceStretch[] {
	const {linked, removed, statements} = history;
	const {current} = history;
	if (removed.length === 0)
		return current ? countBackOverCoveredDays(current, joinCoveredDays([...linked, ...statements]), payments) : [];
	const {lastDays, balanceOf} = balancesByDay(history, payments);
	return lastDays.map((through) => ({through, ...(balanceOf(through) ?? {units: null, holds: []})}));
}

export function ownBalance(
	{from, through}: Pick<OwnPeriod, 'from' | 'through'>,
	{day, units}: Pick<CurrentBalance, 'day' | 'units'>,
	kind: OwnBalance['kind'],
	payments: Payments,
): OwnBalance | null {
	const before = addDays(from, -1);
	const holds = kind === 'booked' ? [] : 'all';
	const sent = signed((after, until) => payments.sentBetween(after, until, holds));
	const opening = units + sent(day, before);
	const closing = opening + payments.sentBetween(before, through, []);
	const isOutdated = day < before && closing !== opening;
	if (isOutdated) return null;
	return {opening: formatUnits(opening), closing: formatUnits(closing), kind};
}

export function periodsOnceRemoved(
	history: AccountHistory,
	own: {periods: readonly OwnPeriod[]; ofCurrentDay: OwnBalance | null; broughtBy: ShownBalances['broughtBy']},
	removedAt: string,
	payments: Payments,
): RemovedBankPeriod[] {
	const {current, removed} = history;
	const last = own.periods.at(-1);
	const isNewOnLastDay = own.broughtBy === 'a sync without payments' && !isBalanceOf(last, current, own.ofCurrentDay);
	const isAfterLastDay = current !== null && current.day > (last?.through ?? '');
	const isAlone =
		current !== null && ((isAfterLastDay && own.broughtBy !== 'the last sync with payments') || isNewOnLastDay);
	const periods = own.periods.map(({available, ...period}): RemovedBankPeriod => {
		const holdsCurrent = current !== null && !isAlone && period.through === last!.through;
		const shownOn = (day: string) => onScreen(current!, payments)(day).units;
		const isCountedOver = current !== null && removed.length === 0 && !isAlone && available !== null;
		const isShown = holdsCurrent || (isCountedOver && shownOn(available.day) === available.units);
		const shown = current && isShown ? formatUnits(shownOn(addDays(period.from, -1))) : null;
		const sent = period.own ?? (holdsCurrent ? ownBalance(period, current, 'available', payments) : null);
		return {...period, own: sent, removedAt, holdsCurrent, shown};
	});
	const kept = [...settledPeriods(removed), ...periods];
	if (!isAlone) return kept;
	const amount = formatUnits(current.units);
	const ofDay = own.ofCurrentDay ?? {opening: amount, closing: amount, kind: 'available'};
	return [...kept, {from: null, through: current.day, shown: null, own: ofDay, removedAt, holdsCurrent: true}];
}

function isBalanceOf(
	period: OwnPeriod | undefined,
	current: CurrentBalance | null,
	booked: OwnBalance | null,
): boolean {
	const last = period?.own?.kind === 'booked' ? toUnits(period.own.closing) : null;
	const shown = period?.available?.units ?? last;
	return current?.units === shown && (!booked || (last !== null && toUnits(booked.closing) === last));
}

// apps/api/docs/totals-and-reports.md, "What a removed bank leaves": each day counts on from the opening balance of the source that decides it.
function balancesByDay(history: AccountHistory, payments: Payments) {
	const {current} = history;
	const sources = sourcesOf(history, payments);
	const withoutBalance = [...periodsWithPayments(history.removed), ...history.linkedPeriods]
		.filter(({own}) => own === null)
		.map(({from, through}) => ({from, through, stated: null}));
	const unproven = [...withoutBalance, ...history.statements.filter((days) => !provenBy(days, payments))];
	const currentFrom = firstDayOfCurrent(history, [...sources, ...unproven]);
	const ofCurrent = current && onScreen(current, payments);
	const isDecided = (day: string) => day >= currentFrom || sources.some((source) => isIn(day, source));

	const openingsOf = (day: string): bigint[] => {
		const before = addDays(day, -1);
		const starting = sources.filter(({from}) => from === day);
		const asShown = starting.filter(({rank}) => rank === 'as shown');
		const inSources = (asShown.length > 0 ? asShown : starting).flatMap(({on}) => on(before)?.units ?? []);
		if (day >= currentFrom) {
			if (!ofCurrent) return [];
			const {units, holds} = ofCurrent(before);
			return holds === 'all' ? [units] : [units, ...inSources];
		}
		if (!isDecided(day)) {
			const balance = fromUnproven(day);
			return balance ? [balance.units - payments.bookedBetween(before, day)] : [];
		}
		return inSources;
	};
	const fromUnproven = (day: string): Balance | null => {
		const [statement] = unproven
			.filter((each) => isIn(day, each))
			.sort((one, other) => other.through.localeCompare(one.through));
		if (!statement) return null;
		const {through, stated} = statement;
		const next = [currentFrom, ...sources.map(({from}) => from)].filter((from) => from > day).sort()[0];
		if (through >= addDays(next, -1)) {
			const [units] = openingsOf(next);
			return units === undefined ? null : countOn({day: addDays(next, -1), units}, [], payments)(day);
		}
		return stated && countOn({day: through, units: toUnits(stated.amount)}, [], payments)(day);
	};
	const inGap = (day: string): Balance | null => {
		const covers = [...sources, ...unproven];
		if (covers.some((each) => isIn(day, each))) return null;
		const next = [currentFrom, ...covers.map(({from}) => from)].filter((from) => from > day).sort()[0];
		const before = covers
			.map(({through}) => through)
			.filter((through) => through < day)
			.sort()
			.at(-1);
		const openings = openingsOf(next);
		const opened = addDays(next, -1);
		if (!before) return openings.length > 0 ? countOn({day: opened, units: openings[0]}, [], payments)(day) : null;
		const earlier = balanceOf(before);
		if (!earlier) return null;
		const later = countOn({day: before, units: earlier.units}, earlier.holds, payments);
		return openings.includes(later(opened).units) ? later(day) : null;
	};
	const balanceOf = (day: string): Balance | null => {
		if (day >= currentFrom) return ofCurrent && ofCurrent(day);
		return isDecided(day) ? firstSource(sources, day)!.on(day) : (fromUnproven(day) ?? inGap(day));
	};

	const changes = [
		...sources.flatMap(({from, through, facts}) => [
			addDays(from, -1),
			from,
			addDays(through, 1),
			...facts.map(({day}) => day),
		]),
		...sources.flatMap(({facts}) => facts.map(({day}) => addDays(day, 1))),
		...unproven.flatMap(({from, through}) => [from, addDays(through, 1)]),
		...payments.pendingBookedOn,
		currentFrom,
	];
	const countsOnlyBooked = current && ofCurrent?.(current.day).holds !== 'all';
	const lastDays = [...new Set(changes.map((day) => addDays(day, -1)))].filter(
		(day) =>
			day <
			(countsOnlyBooked ? [currentFrom, current.day, ...payments.pendingBookedOn].sort().at(-1)! : currentFrom),
	);
	return {lastDays, balanceOf};
}

function firstDayOfCurrent(
	{current, linked}: AccountHistory,
	covered: ReadonlyArray<{from: string; through: string; rank?: string}>,
): string {
	if (!current) return NO_LAST_DAY;
	const {day, source} = current;
	const linkedFrom = linked.find(({through}) => through === NO_LAST_DAY)?.from;
	const [shownFrom] = covered
		.flatMap(({rank, from}) => (rank === 'as shown' ? from : []))
		.sort()
		.reverse();
	const latestFrom = linkedFrom ?? shownFrom;
	const lastDay = covered
		.filter(({from}) => !latestFrom || from < latestFrom)
		.reduce((last, {through}) => laterDate(last, through), '');
	if (linkedFrom) return day > lastDay ? earlierDate(linkedFrom, day) : linkedFrom;
	if (latestFrom) return day > lastDay ? day : latestFrom;
	const isObserved = source === 'bank' || source === 'removed';
	if (day === lastDay || (day > lastDay && isObserved) || (day < lastDay && source === 'stated')) return day;
	return addDays(lastDay, 1);
}
