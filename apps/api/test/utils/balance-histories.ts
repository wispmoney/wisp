import {addDays, laterDate} from '@core/time/days';
import {formatUnits, toUnits} from '@modules/banking/connections/file-account-balance';
import type {AccountHistory} from '@modules/banking/reports/balance-sources';
import {linkedDays} from '@modules/banking/reports/balances-across-gaps';
import {paymentsOf} from '@modules/banking/reports/payments-between';
import {ownBalance, periodsOnceRemoved} from '@modules/banking/reports/removed-bank-balances';
import type {CoveredPeriod} from '@modules/banking/transactions/imported-row-records';

import {balancesOf} from './balance-stories';

type Payment = {day: string; units: bigint; isStored: boolean; isFromFile?: boolean};
type BankDays = {from: string; through: string; booked: bigint | null; shown: bigint; hasOtherKind?: boolean};
type SyncedBank = BankDays & {before: BankDays | null; shownOn?: string};
export type SmallHistory = {
	payments: Payment[];
	statements: CoveredPeriod[];
	bank: SyncedBank;
	olderBank: SyncedBank | null;
};
type LaterState = {name: string; account: AccountHistory; payments: Payment[]};
type SecondLink = LaterState & {second: SyncedBank; fetched: boolean; linked: AccountHistory; later: AccountHistory[]};

const OPENING = toUnits('100');
export const day = (index: number) => addDays('2025-06-01', index);
const instant = (index: number) => `${day(100 + index)}T00:00:00.000Z`;

function randomFrom(seed: number) {
	let state = seed * 7919 + 17;
	return (below: number) => {
		state = (state * 48271) % 2147483647;
		return Math.floor((state / 2147483647) * below);
	};
}

const sum = (payments: readonly Payment[], after: string, through: string) =>
	payments.reduce((total, each) => (each.day > after && each.day <= through ? total + each.units : total), 0n);

function storedPayments(payments: readonly Payment[]) {
	return paymentsOf(
		payments
			.filter(({isStored}) => isStored)
			.map(({day: on, units, isFromFile = false}) => ({day: on, units, pending: null, isFromFile})),
	);
}

export function smallHistory(seed: number): SmallHistory {
	const random = randomFrom(seed);
	const chance = (percent: number) => random(100) < percent;
	const payments = Array.from({length: 9}, () => ({
		day: day(random(25)),
		units: toUnits(['5', '10', '20', '-10', '-40'][random(5)]),
		isStored: !chance(20),
	}));
	const held = (on: string) => OPENING + sum(payments, '', on);
	const statement = (from: number, through: number): CoveredPeriod => {
		const kind = random(5);
		const closing = held(day(through)) + (kind === 1 ? toUnits('10') : 0n);
		return {
			from: day(from),
			through: day(through),
			firstPayment: null,
			opening: kind === 0 ? null : formatUnits(held(day(from))),
			stated: {day: day(through), amount: formatUnits(closing), holds: 'as proven'},
		};
	};
	const pending = [0n, 0n, toUnits('1000'), toUnits('-20')][random(4)];
	const days = (from: number, through: number): BankDays => ({
		from: day(from),
		through: day(through),
		booked: chance(75) ? held(day(through)) : null,
		shown: held(day(through)) + pending,
	});
	const olderBank = chance(35) ? {...days(2, 5 + random(3)), before: null} : null;
	const before = chance(45) ? days(9 + random(3), 13 + random(2)) : null;
	const bank = {...days(before ? 16 + random(3) : 8 + random(9), 24), before};
	const statements = Array.from({length: random(3)}, () => {
		const from = 1 + random(20);
		return statement(from, from + 1 + random(24 - from));
	});
	return {payments, statements, bank, olderBank};
}

export function variedHistory(seed: number): SmallHistory {
	const history = smallHistory(seed);
	const random = randomFrom(seed + 5000);
	const pending = () => [0n, toUnits('30'), toUnits('1000'), toUnits('-20')][random(4)];
	const varied = (bank: BankDays): BankDays => ({...bank, shown: bank.shown + pending()});
	const {bank, olderBank, payments} = history;
	const through = day(5 + random(14));
	const isAfterOlder = !olderBank || (bank.before !== null && bank.before.through > through);
	const before = isAfterOlder ? bank.before : null;
	const firstAfterOlder = olderBank ? laterDate(before?.from ?? '', addDays(through, 1)) : (before?.from ?? '');
	const older = olderBank && {...olderBank, through, shown: OPENING + sum(payments, '', through)};
	const lastPayment = payments.reduce((last, each) => (each.day > last ? each.day : last), bank.from);
	return {
		...history,
		bank: {
			...bank,
			before: before && {...varied(before), from: firstAfterOlder, hasOtherKind: random(4) === 0},
			shownOn: random(3) === 0 ? lastPayment : bank.through,
		},
		olderBank: older && {...older, ...varied(older), booked: random(4) === 0 ? null : older.shown, before: null},
	};
}

