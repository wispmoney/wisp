import {addDays, laterDate} from '@core/time/days';

import type {Link, Payment} from './balance-stories';

type Paid = {made: string; booked: string | null; amount: number; stored?: Payment};

export type StatementTold = {from: string; through: string; opening: number; closing: number; rows: Payment[]};

export type Told = {link: Link} | {remove: true} | {statement: StatementTold} | {typed: Payment};

export type Ledger = {
	told: Told[];
	days: string[];
	hasEqualPending: boolean;
	canBeUnknown: () => boolean;
	isTrue: IsAmount;
	isRight: IsAmount;
};

type IsAmount = (day: string, amount: number) => boolean;

type Random = (below: number) => number;

const LAST_FETCH = '2020-09-30';
const TYPED_ON = '2020-12-27';
const OPENING = 1000;
const OVERDRAFT = 1000;

export const KINDS = ['booked', 'both', 'both with overdraft', 'available', 'available with overdraft'] as const;

const from = (day: string, days: number) => addDays(day, days);

function randomFrom(seed: number): Random {
	let state = seed * 7919 + 17;
	return (below) => {
		state = (state * 48271) % 2147483647;
		return Math.floor((state / 2147483647) * below);
	};
}

export function ledger(seed: number): Ledger {
	const random = randomFrom(seed);
	const chance = (percent: number) => random(100) < percent;
	const pick = <T>(among: readonly T[]) => among[random(among.length)];

	const usual = [50, -10, 40, -15].map((amount): Paid => {
		const day = from('2020-06-10', random(100));
		return {made: day, booked: day, amount};
	});
	const isEqual = chance(40);
	const pending = Array.from({length: pick([0, 1, 1, 1, 2, 3, 14])}, (_, index): Paid => {
		const made = from(LAST_FETCH, -random(5));
		const booked = chance(10) ? null : pick([made, from(made, 1), from(LAST_FETCH, random(5))]);
		return {made, booked, amount: isEqual ? -20 : -20 - index * 3};
	});
	const missed: Paid[] = chance(50) ? [{made: LAST_FETCH, booked: LAST_FETCH, amount: -31}] : [];
	const later = [-32, 60].map((amount): Paid => {
		const day = from(LAST_FETCH, 1 + random(40));
		return {made: day, booked: day, amount};
	});
	const paid = [...usual, ...pending, ...missed, ...later];

	const bookedBy = (payment: Paid, day: string) => payment.booked !== null && payment.booked <= day;
	const total = (payments: readonly Paid[]) => payments.reduce((sum, {amount}) => sum + amount, 0);
	const held = (day: string) => OPENING + total(paid.filter((payment) => bookedBy(payment, day)));

	const kind = pick(KINDS);
	const overdraft = kind.includes('overdraft') ? OVERDRAFT : 0;
	const isOpen = (payment: Paid, day: string) =>
		payment.made <= day &&
		day <= from(LAST_FETCH, 3) &&
		(!bookedBy(payment, day) || (day === LAST_FETCH && pending.includes(payment)));
	const balances = (day: string) => {
		const open = paid.filter((payment) => !missed.includes(payment) && isOpen(payment, day));
		const unheard = day === LAST_FETCH ? [...missed, ...pending.filter((each) => bookedBy(each, day))] : [];
		const booked = held(day) - total(unheard);
		return {
			...(!kind.startsWith('available') && {booked}),
			...(kind !== 'booked' && {available: booked + total(open) + overdraft}),
		};
	};
	const store = (payment: Paid, isPending: boolean) => {
		payment.stored = {day: isPending ? payment.made : payment.booked!, amount: payment.amount, isPending};
		return payment.stored;
	};

	const statement = (first: string, through: string): Told => {
		const rows = paid.filter(({booked}) => booked !== null && booked >= first && booked <= through);
		return {
			statement: {
				from: first,
				through,
				opening: held(from(first, -1)),
				closing: held(through),
				rows: rows.map(({booked, amount}) => ({day: booked!, amount})),
			},
		};
	};
	const isListed = ({booked}: Pick<Paid, 'booked'>) =>
		told.some(
			(each) =>
				'statement' in each &&
				booked !== null &&
				each.statement.from <= booked &&
				booked <= each.statement.through,
		);
	const isBalanceOnly = chance(25);
	const told: Told[] = [
		{
			link: {
				from: '2020-06-02',
				through: LAST_FETCH,
				...balances(LAST_FETCH),
				payments: [...usual.map((each) => store(each, false)), ...pending.map((each) => store(each, true))],
				...(isBalanceOnly && {balanceOnly: {day: from(LAST_FETCH, 3), ...balances(from(LAST_FETCH, 3))}}),
			},
		},
		...(chance(30) ? [statement('2020-06-10', '2020-08-31')] : []),
		{remove: true},
	];
	for (let count = random(4); count > 0; count--) {
		const first = from(LAST_FETCH, pick([-20, -4, -3, -2, -1, 0, 1, 2, 3, 30]));
		const through = from(LAST_FETCH, pick([-1, 0, 1, 2, 4, 6, 10, 31, 45]));
		if (first <= through) told.push(statement(first, through));
	}
	if (chance(30)) {
		const [first, through] = [from(LAST_FETCH, pick([-3, 0, 1, 2, 20])), from(LAST_FETCH, pick([20, 40]))];
		const arrivesLate = (payment: Paid) => missed.includes(payment) && first === from(LAST_FETCH, 1);
		const covered = paid.filter(
			(payment) =>
				payment.booked !== null &&
				payment.booked <= through &&
				(payment.booked >= first || arrivesLate(payment)),
		);
		const replaced = paid.flatMap((payment) => {
			const {stored, made} = payment;
			return stored?.isPending && (made >= first || covered.includes(payment)) ? [stored] : [];
		});
		const payments = covered.map((each) => store(each, false));
		const link = {from: first, through, ...balances(through), payments};
		told.push({link: {...link, replaced}}, {remove: true});
	}
	if (chance(50)) told.push({typed: {day: TYPED_ON, amount: held(TYPED_ON)}});

	const {link: lastLink} = told.findLast((each) => 'link' in each)!;
	const shownOn = lastLink.balanceOnly?.day ?? lastLink.through;
	const {booked: shownBooked, available: shown = shownBooked!} = lastLink.balanceOnly ?? lastLink;
	const isStillShown = !told
		.slice(told.findLastIndex((each) => 'remove' in each) + 1)
		.some((each) => 'typed' in each || ('statement' in each && each.statement.through >= shownOn));
	const whileLinked = (day: string, withFiles: boolean) =>
		shown -
		total(
			paid.filter(({made, booked, stored}) => {
				if (stored?.isGone) return false;
				const on = stored?.day ?? (withFiles && isListed({booked}) ? made : null);
				return on !== null && on > day && on <= shownOn;
			}),
		);
	const isLinkedTwice = told.filter((each) => 'link' in each).length > 1;
	const hasSurer =
		!kind.startsWith('available') ||
		(!isLinkedTwice &&
			told.some(
				(each) =>
					'statement' in each &&
					each.statement.from <= from(LAST_FETCH, 1) &&
					each.statement.through >= '2020-06-02',
			));
	const isTrue = (day: string, amount: number) => {
		const sums = new Set([held(day)]);
		for (const payment of [...pending, ...missed]) {
			const alike = pending.filter((each) => each.amount === payment.amount).concat(payment);
			const isUnsettled =
				alike.some(({made}) => made <= day) &&
				alike.some(({booked}) => booked === null || day < laterDate(booked, from(LAST_FETCH, 1)));
			const change = bookedBy(payment, day) ? -payment.amount : payment.amount;
			if (isUnsettled) for (const sum of [...sums]) sums.add(sum + change);
		}
		if (sums.has(amount) || (!hasSurer && sums.has(amount - overdraft))) return true;
		return kind.startsWith('available') && missed.some((each) => !isListed(each) && sums.has(amount - each.amount));
	};
	const isRight = (day: string, amount: number) =>
		isTrue(day, amount) ||
		(isStillShown && [true, false].some((withFiles) => amount === whileLinked(day, withFiles)));
	const near = Array.from({length: 15}, (_, index) => from(LAST_FETCH, index - 7));
	const known = told.flatMap((each) => [
		...('link' in each ? [each.link] : []),
		...('statement' in each ? [each.statement] : []),
	]);
	const days = ['2020-06-15', '2020-08-31', ...near, from(LAST_FETCH, 15), '2020-11-10'].filter((day) =>
		known.some((period) => period.from <= day && day <= period.through),
	);
	const hasEqualPending = isEqual && pending.length > 1;
	const canBeUnknown = () => kind.startsWith('available') && pending.some(({stored}) => !stored!.bookedOn);
	return {told, days, hasEqualPending, canBeUnknown, isTrue, isRight};
}
