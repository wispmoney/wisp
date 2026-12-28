import {addDays} from '@core/time/days';
import {
	type FileAnchor,
	type StatedAnchor,
	formatUnits,
	newerBalanceAnchor,
	newestFileAnchor,
	toUnits,
} from '@modules/banking/connections/file-account-balance';
import {linkedDays} from '@modules/banking/reports/balances-across-gaps';
import {type AccountHistory, balanceOn, periodsOnceRemoved} from '@modules/banking/reports/removed-bank-balances';
import {settledPeriods} from '@modules/banking/sync/removed-bank-periods';

import {type Fact, type Payment, balanceWorkedOut, paidBetween} from './balance-worked-out';

type Balances = {booked?: number; available?: number};

export type Link = Balances & {
	from: string;
	through: string;
	payments?: Payment[];
	failed?: boolean;
	dated?: string;
	before?: {from: string; through: string; booked: number};
	balanceOnly?: Balances & {day: string};
	runningOn?: string;
};

const units = (amount: number) => toUnits(String(amount));
const instant = (step: number) => new Date(Date.UTC(2021, 0, 1 + step)).toISOString();
const shownOf = ({booked, available}: Balances) => ({amount: (available ?? booked)!, holdsPending: true});
const ownOf = ({booked, available}: Balances) =>
	booked === undefined ? {amount: available!, holdsPending: true} : {amount: booked, holdsPending: false};

export class BalanceStory {
	private history: AccountHistory = {current: null, linked: [], removed: [], statements: []};
	private facts: Fact[] = [];
	private typed: Payment | null = null;
	private newestRemoval: number | null = null;
	private payments: Payment[] = [];
	private step = 0;
	private bank: Link | null = null;
	private stated: (StatedAnchor & {removedAt?: string}) | null = null;
	private row: FileAnchor | null = null;
	private statementAnchor: FileAnchor | null = null;

	link(bank: Link): this {
		const {from, through, payments = [], failed = false, dated = through, before, balanceOnly, runningOn} = bank;
		this.step++;
		this.bank = bank;
		this.payments = [...this.payments, ...payments];
		[this.typed, this.newestRemoval] = [null, null];
		const by = {by: 'linked bank' as const, at: this.step};
		if (before) {
			const value = ownOf(before);
			this.facts.push({
				...by,
				from: before.from,
				day: before.through,
				by: 'linked bank, earlier',
				shown: value,
				own: value,
			});
		}
		const [shown, own] = [shownOf(balanceOnly ?? bank), ownOf(bank)];
		this.facts.push({...by, from: failed ? null : from, day: failed ? dated : through, shown, own});
		if (balanceOnly) this.facts.push({...by, from: null, day: balanceOnly.day, shown, own: ownOf(balanceOnly)});
		if (runningOn) this.row = {date: runningOn, amount: String(shownOf(bank).amount)};
		const earlier = before && {
			...linkedDays(before.from),
			through: before.through,
			stated: {day: before.through, amount: String(before.booked), use: 'restarts' as const},
		};
		this.history = {
			...this.history,
			removed: settledPeriods(this.history.removed),
			current: {day: balanceOnly?.day ?? dated, units: units(shown.amount), source: 'bank'},
			linked: [...(earlier ? [earlier] : []), ...(failed ? [] : [linkedDays(from)])],
		};
		return this;
	}

	remove(): this {
		const {from, through, booked, available, failed, before, balanceOnly} = this.bank!;
		const lastBalances = balanceOnly ?? {booked, available};
		this.step++;
		const own = this.facts.filter(({by}) => by.startsWith('linked bank'));
		const shown = own.map(({day}) => this.valueOn(day) ?? undefined);
		own.forEach((fact, index) => Object.assign(fact, {by: 'removed bank', shown: shown[index], at: this.step}));
		this.newestRemoval = this.step;
		this.bank = null;
		const settledBy = (balances: Balances) => {
			const {amount, holdsPending} = ownOf(balances);
			return {amount: String(amount), holdsPending};
		};
		const periods = [
			...(before ? [{...before, settled: settledBy(before)}] : []),
			...(failed ? [] : [{from, through, settled: settledBy({booked, available})}]),
		];
		const ofCurrentDay = settledBy(lastBalances);
		const removed = periodsOnceRemoved(
			this.history,
			{periods, ofCurrentDay},
			instant(this.step),
			this.bookedBetween(),
		);
		const {day, units: left} = this.history.current!;
		this.stated = {date: day, amount: formatUnits(left), removedAt: instant(this.step)};
		this.history = {...this.history, linked: [], removed};
		return this.recompute();
	}

	type(day: string, amount: number): this {
		this.step++;
		this.typed = {day, amount};
		this.newestRemoval = null;
		this.stated = {date: day, amount: String(amount)};
		this.history = {...this.history, removed: settledPeriods(this.history.removed)};
		return this.recompute();
	}

	statement(from: string, through: string, opening: number, payments: Payment[] = []): this {
		this.step++;
		this.payments = [...this.payments, ...payments];
		const closing = opening + paidBetween(this.payments, addDays(from, -1), through);
		const value = {amount: closing, holdsPending: false};
		this.facts.push({from, day: through, by: 'statement', at: this.step, shown: value, own: value});
		const importedAt = instant(this.step);
		const {current} = this.history;
		const isNewer = !current || through > current.day || (this.newestRemoval !== null && through === current.day);
		if (!this.bank && isNewer) [this.typed, this.newestRemoval] = [null, null];
		if (!this.bank && through >= (this.statementAnchor?.date ?? ''))
			this.statementAnchor = {date: through, amount: String(closing), importedAt};
		const stated = {day: through, amount: String(closing)};
		const added = {from, through, firstPayment: from, opening: String(opening), importedAt, stated};
		this.history = {...this.history, statements: [...this.history.statements, added]};
		return this.recompute();
	}

	csvWithoutBalances(payments: Payment[]): this {
		this.step++;
		this.payments = [...this.payments, ...payments];
		return this.recompute();
	}

	withoutStatement(from: string, through: string, opening: number): this {
		const {history, facts, typed, newestRemoval, statementAnchor} = this;
		this.statement(from, through, opening);
		Object.assign(this, {history, facts: facts.slice(0, -1), typed, newestRemoval, statementAnchor});
		return this;
	}

	storedInOtherOrder(): this {
		this.history = {...this.history, removed: this.history.removed.toReversed()};
		return this;
	}

	shown(day: string): number | null {
		const {current} = this.history;
		const found = balanceOn(this.history, day, this.bookedBetween());
		if (!found) return null;
		const paidSince = units(paidBetween(this.payments, current!.day, day, true));
		return Number(formatUnits(found.units + paidSince));
	}

	workedOut(day: string): number | null {
		return this.valueOn(day)?.amount ?? null;
	}

	private valueOn(day: string) {
		const {facts, typed, newestRemoval, payments} = this;
		return balanceWorkedOut({facts, typed, newestRemoval, payments}, day);
	}

	private recompute(): this {
		if (this.bank) return this;
		const {row, statementAnchor, stated} = this;
		const anchor = newerBalanceAnchor(newestFileAnchor(row, statementAnchor), stated)!;
		const keptSource = stated?.removedAt ? 'removed' : 'stated';
		const source = anchor.source === 'file' ? 'file' : keptSource;
		this.history = {...this.history, current: {day: anchor.date, units: toUnits(anchor.amount), source}};
		return this;
	}

	private bookedBetween() {
		return (after: string, through: string, withPending?: boolean) =>
			units(paidBetween(this.payments, after, through, withPending));
	}
}