function broughtBefore({from, through, booked, shown, hasOtherKind}: BankDays): CoveredPeriod[] {
	const covered = {from, through, firstPayment: from, opening: null};
	const available = {day: through, amount: formatUnits(shown), holds: 'all' as const};
	if (booked === null) return [{...covered, stated: hasOtherKind ? null : {...available, use: 'restarts'}}];
	const restart: CoveredPeriod = {
		...covered,
		stated: {day: through, amount: formatUnits(booked), use: 'restarts', holds: []},
	};
	return hasOtherKind ? [restart] : [restart, {...covered, stated: {...available, use: 'confirms'}}];
}

function ownPeriod({from, through, booked, shown, hasOtherKind}: BankDays, payments: readonly Payment[]) {
	const kind = booked === null ? 'available' : 'booked';
	const own = ownBalance({from, through}, {day: through, units: booked ?? shown}, kind, storedPayments(payments));
	return {from, through, own, available: hasOtherKind ? null : {day: through, units: shown}};
}

function ownPeriods({before, ...bank}: SyncedBank, payments: readonly Payment[]) {
	return [...(before ? [ownPeriod(before, payments)] : []), ownPeriod(bank, payments)];
}

export function whileLinked({bank, olderBank, statements, payments}: SmallHistory): AccountHistory {
	const older = olderBank && {
		...ownPeriod(olderBank, payments),
		shown: null,
		removedAt: instant(1),
		holdsCurrent: false,
	};
	return {
		current: {day: bank.shownOn ?? bank.through, units: bank.shown, source: 'bank'},
		linked: [...(bank.before && !older ? broughtBefore(bank.before) : []), linkedDays(bank.from)],
		linkedPeriods: older ? ownPeriods(bank, payments) : [],
		removed: older ? [older] : [],
		statements,
	};
}

function removed(linked: AccountHistory, bank: SyncedBank, payments: readonly Payment[]): AccountHistory {
	const own = {
		periods: ownPeriods(bank, payments),
		ofCurrentDay: null,
		broughtBy: 'the last sync with payments' as const,
	};
	return {
		current: linked.current && {...linked.current, source: 'removed'},
		linked: [],
		linkedPeriods: [],
		removed: periodsOnceRemoved(linked, own, instant(linked.removed.length + 2), storedPayments(payments)),
		statements: linked.statements,
	};
}

export function onceRemoved(history: SmallHistory): AccountHistory {
	return removed(whileLinked(history), history.bank, history.payments);
}

const IMPORTED_LATER = instant(9);

const NOVEMBER_PAYMENT: Payment = {day: day(32), units: toUnits('50'), isStored: true};

export function unconnectedStates(history: SmallHistory): LaterState[] {
	const account = onceRemoved(history);
	const {payments, bank} = history;
	const own = bank.booked ?? bank.shown;
	const later = [...payments, NOVEMBER_PAYMENT];
	const typed = (state: LaterState): LaterState => ({
		...state,
		name: `${state.name}, then a typed balance`,
		account: {...state.account, current: {day: day(40), units: toUnits('700'), source: 'stated'}},
	});
	const inFile = (name: string, units: bigint, statements: CoveredPeriod[]): LaterState => ({
		name,
		payments: later,
		account: {
			...account,
			current: {day: day(33), units, source: 'file'},
			statements: [...account.statements, ...statements],
		},
	});
	const statement = (from: number, opening: bigint | null, closing: bigint): CoveredPeriod => ({
		from: day(from),
		through: day(33),
		firstPayment: null,
		opening: opening === null ? null : formatUnits(opening),
		importedAt: IMPORTED_LATER,
		stated: {day: day(33), amount: formatUnits(closing), holds: 'as proven'},
	});
	const fifty = NOVEMBER_PAYMENT.units;
	const newBank: SyncedBank = {
		from: day(30),
		through: day(35),
		booked: bank.shown + fifty,
		shown: own + fifty,
		before: null,
	};
	const linkedAgain: AccountHistory = {
		...account,
		current: {day: day(35), units: newBank.shown, source: 'bank'},
		linked: [linkedDays(newBank.from)],
		linkedPeriods: ownPeriods(newBank, later),
	};
	const removedAgain = {
		name: 'a second removal',
		payments: later,
		account: removed(linkedAgain, newBank, later),
	};
	const files = [
		inFile('a running balance without a statement', toUnits('1250'), []),
		inFile('a statement that opens at the booked balance', own + fifty, [statement(30, own, own + fifty)]),
		inFile('a statement that opens at the shown balance', bank.shown + fifty, [
			statement(30, bank.shown, bank.shown + fifty),
		]),
		inFile('a statement without an opening balance', own + fifty, [statement(30, null, own + fifty)]),
		inFile('an unproven statement from the next day', toUnits('900'), [statement(25, own, toUnits('900'))]),
		inFile('an unproven statement over covered days', toUnits('900'), [statement(15, own, toUnits('900'))]),
	];
	const onCoveredDay = {day: day(23), units: toUnits('1250'), source: 'file' as const};
	const typedAtOnce = {day: bank.through, units: toUnits('700'), source: 'stated' as const};
	return [
		{
			name: 'a balance typed on the last day',
			payments,
			account: {...account, current: typedAtOnce},
		},
		typed({name: 'nothing else', payments, account}),
		...(history.statements.every(({through}) => through < onCoveredDay.day)
			? [{name: 'a running balance of a covered day', payments, account: {...account, current: onCoveredDay}}]
			: []),
		...files,
		...files.map(typed),
		{name: 'a new link after a gap', payments: later, account: linkedAgain},
		{
			name: 'a new link after a gap, with a balance from before the last covered day',
			payments: later,
			account: {...linkedAgain, current: {...linkedAgain.current!, day: day(10)}},
		},
		removedAgain,
		typed(removedAgain),
	];
}

