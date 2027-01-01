import {addDays, laterDate} from '@core/time/days';

import {formatUnits, toUnits} from '../connections/file-account-balance';
import {
	type OwnBalance,
	type RemovedBankPeriod,
	periodsWithPayments,
	settledPeriods,
} from '../sync/removed-bank-periods';
import {
	type AccountHistory,
	type Balance,
	type BalanceStretch,
	type CurrentBalance,
	type HistoryOnceRemoved,
	type LinkedBank,
	type OwnPeriod,
	countOn,
	firstSource,
	isIn,
	provenBy,
	signed,
	sourcesOf,
} from './balance-sources';
import {countBackOverCoveredDays, joinCoveredDays} from './balances-across-gaps';
import type {Payments} from './payments-between';

export const NO_LAST_DAY = '9999-12-31';

export function accountStretches({linked, ...history}: AccountHistory, payments: Payments): BalanceStretch[] {
	const {current, statements} = history;
	const hadBank = linked !== null || history.removed.length > 0;
	if (!hadBank) return current ? countBackOverCoveredDays(current, joinCoveredDays(statements), payments) : [];
	const removed = linked ? periodsOnceRemoved({...history, linked}, payments) : history.removed;
	const {lastDays, balanceOf} = balancesByDay({...history, removed}, payments);
	return lastDays.map((through) => ({through, ...(balanceOf(through) ?? {units: null, holdsPending: false})}));
}

export function ownBalance(
	{from, through}: Pick<OwnPeriod, 'from' | 'through'>,
	{day, units}: Pick<CurrentBalance, 'day' | 'units'>,
	kind: OwnBalance['kind'],
	payments: Payments,
): OwnBalance | null {
	const before = addDays(from, -1);
	const sent = signed(kind === 'booked' ? payments.bookedAndSentBetween : payments.sentBetween);
	const opening = units + sent(day, before);
	const closing = opening + payments.bookedAndSentBetween(before, through);
	const isOutdated = day < before && closing !== opening;
	if (isOutdated) return null;
	return {opening: formatUnits(opening), closing: formatUnits(closing), kind};
}

