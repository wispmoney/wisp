import {addDays} from '@core/time/days';

export type Payment = {day: string; amount: number};

export type Fact = {
	from: string | null;
	day: string;
	by: 'linked bank' | 'linked bank, earlier' | 'removed bank' | 'statement';
	at: number;
	shown?: number;
	booked?: number;
};

type Facts = {
	facts: readonly Fact[];
	typed: Payment | null;
	newestRemoval: number | null;
	payments: readonly Payment[];
};

type Days = {from: string; day: string; facts: Fact[]};

type Point = {from: string; day: string; opening: number; closing: number};

export const paidBetween = (payments: readonly Payment[], after: string, through: string) =>
	payments.reduce((sum, {day, amount}) => (day > after && day <= through ? sum + amount : sum), 0);

export function balanceWorkedOut({facts, typed, newestRemoval, payments}: Facts, asked: string): number | null {
	if (typed && asked >= typed.day) return typed.amount;

	const stillShown = (fact: Fact, near: readonly Fact[]) =>
		fact.by === 'removed bank' &&
		fact.at === newestRemoval &&
		!near.some((other) => other.by === 'statement' && other.at > fact.at && other.day >= fact.day);
	const amountOf = (fact: Fact, near: readonly Fact[]) => {
		const isShown = fact.by.startsWith('linked') || stillShown(fact, near);
		return (isShown ? (fact.shown ?? fact.booked) : (fact.booked ?? fact.shown))!;
	};
	const order = (fact: Fact) => (fact.by === 'linked bank' ? Infinity : fact.at);
	const latest = (among: readonly Fact[]) =>
		among.reduce((best, fact) =>
			fact.day > best.day || (fact.day === best.day && order(fact) > order(best)) ? fact : best,
		);

	const covered = facts.filter((fact): fact is Fact & {from: string} => fact.from !== null);
	const runs: Days[] = [];
	for (const fact of covered.toSorted((one, other) => one.from.localeCompare(other.from) || one.at - other.at)) {
		const run = runs.at(-1);
		const goesOn = run && fact.from === addDays(run.day, 1) && latest(run.facts).by !== 'statement';
		if (run && (fact.from <= run.day || goesOn)) {
			run.facts.push(fact);
			run.day = [run.day, fact.day].sort()[1];
		} else runs.push({from: fact.from, day: fact.day, facts: [fact]});
	}
	const onDay = (run: Days, day: string) => {
		const fact = latest(run.facts);
		return amountOf(fact, run.facts) - paidBetween(payments, day, fact.day);
	};

	const observed = facts.filter((fact) => {
		const run = runs.find(({from, day}) => from <= fact.day && fact.day <= day);
		return fact.from === null && (!run || latest([...run.facts, fact]) === fact);
	});
	const observedThen = observed.filter(({day}) => day === asked);
	if (observedThen.length > 0) return amountOf(latest(observedThen), observedThen);
	const run = runs.find(({from, day}) => from <= asked && asked <= day);
	if (run) return onDay(run, asked);

	const before = ({day}: Pick<Fact, 'day'>) => addDays(day, -1);
	const points: Point[] = [
		...runs.map((each) => ({
			from: each.from,
			day: each.day,
			opening: onDay(each, addDays(each.from, -1)),
			closing: onDay(each, each.day),
		})),
		...observed.map((fact) => {
			const closing = amountOf(latest(observed.filter(({day}) => day === fact.day)), [fact]);
			return {
				from: fact.day,
				day: fact.day,
				opening: closing - paidBetween(payments, before(fact), fact.day),
				closing,
			};
		}),
	].sort((one, other) => one.day.localeCompare(other.day));
	const earlier = points.findLast(({day}) => day < asked);
	const later = points.find(({from}) => from > asked);
	if (!later) return typed ? typed.amount - paidBetween(payments, asked, typed.day) : (earlier?.closing ?? null);
	const countedBack = (day: string) => later.opening - paidBetween(payments, day, before({day: later.from}));
	return !earlier || countedBack(earlier.day) === earlier.closing ? countedBack(asked) : null;
}
