import {addDays} from '@core/time/days';

export type Payment = {day: string; amount: number; isPending?: boolean};

export type Value = {amount: number; holds: 'all' | readonly Payment[]};

export type Fact = {
	from: string | null;
	day: string;
	by: 'linked bank' | 'linked bank, earlier' | 'removed bank' | 'statement';
	at: number;
	shown?: Value;
	own?: Value;
};

type Facts = {
	facts: readonly Fact[];
	typed: Payment | null;
	newestRemoval: number | null;
	payments: readonly Payment[];
};

type Run = {from: string; day: string; facts: Fact[]};

type Point = {from: string; day: string; opening: number; closing: Value};

export function paidBetween(
	payments: readonly Payment[],
	after: string,
	through: string,
	holds: Value['holds'] = [],
): number {
	const isHeld = (payment: Payment) => !payment.isPending || holds === 'all' || holds.includes(payment);
	const counted = payments.filter((payment) => payment.day > after && payment.day <= through && isHeld(payment));
	return counted.reduce((sum, {amount}) => sum + amount, 0);
}

export function balanceWorkedOut({facts, typed, newestRemoval, payments}: Facts, asked: string): Value | null {
	const counted = ({amount, holds}: Value, from: string, to: string): Value => ({
		amount: amount + paidBetween(payments, from, to, holds) - paidBetween(payments, to, from, holds),
		holds,
	});
	const byHand = typed && {amount: typed.amount, holds: 'all' as const};
	if (typed && asked >= typed.day) return counted(byHand!, typed.day, asked);

	const stillShown = (fact: Fact, near: readonly Fact[]) =>
		fact.by === 'removed bank' &&
		fact.at === newestRemoval &&
		!near.some((other) => other.by === 'statement' && other.at > fact.at && other.day >= fact.day);
	const isShown = (fact: Fact, near: readonly Fact[]) => fact.by.startsWith('linked') || stillShown(fact, near);
	const valueOf = (fact: Fact, near: readonly Fact[]) =>
		(isShown(fact, near) ? (fact.shown ?? fact.own) : (fact.own ?? fact.shown))!;
	const order = (fact: Fact) => (fact.by === 'linked bank' ? Infinity : fact.at);
	const latest = (among: readonly Fact[]) =>
		among.reduce((best, fact) =>
			fact.day > best.day || (fact.day === best.day && order(fact) > order(best)) ? fact : best,
		);
	const deciding = (among: readonly Fact[]) => {
		const sure = among.filter((fact) => isShown(fact, among) || valueOf(fact, among).holds !== 'all');
		return latest(sure.length > 0 ? sure : among);
	};

	const covered = facts.filter((fact): fact is Fact & {from: string} => fact.from !== null);
	const runs: Run[] = [];
	for (const fact of covered.toSorted((one, other) => one.from.localeCompare(other.from) || one.at - other.at)) {
		const run = runs.at(-1);
		const goesOn = run && fact.from === addDays(run.day, 1) && latest(run.facts).by !== 'statement';
		if (run && (fact.from <= run.day || goesOn)) {
			run.facts.push(fact);
			run.day = [run.day, fact.day].sort()[1];
		} else runs.push({from: fact.from, day: fact.day, facts: [fact]});
	}
	const onDay = (run: Run, day: string) => {
		const fact = deciding(run.facts);
		return counted(valueOf(fact, run.facts), fact.day, day);
	};

	const observed = facts.filter((fact) => {
		const run = runs.find(({from, day}) => from <= fact.day && fact.day <= day);
		return fact.from === null && (!run || latest([...run.facts, fact]) === fact);
	});
	const observedThen = observed.filter(({day}) => day === asked);
	if (observedThen.length > 0) return valueOf(latest(observedThen), observedThen);
	const run = runs.find(({from, day}) => from <= asked && asked <= day);
	if (run) return onDay(run, asked);

	const points: Point[] = [
		...runs.map((each) => ({
			from: each.from,
			day: each.day,
			opening: onDay(each, addDays(each.from, -1)).amount,
			closing: onDay(each, each.day),
		})),
		...observed.map(({day}) => {
			const closing = valueOf(latest(observed.filter((other) => other.day === day)), []);
			return {from: day, day, opening: counted(closing, day, addDays(day, -1)).amount, closing};
		}),
	].sort((one, other) => one.day.localeCompare(other.day));
	const earlier = points.findLast(({day}) => day < asked);
	const later = points.find(({from}) => from > asked);
	if (!later) {
		if (typed) return counted(byHand!, typed.day, asked);
		return earlier ? counted(earlier.closing, earlier.day, asked) : null;
	}
	const countedBack = (day: string) => counted({amount: later.opening, holds: []}, addDays(later.from, -1), day);
	const agrees = !earlier || countedBack(earlier.day).amount === earlier.closing.amount;
	return agrees ? countedBack(asked) : null;
}