export function periodsOnceRemoved(
	{current, removed, linked}: Omit<AccountHistory, 'linked' | 'statements'> & {linked: LinkedBank},
	payments: Payments,
): RemovedBankPeriod[] {
	const {readAt: removedAt, ...own} = linked;
	const last = own.periods.at(-1);
	const isNewOnLastDay = own.broughtBy === 'a sync without payments' && !isBalanceOf(last, current, own.ofCurrentDay);
	const isAfterLastDay = current !== null && current.day > (last?.through ?? '');
	const isAlone =
		current !== null && ((isAfterLastDay && own.broughtBy !== 'the last sync with payments') || isNewOnLastDay);
	const kindOfCurrent = current && !current.holdsPending ? {isBookedOnly: true as const} : {};
	const periods = own.periods.map(({available, ...period}): RemovedBankPeriod => {
		const holdsCurrent = current !== null && !isAlone && period.through === last!.through;
		const shownOn = (day: string) => countOn(current!, current!.holdsPending, payments)(day).units;
		const isCountedOver = current !== null && removed.length === 0 && !isAlone && available !== null;
		const isShown = holdsCurrent || (isCountedOver && shownOn(available.day) === available.units);
		const shown = current && isShown ? formatUnits(shownOn(addDays(period.from, -1))) : null;
		const sent = period.own ?? (holdsCurrent ? ownBalance(period, current, 'available', payments) : null);
		return {...period, own: sent, removedAt, holdsCurrent, shown, ...(isShown && kindOfCurrent)};
	});
	const kept = [...settledPeriods(removed), ...periods];
	if (!isAlone) return kept;
	const amount = formatUnits(current.units);
	const ofDay = own.ofCurrentDay ?? {opening: amount, closing: amount, kind: 'available'};
	const ofOneDay = {from: null, through: current.day, shown: null, own: ofDay, removedAt, holdsCurrent: true};
	return [...kept, {...ofOneDay, ...kindOfCurrent}];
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
function balancesByDay(history: HistoryOnceRemoved, payments: Payments) {
	const {current} = history;
	const sources = sourcesOf(history, payments);
	const withoutBalance = periodsWithPayments(history.removed)
		.filter(({own}) => own === null)
		.map(({from, through}) => ({from, through, stated: null}));
	const unproven = [...withoutBalance, ...history.statements.filter((days) => !provenBy(days, payments))];
	const currentFrom = firstDayOfCurrent(history, [...sources, ...unproven]);
	const ofCurrent = current && countOn(current, current.holdsPending, payments);
	const isDecided = (day: string) => day >= currentFrom || sources.some((source) => isIn(day, source));

	const openingsOf = (day: string): Balance[] => {
		const before = addDays(day, -1);
		const starting = sources.filter(({from}) => from === day);
		const asShown = starting.filter(({rank}) => rank === 'as shown');
		const inSources = (asShown.length > 0 ? asShown : starting).flatMap(({on}) => on(before) ?? []);
		if (day >= currentFrom) {
			if (!ofCurrent) return [];
			const balance = ofCurrent(before);
			return balance.holdsPending ? [balance] : [balance, ...inSources];
		}
		if (isDecided(day)) return inSources;
		const balance = fromUnproven(day);
		return balance ? [countOn({day, units: balance.units}, balance.holdsPending, payments)(before)] : [];
	};
	const countBackFrom = (next: string, day: string): Balance | null => {
		const [opening] = openingsOf(next);
		return opening
			? countOn({day: addDays(next, -1), units: opening.units}, opening.holdsPending, payments)(day)
			: null;
	};
	const fromUnproven = (day: string): Balance | null => {
		const [statement] = unproven
			.filter((each) => isIn(day, each))
			.sort((one, other) => other.through.localeCompare(one.through));
		if (!statement) return null;
		const {through, stated} = statement;
		const next = [currentFrom, ...sources.map(({from}) => from)].filter((from) => from > day).sort()[0];
		if (through >= addDays(next, -1)) return countBackFrom(next, day);
		return stated && countOn({day: through, units: toUnits(stated.amount)}, false, payments)(day);
	};
	const inGap = (day: string): Balance | null => {
		const covers = [...sources, ...unproven];
		const next = [currentFrom, ...covers.map(({from}) => from)].filter((from) => from > day).sort()[0];
		const before = covers
			.map(({through}) => through)
			.filter((through) => through < day)
			.sort()
			.at(-1);
		if (!before) return countBackFrom(next, day);
		const earlier = balanceOf(before);
		if (!earlier) return null;
		const later = countOn({day: before, units: earlier.units}, earlier.holdsPending, payments);
		const reached = later(addDays(next, -1)).units;
		return openingsOf(next).some(({units}) => units === reached) ? later(day) : null;
	};
	const balanceOf = (day: string): Balance | null => {
		if (day >= currentFrom) return ofCurrent && ofCurrent(day);
		if (isDecided(day)) return firstSource(sources, day)!.on(day);
		return unproven.some((each) => isIn(day, each)) ? fromUnproven(day) : inGap(day);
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
		currentFrom,
	];
	const countedByHand = current && !current.holdsPending ? [current.day, ...payments.pendingDays] : [];
	const until = [currentFrom, ...countedByHand].sort().at(-1)!;
	const lastDays = [
		...new Set([...changes, ...payments.pendingDays, ...countedByHand].map((day) => addDays(day, -1))),
	].filter((day) => day < until);
	return {lastDays, balanceOf};
}

function firstDayOfCurrent(
	{current}: HistoryOnceRemoved,
	covered: ReadonlyArray<{from: string; through: string; rank?: string}>,
): string {
	if (!current) return NO_LAST_DAY;
	const {day, source} = current;
	const shownFrom = covered
		.flatMap(({rank, from}) => (rank === 'as shown' ? from : []))
		.sort()
		.at(-1);
	const lastDay = covered
		.filter(({from}) => !shownFrom || from < shownFrom)
		.reduce((last, {through}) => laterDate(last, through), '');
	if (shownFrom) return day > lastDay ? day : shownFrom;
	if (day === lastDay || (day > lastDay && source === 'bank') || (day < lastDay && source === 'stated')) return day;
	return addDays(lastDay, 1);
}
