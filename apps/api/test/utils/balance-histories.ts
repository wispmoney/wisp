import {addDays} from '@core/time/days';
import {formatUnits, toUnits} from '@modules/banking/connections/file-account-balance';
import {type AccountHistory, type RemovedBank, accountStretches} from '@modules/banking/reports/removed-bank-balances';
import type {CoveredPeriod} from '@modules/banking/transactions/imported-row-records';

type Payment = {day: string; units: bigint; isStored: boolean};
type BankDays = {from: string; through: string; booked: bigint | null; shown: bigint};
type SyncedBank = BankDays & {before: BankDays | null};
export type SmallHistory = {
	payments: Payment[];
	statements: CoveredPeriod[];
	bank: SyncedBank;
	olderBank: SyncedBank | null;
};
type LaterEvent = {
	name: string;
	current: NonNullable<AccountHistory['current']>;
	statements: CoveredPeriod[];
	payments: Payment[];
};

const NO_LAST_DAY = '9999-12-31';
const OPENING = toUnits('100');
export const day = (index: number) => addDays('2025-06-01', index);

function randomFrom(seed: number) {
	let state = seed * 7919 + 17;
	return (below: number) => {
		state = (state * 48271) % 2147483647;
		return Math.floor((state / 2147483647) * below);
	};
}

const sum = (payments: readonly Payment[], after: string, through: string) =>
	payments.reduce((total, each) => (each.day > after && each.day <= through ? total + each.units : total), 0n);

function bookedBetween(payments: readonly Payment[]) {
	const stored = payments.filter(({isStored}) => isStored);
	return (after: string, through: string) => sum(stored, after, through);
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
			stated: {day: day(through), amount: formatUnits(closing)},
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

const covered = (from: string, through: string, stated: CoveredPeriod['stated']): CoveredPeriod => ({
	from,
	through,
	firstPayment: from,
	opening: null,
	stated,
});

function broughtBefore({from, through, booked, shown}: BankDays): CoveredPeriod[] {
	const available = {day: through, amount: formatUnits(shown)};
	if (booked === null) return [covered(from, through, {...available, byBank: 'restarts'})];
	return [
		covered(from, through, {day: through, amount: formatUnits(booked), byBank: 'restarts'}),
		covered(from, through, {...available, byBank: 'confirms'}),
	];
}

const removedBank = ({from, through, booked, shown, before}: SyncedBank): RemovedBank => ({
	from,
	through,
	last: {day: through, units: booked ?? shown, isBooked: booked !== null},
	shown: {day: through, units: shown},
	before: before ? broughtBefore(before) : [],
});

const olderOf = ({olderBank}: SmallHistory) => (olderBank ? [removedBank(olderBank)] : []);

export function whileLinked(history: SmallHistory): AccountHistory {
	const {bank, statements} = history;
	return {
		current: {day: bank.through, units: bank.shown, source: 'bank'},
		removed: olderOf(history),
		parts: [
			...(bank.before ? broughtBefore(bank.before) : []),
			covered(bank.from, NO_LAST_DAY, null),
			...statements,
		],
	};
}

export function onceRemoved(history: SmallHistory, event?: LaterEvent): AccountHistory {
	const {bank, statements} = history;
	return {
		current: event?.current ?? {day: bank.through, units: bank.shown, source: 'removed'},
		removed: [removedBank(bank), ...olderOf(history)],
		parts: [...statements, ...(event?.statements ?? [])],
	};
}

export function laterEvents({bank}: SmallHistory): LaterEvent[] {
	const typed = (units: bigint, on: string): LaterEvent => ({
		name: `a balance of ${formatUnits(units)} typed on ${on}`,
		current: {day: on, units, source: 'stated'},
		statements: [],
		payments: [],
	});
	const statement = (name: string, opening: bigint | null, closing: bigint): LaterEvent => ({
		name: `a statement ${name}`,
		current: {day: day(29), units: closing, source: 'file'},
		statements: [
			{
				from: day(26),
				through: day(29),
				firstPayment: null,
				opening: opening === null ? null : formatUnits(opening),
				stated: {day: day(29), amount: formatUnits(closing)},
			},
		],
		payments: [{day: day(27), units: toUnits('50'), isStored: true}],
	});
	const nextDay = (event: LaterEvent): LaterEvent => ({
		...event,
		name: `${event.name}, the next day`,
		statements: event.statements.map((each) => ({...each, from: day(25)})),
	});
	const thenTyped = (event: LaterEvent, units: bigint): LaterEvent => ({
		...event,
		...{name: `${event.name}, then ${formatUnits(units)} typed`, current: typed(units, day(35)).current},
	});
	const [booked, fifty, other] = [bank.booked ?? bank.shown, toUnits('50'), toUnits('700')];
	const fromShown = statement('that opens at the shown balance', bank.shown, bank.shown + fifty);
	const unproven = statement('that does not follow from its payments', booked, booked + toUnits('60'));
	return [
		typed(other, bank.through),
		typed(other, day(27)),
		statement('that opens at the booked balance', booked, booked + fifty),
		statement('after missing payments', toUnits('300'), toUnits('350')),
		statement('without an opening balance', null, booked + fifty),
		fromShown,
		thenTyped(fromShown, bank.shown + fifty),
		unproven,
		thenTyped(unproven, other),
		...(bank.booked === null ? [] : [nextDay(fromShown), nextDay(unproven), thenTyped(nextDay(unproven), other)]),
	];
}

export function withoutABank({statements}: SmallHistory): AccountHistory[] {
	const last = [...statements].sort((one, other) => one.through.localeCompare(other.through)).at(-1);
	if (!last) return [];
	const closing = {day: last.through, units: toUnits(last.stated!.amount), source: 'file' as const};
	const typed = {day: day(27), units: toUnits('700'), source: 'stated' as const};
	return [closing, typed].map((current) => ({current, removed: [], parts: statements}));
}

export function amountsOf(
	account: AccountHistory,
	payments: readonly Payment[],
	days: readonly string[],
	stretchesOf = accountStretches,
): Array<string | null> {
	const between = bookedBetween(payments);
	const stretches = stretchesOf(account, between);
	return days.map((each) => {
		const [stretch] = stretches
			.filter(({through}) => through >= each)
			.sort((one, other) => one.through.localeCompare(other.through));
		const {through, units} = stretch ?? {through: account.current!.day, units: account.current!.units};
		return units === null ? null : String(Number(formatUnits(units - between(each, through))));
	});
}
