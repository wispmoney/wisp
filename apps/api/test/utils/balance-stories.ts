import {addDays} from '@core/time/days';
import {formatUnits, toUnits} from '@modules/banking/connections/file-account-balance';
import {linkedDays} from '@modules/banking/reports/balances-across-gaps';
import {type AccountHistory, balanceOn, periodsOnceRemoved} from '@modules/banking/reports/removed-bank-balances';
import {settledPeriods} from '@modules/banking/sync/removed-bank-periods';

import {type Fact, type Payment, balanceWorkedOut, paidBetween} from './balance-worked-out';

export type Link = {
	from: string;
	through: string;
	booked?: number;
	available?: number;
	payments?: Payment[];
	failed?: boolean;
	dated?: string;
	before?: {from: string; through: string; booked: number};
};

const units = (amount: number) => toUnits(String(amount));
const instant = (step: number) => new Date(Date.UTC(2021, 0, 1 + step)).toISOString();
const text = (amount: number | undefined) => (amount === undefined ? null : String(amount));

export class BalanceStory {
	private history: AccountHistory = {current: null, linked: [], removed: [], statements: []};
	private facts: Fact[] = [];
	private typed: Payment | null = null;
	private newestRemoval: number | null = null;
	private payments: Payment[] = [];
	private step = 0;
	private bank: Link | null = null;

	link(bank: Link): this {
		const {from, through, booked, available, payments = [], failed = false, dated = through, before} = bank;
		const shown = available ?? booked!;
		this.step++;
		this.bank = bank;
		this.payments = [...this.payments, ...payments];
		[this.typed, this.newestRemoval] = [null, null];
		if (before)
			this.facts.push({
				...before,
				day: before.through,
				by: 'linked bank, earlier',
				at: this.step,
				shown: before.booked,
			});
		const day = failed ? dated : through;
		this.facts.push({from: failed ? null : from, day, by: 'linked bank', at: this.step, shown, booked});
		const earlier = before && {
			...linkedDays(before.from),
			through: before.through,
			stated: {day: before.through, amount: String(before.booked), byBank: 'restarts' as const},
		};
		this.history = {
			...this.history,
			removed: settledPeriods(this.history.removed),
			current: {day: dated, units: units(shown), source: 'bank'},
			linked: [...(earlier ? [earlier] : []), ...(failed ? [] : [linkedDays(from)])],
		};
		return this;
	}

	remove(): this {
		const {from, through, booked, available, failed, dated = through, before} = this.bank!;
		this.step++;
		const shownOn = (day: string) => this.workedOut(day) ?? undefined;
		const own = this.facts.filter(({by}) => by.startsWith('linked bank'));
		const shown = own.map(({day}) => shownOn(day));
		own.forEach((fact, index) => Object.assign(fact, {by: 'removed bank', shown: shown[index], at: this.step}));
		this.newestRemoval = this.step;
		this.bank = null;
		const last = {
			from: failed ? null : from,
			through: failed ? dated : through,
			settled: text(failed ? booked : (booked ?? available)),
		};
		const removed = periodsOnceRemoved(
			this.history,
			[...(before ? [{...before, settled: text(before.booked)}] : []), last],
			instant(this.step),
			this.bookedBetween(),
		);
		this.history = {...this.history, linked: [], removed, current: {...this.history.current!, source: 'removed'}};
		return this;
	}

	type(day: string, amount: number): this {
		this.step++;
		this.typed = {day, amount};
		this.newestRemoval = null;
		const removed = settledPeriods(this.history.removed);
		this.history = {...this.history, removed, current: {day, units: units(amount), source: 'stated'}};
		return this;
	}

	statement(from: string, through: string, opening: number, payments: Payment[] = []): this {
		this.step++;
		this.payments = [...this.payments, ...payments];
		const closing = opening + paidBetween(this.payments, addDays(from, -1), through);
		this.facts.push({from, day: through, by: 'statement', at: this.step, shown: closing, booked: closing});
		const {current} = this.history;
		const isNewer = !current || through > current.day || (this.newestRemoval !== null && through === current.day);
		const holdsCurrent = !this.bank && isNewer;
		if (holdsCurrent) [this.typed, this.newestRemoval] = [null, null];
		this.history = {
			...this.history,
			current: holdsCurrent ? {day: through, units: units(closing), source: 'file'} : current,
			statements: [
				...this.history.statements,
				{
					from,
					through,
					firstPayment: from,
					opening: String(opening),
					importedAt: instant(this.step),
					stated: {day: through, amount: String(closing)},
				},
			],
		};
		return this;
	}

	withoutStatement(from: string, through: string, opening: number): this {
		const {history, facts, typed, newestRemoval} = this;
		this.statement(from, through, opening);
		Object.assign(this, {history, facts: facts.slice(0, -1), typed, newestRemoval});
		return this;
	}

	storedInOtherOrder(): this {
		this.history = {...this.history, removed: this.history.removed.toReversed()};
		return this;
	}

	shown(day: string): number | null {
		const found = balanceOn(this.history, day, this.bookedBetween());
		return found === null ? null : Number(formatUnits(found));
	}

	workedOut(day: string): number | null {
		const {facts, typed, newestRemoval, payments} = this;
		return balanceWorkedOut({facts, typed, newestRemoval, payments}, day);
	}

	private bookedBetween() {
		return (after: string, through: string) => units(paidBetween(this.payments, after, through));
	}
}