export function secondLinks(history: SmallHistory): SecondLink[] {
	const {bank} = history;
	const late: Payment = {day: bank.through, units: toUnits('20'), isStored: true};
	const payments = [...history.payments, late, NOVEMBER_PAYMENT];
	const held = (on: string) => OPENING + sum(payments, '', on);
	const pending = bank.shown - (bank.booked ?? bank.shown);
	const covering = (from: string, through: string, shownOn = through): SyncedBank => ({
		from,
		through,
		booked: bank.booked && held(through),
		shown: held(through) + pending,
		before: null,
		shownOn,
	});
	const links: Array<{name: string; second: SyncedBank; fetched?: false}> = [
		{name: 'on the same day, over covered days', second: covering(day(20), bank.through)},
		{name: 'on the same day, from that day', second: covering(bank.through, bank.through)},
		{name: 'later, over covered days', second: covering(day(20), day(35))},
		{name: 'after a gap', second: covering(day(30), day(35))},
		{name: 'after a gap, with a balance of the last covered day', second: covering(day(30), day(35), bank.through)},
		{name: 'on the same day, without payments', second: covering(bank.through, bank.through), fetched: false},
		{name: 'after a gap, without payments', second: covering(day(35), day(35)), fetched: false},
	];
	return links.map(({name, second, fetched = true}) => {
		const shownOn = second.shownOn!;
		const linked: AccountHistory = {
			...onceRemoved(history),
			current: {day: shownOn, units: second.shown, source: 'bank'},
			linked: fetched ? [linkedDays(second.from)] : [],
			linkedPeriods: fetched ? ownPeriods(second, payments) : [],
		};
		const last = formatUnits(second.booked ?? second.shown);
		const kind = second.booked === null ? ('available' as const) : ('booked' as const);
		const own = {
			periods: [...linked.linkedPeriods],
			ofCurrentDay: {opening: last, closing: last, kind},
			broughtBy: fetched ? ('the last sync with payments' as const) : ('a sync without payments' as const),
		};
		const account: AccountHistory = {
			...linked,
			current: {...linked.current!, source: 'removed'},
			linked: [],
			linkedPeriods: [],
			removed: periodsOnceRemoved(linked, own, instant(8), storedPayments(payments)),
		};
		const typed = {day: day(40), units: toUnits('700'), source: 'stated' as const};
		const linkedLater: AccountHistory = {
			...account,
			current: {day: day(50), units: toUnits('1250'), source: 'bank'},
			linked: [linkedDays(day(45))],
		};
		return {name, second, fetched, payments, linked, account, later: [{...account, current: typed}, linkedLater]};
	});
}

export function withStatementInsideBreak(history: SmallHistory): AccountHistory[] {
	const {bank, payments} = history;
	const {before} = bank;
	if (!before || addDays(before.through, 1) >= bank.from) return [];
	const account = onceRemoved(history);
	const through = addDays(before.through, 1);
	return [before.from, before.through].map((from) => {
		const opening = OPENING + sum(payments, '', from);
		const closing = opening + storedPayments(payments).between(from, through, []);
		const statement: CoveredPeriod = {
			from,
			through,
			firstPayment: null,
			opening: formatUnits(opening),
			importedAt: IMPORTED_LATER,
			stated: {day: through, amount: formatUnits(closing), holds: 'as proven'},
		};
		return {...account, statements: [...account.statements, statement]};
	});
}

export function withoutABank({statements}: SmallHistory): AccountHistory[] {
	const last = [...statements].sort((one, other) => one.through.localeCompare(other.through)).at(-1);
	if (!last) return [];
	const closing = {day: last.through, units: toUnits(last.stated!.amount), source: 'file' as const};
	const typed = {day: day(27), units: toUnits('700'), source: 'stated' as const};
	return [closing, typed].map((current) => ({current, linked: [], linkedPeriods: [], removed: [], statements}));
}

export function amountsOf(
	account: AccountHistory,
	payments: readonly Payment[],
	days: readonly string[],
): Array<string | null> {
	const balanceOn = balancesOf(account, storedPayments(payments));
	return days.map((each) => {
		const balance = balanceOn(each);
		return balance && String(Number(formatUnits(balance.units)));
	});
}
