import {addDays, daysApart, earlierDate, laterDate} from '@core/time/days';

import type {Link, Payment} from './balance-stories';

type Paid = {made: string; booked: string | null; amount: number; isSent?: boolean; isListed?: boolean};

type Row = {paid: Paid; day: string; pending?: 'open' | 'listed'};

type StatementTold = {from: string; through: string; opening: number; closing: number; rows: Payment[]};

export type Told =
	| {link: Link}
	| {remove: true}
	| {statement: StatementTold}
	| {csv: {rows: Payment[]; balance?: Payment}}
	| {typed: Payment};

type Shape = 'exact' | 'nobody told of a payment' | 'as it was told';

type DayTruth = {day: string; amount: number; shape: Shape; canBeBlank: boolean; or?: number};

export type Ledger = {
	told: Told[];
	days: DayTruth[];
	sendsBooked: boolean;
	hasEqualPending: boolean;
	isBookedLate: boolean;
};

type Fetched = {
	from: string;
	through: string;
	opening: number;
	available?: number;
	rows: Row[];
	isMain: boolean;
	isSilent: boolean;
	isSecond: boolean;
};

const LAST_FETCH = '2020-09-30';
const TYPED_ON = '2020-12-27';
const OPENING = 1000;
const OVERDRAFT = 1000;
const MATCHED_DAYS = 3;
const LATE_DAYS = 5;

const KINDS = ['booked', 'both', 'both with overdraft', 'available', 'available with overdraft'] as const;

const after = (days: number) => addDays(LAST_FETCH, days);
const total = (payments: readonly Paid[]) => payments.reduce((sum, {amount}) => sum + amount, 0);
const isWithin = (day: string, days: {from: string; through: string}) => days.from <= day && day <= days.through;

function randomFrom(seed: number) {
	let state = seed * 7919 + 17;
	return (below: number) => {
		state = (state * 48271) % 2147483647;
		return Math.floor((state / 2147483647) * below);
	};
}

export function ledger(seed: number): Ledger {
	const random = randomFrom(seed);
	const chance = (percent: number) => random(100) < percent;
	const pick = <T>(among: readonly T[]) => among[random(among.length)];
	const paidOn = (day: string, amount: number): Paid => ({made: day, booked: day, amount});

	const extra = randomFrom(seed + 100_000);
	const isNew = extra(100) < 25;
	const isNewBooked = isNew && extra(2) === 0;
	const endsWithCsv = isNewBooked && extra(2) === 0;
	const paidBefore = [50, -10, 40, -15].map((amount) => paidOn(addDays('2020-06-10', random(100)), amount));
	const usual = isNew ? [] : paidBefore;
	const isEqual = chance(30);
	const pending = Array.from({length: pick([0, 1, 1, 1, 2, 3, 14])}, (_, index): Paid => {
		const made = after(-random(5));
		const booked = chance(10) ? null : pick([made, addDays(made, 1), after(random(5))]);
		return {made, booked, amount: isEqual ? -20 : -20 - index * 3};
	});
	const missed = chance(50) ? [paidOn(after(-random(6)), -31)] : [];
	const later = [-33, 60].map((amount) => paidOn(after(1 + random(40)), amount));
	const csvDay = chance(25) && !endsWithCsv ? after(pick([0, 1, 2, 12])) : null;
	const twoOfOneDay = csvDay ? [paidOn(csvDay, -7), paidOn(csvDay, -8)] : [];
	const hasCsvOverDays = !csvDay && (chance(40) || endsWithCsv);
	const inCsv = hasCsvOverDays ? [5, -12].map((amount) => paidOn(after(1 + random(6)), amount)) : [];
	const sendsPending = !chance(40);
	const isQuietLater = chance(35) || endsWithCsv;
	const paid = [...usual, ...pending, ...missed, ...later, ...twoOfOneDay, ...inCsv];

	const anyKind = chance(8) ? 'nothing' : pick(KINDS);
	const kind = isNewBooked ? 'booked' : anyKind;
	const sendsBooked = kind === 'booked' || kind.startsWith('both');
	const overdraft = kind.includes('overdraft') ? OVERDRAFT : 0;
	const isBookedBy = ({booked}: Paid, day: string) => booked !== null && booked <= day;
	const held = (day: string) => OPENING + total(paid.filter((payment) => isBookedBy(payment, day)));

	const told: Told[] = [];
	const facts: string[] = [];
	const covered: Array<{from: string; through: string}> = [];
	const fetched: Fetched[] = [];
	let rows: Row[] = [];
	let isPartReplaced = false;
	let shown: {bank: Fetched; amount: number; on: string; rows: Row[]; leftOut: Row[]} | null = null;
	let running: {from: string; on: string} | null = null;
	let balanceOnly: string | null = null;
	let lastDayTold: number | null = null;

	const holdsOnlyBalance = () => balanceOnly !== null && !fetched.some(({isSecond}) => isSecond);
	const newestDay = () => laterDate(shown?.on ?? '', holdsOnlyBalance() ? balanceOnly! : '');
	const list = (payment: Paid) => {
		const {booked, made} = payment;
		payment.isListed = true;
		const stored = rows.filter(
			({paid: each, day}) => each === payment && (day === booked || daysApart(made, booked!) <= MATCHED_DAYS),
		);
		const isStored = stored.length > 0;
		if (stored.every(({pending: state}) => state)) for (const row of stored.slice(0, 1)) row.pending = 'listed';
		if (!isStored) rows.push({paid: payment, day: booked!});
		return !isStored;
	};
	const csvOver = (from: string, through: string, withBalance: boolean) => {
		const listed = paid.filter(({booked}) => booked !== null && isWithin(booked, {from, through}));
		const last = listed
			.map(({booked}) => booked!)
			.sort()
			.at(-1);
		if (!last) return;
		const added = listed.filter(list).map(({booked}) => booked!);
		const part = fetched.find((each) => !each.isMain);
		if (shown && added.some((day) => isWithin(day, {from: shown!.bank.from, through: shown!.on})))
			shown = holdsOnlyBalance() ? null : {...shown, bank: {...shown.bank, from: shown.on}};
		if (part && added.some((day) => isWithin(day, {from: part.from, through: LAST_FETCH}))) isPartReplaced = true;
		told.push({
			csv: {
				rows: listed.map(({booked, amount}) => ({day: booked!, amount})),
				...(withBalance && {balance: {day: last, amount: held(last)}}),
			},
		});
		covered.push({from, through: last});
		if (withBalance && last >= (balanceOnly ?? LAST_FETCH)) {
			shown = null;
			lastDayTold = null;
			running = {from, on: last};
		}
	};
	const statement = (from: string, through: string) => {
		const listed = paid.filter(({booked}) => booked !== null && isWithin(booked, {from, through}));
		listed.forEach(list);
		told.push({
			statement: {
				from,
				through,
				opening: held(addDays(from, -1)),
				closing: held(through),
				rows: listed.map(({booked, amount}) => ({day: booked!, amount})),
			},
		});
		covered.push({from, through});
		facts.push(addDays(from, -1), through);
		if (running && through >= running.on) running = null;
		const isLinked = told.findLastIndex((each) => 'link' in each) > told.findLastIndex((each) => 'remove' in each);
		const part = fetched.find((each) => !each.isMain);
		if (!isLinked && through >= LAST_FETCH) lastDayTold = null;
		if (shown && !isLinked && part && from <= shown.bank.through && through >= part.from) isPartReplaced = true;
		if (
			shown &&
			!isLinked &&
			(through >= newestDay() || (from <= shown.bank.through && through >= shown.bank.from))
		)
			shown =
				through >= newestDay() || holdsOnlyBalance() ? null : {...shown, bank: {...shown.bank, from: shown.on}};
	};
	const link = (
		{from, through}: {from: string; through: string},
		unknown: readonly Paid[],
		breakAfter: string | null,
		breakBefore: string | null,
		sends: typeof kind = kind,
		changedOn = through,
	): Link => {
		const isSilent = sends === 'nothing';
		const isSecond = fetched.length > 0;
		const isBookedSent = sendsBooked && !isSilent;
		running = null;
		const asked =
			breakAfter && breakBefore
				? [
						{from, through: breakAfter},
						{from: breakBefore, through},
					]
				: [{from, through}];
		const sent = paid.filter(
			(payment) =>
				payment.booked !== null &&
				!unknown.includes(payment) &&
				asked.some((part) => isWithin(payment.booked!, part)),
		);
		const open = pending.filter(
			(payment) =>
				payment.made <= through &&
				through <= after(3) &&
				(unknown.includes(payment) || !isBookedBy(payment, through)),
		);
		const isReplaced = ({paid: payment, day}: Row) =>
			sent.includes(payment)
				? daysApart(day, payment.booked!) <= MATCHED_DAYS
				: day === payment.made &&
					day !== payment.booked &&
					pending.includes(payment) &&
					day >= addDays(from, -1);
		const gone = rows.filter(isReplaced);
		const known = (day: string) => held(day) - total(unknown.filter((each) => isBookedBy(each, day)));
		rows = rows.filter((row) => !gone.includes(row));
		for (const payment of sent) Object.assign(payment, {isSent: true, isListed: true});
		rows.push(...sent.map((each) => ({paid: each, day: each.booked!})));
		const openRows = sendsPending ? open : [];
		const leftOut = openRows.map((each): Row => ({paid: each, day: each.made, pending: 'open'}));
		rows.push(...leftOut);
		const available = known(through) + total(open) + overdraft;
		const keptThrough = fetched.at(-1)?.through ?? '';
		const knownFrom = (day: string) =>
			[day, ...sent.map(({booked}) => booked!)].sort().find((each) => each > keptThrough)!;
		const parts = [
			...asked.slice(0, -1).map((part) => ({...part, from: knownFrom(part.through), isMain: false})),
			{...asked.at(-1)!, isMain: true},
		];
		for (const {isMain, ...part} of parts) {
			covered.push(part);
			if (isBookedSent) facts.push(addDays(part.from, -1));
			const own = rows.filter(
				({day, paid: each}) => isWithin(day, part) && (sent.includes(each) || openRows.includes(each)),
			);
			const amount = isMain ? available : known(part.through) + overdraft;
			const opening = amount - total(own.map((row) => row.paid));
			fetched.push({...part, opening, available: amount, rows: own, isMain, isSilent, isSecond});
		}
		const ofSync = rows.filter(({paid: each}) => sent.includes(each) || openRows.includes(each));
		const isHeldLater = ({day, pending: state}: Row) => day > changedOn && !(kind === 'booked' && state);
		const sinceChange = total(ofSync.filter(isHeldLater).map((row) => row.paid));
		const bookedSinceChange = total(sent.filter(({booked}) => booked! > changedOn));
		shown = isSilent
			? null
			: {
					bank: fetched.at(-1)!,
					amount: (kind === 'booked' ? known(through) : available) - sinceChange,
					on: changedOn,
					rows,
					leftOut: kind === 'booked' ? leftOut : [],
				};
		return {
			from: parts.at(-1)!.from,
			through,
			...(changedOn !== through && {dated: changedOn}),
			...(isBookedSent && {booked: known(through) - bookedSinceChange}),
			...(kind !== 'booked' && !isSilent && {available: available - sinceChange}),
			...(parts.length > 1 && {
				before: {
					from: parts[0].from,
					through: breakAfter!,
					booked: known(breakAfter!),
					...(kind !== 'booked' && {available: known(breakAfter!) + overdraft}),
				},
			}),
			payments: [
				...sent.map(({booked, amount}) => ({day: booked!, amount})),
				...openRows.map(({made, amount}) => ({day: made, amount, isPending: true})),
			],
			replaced: gone.map(({paid: {amount}, day}) => ({day, amount})),
		};
	};
	const remove = () => {
		told.push({remove: true});
		const newestInFiles = told
			.flatMap((each) => ('statement' in each ? each.statement.through : []))
			.sort()
			.at(-1);
		shown = shown && (newestInFiles ?? '') <= newestDay() ? {...shown, rows: [...rows]} : null;
	};

	if (chance(20)) statement(pick(['2020-06-10', '2020-08-15']), after(pick([-40, -3, -1, 0])));
	const unheard = [
		...missed,
		...twoOfOneDay.filter(({made}) => made === LAST_FETCH),
		...pending.filter((payment) => isBookedBy(payment, LAST_FETCH)),
	];
	const hasBreak = sendsBooked && chance(20) && !isNew;
	const firstRow = sendsPending ? pending.map(({made}) => made).sort()[0] : undefined;
	const coveredFrom = isNew ? earlierDate(addDays(firstRow ?? LAST_FETCH, 1), LAST_FETCH) : '2020-06-02';
	const changedOn = kind !== 'nothing' && !hasBreak && extra(100) < 15 ? after(-1 - extra(2)) : LAST_FETCH;
	const first = link(
		{from: coveredFrom, through: LAST_FETCH},
		unheard,
		hasBreak ? '2020-07-31' : null,
		'2020-09-10',
		kind,
		changedOn,
	);
	balanceOnly = kind !== 'nothing' && chance(30) ? after(pick([3, 3, changedOn === LAST_FETCH ? 0 : 3])) : null;
	if (balanceOnly) {
		const on = balanceOnly;
		const isOpen = (payment: Paid) => payment.made <= on && !isBookedBy(payment, on);
		const available = held(balanceOnly) + total(pending.filter(isOpen)) + overdraft;
		const isLater = balanceOnly > LAST_FETCH;
		const isUnchanged = isLater
			? changedOn === LAST_FETCH && kind.startsWith('both') && chance(40)
			: (!sendsBooked || held(balanceOnly) === first.booked) &&
				(kind === 'booked' || available === first.available);
		first.balanceOnly = {
			day: balanceOnly,
			...(sendsBooked && {booked: held(balanceOnly)}),
			...(kind !== 'booked' && {available: isUnchanged ? first.available : available}),
			...(isUnchanged && isLater && {dated: LAST_FETCH}),
		};
		if (isUnchanged) balanceOnly = null;
		else if (!isLater) lastDayTold = kind === 'booked' ? held(balanceOnly) : available;
	}
	told.push({link: first});
	if (chance(20)) statement(pick(['2020-06-10', '2020-08-15', after(-5)]), after(pick([-5, -2, 0])));
	remove();

	if (csvDay) {
		const [one] = twoOfOneDay;
		const balance = held(addDays(csvDay, -1)) + one.amount;
		list(one);
		told.push({csv: {rows: [{day: csvDay, amount: one.amount}], balance: {day: csvDay, amount: balance}}});
		if (csvDay === LAST_FETCH && holdsOnlyBalance()) shown = null;
		if (csvDay >= (balanceOnly ?? LAST_FETCH)) {
			shown = null;
			lastDayTold = null;
		}
		if (chance(70)) statement(addDays(csvDay, -random(4)), csvDay);
	}
	if (endsWithCsv) csvOver(after(-4), after(pick([0, 1, 3, 12])), false);
	else if (hasCsvOverDays) csvOver(after(pick([-4, 0, 1, 2])), after(pick([1, 2, 3, 6, 12])), chance(60));
	for (let count = isQuietLater ? 0 : random(4); count > 0; count--) {
		const from = after(pick([-29, -20, -4, -3, -2, -1, 0, 1, 2, 3, 30]));
		const through = after(pick([-1, 0, 1, 2, 4, 6, 10, 31, 45]));
		if (from <= through) statement(from, through);
	}
	if (!isQuietLater && chance(40)) {
		const isPendingBefore = (day: string) => rows.some((row) => row.pending && row.day === addDays(day, -1));
		let from = after(pick([-90, -45, -10, -3, 0, 1, 2, 20]));
		while (isPendingBefore(from)) from = addDays(from, -1);
		const through = after(pick([20, 40]));
		const isRecent = ({booked, isSent}: Paid) =>
			!isSent && booked !== null && isWithin(booked, {from, through}) && daysApart(booked, through) <= LATE_DAYS;
		const unknown = chance(40) ? later.filter(isRecent) : [];
		const breakAfter = after(pick([3, 5, 8]));
		const isStoredPending = ({paid: each, day}: Row) =>
			pending.includes(each) &&
			!each.isSent &&
			day === each.made &&
			!isWithin(each.booked ?? '', {from, through: breakAfter});
		const isSilent = chance(15);
		const isBroken = sendsBooked && !isSilent && chance(30) && from < breakAfter && !rows.some(isStoredPending);
		told.push({
			link: link({from, through}, unknown, isBroken ? breakAfter : null, after(16), isSilent ? 'nothing' : kind),
		});
		lastDayTold = null;
		if (chance(60)) remove();
	}
	const isLinked = told.findLastIndex((each) => 'link' in each) > told.findLastIndex((each) => 'remove' in each);
	if (!isLinked && !isQuietLater && chance(30)) statement(after(pick([-5, 1, 10])), after(pick([12, 25, 45])));
	if (!isLinked && chance(isQuietLater ? 20 : 50)) {
		told.push({typed: {day: TYPED_ON, amount: held(TYPED_ON)}});
		shown = null;
		running = null;
		lastDayTold = null;
	}

	const statements = told.flatMap((each) => ('statement' in each ? each.statement : []));
	const shownDay = ({paid: {booked}, day, pending: state}: Row) => {
		if (kind !== 'booked' || !state) return day;
		return state === 'listed' ? booked : null;
	};
	const paidWithin = (among: readonly Row[], after: string, through: string) =>
		total(among.filter((row) => (shownDay(row) ?? '') > after && shownDay(row)! <= through).map((row) => row.paid));
	const shownAmount = ({amount, on, leftOut}: NonNullable<typeof shown>) =>
		amount + total(leftOut.filter((row) => (shownDay(row) ?? '9999') <= on).map((row) => row.paid));
	const untoldIn = (from: string, through: string) =>
		total(paid.filter((each) => !each.isListed && each.booked && each.booked > from && each.booked <= through));
	const opened = addDays(coveredFrom, -1);
	const neverTold = isNew && sendsBooked ? total(unheard.filter(({booked}) => booked! <= opened)) : 0;
	const isToldOnlyByFirst = (day: string, lastFact: string | undefined) =>
		lastFact === opened &&
		day <= LAST_FETCH &&
		facts.filter((each) => each === opened).length === 1 &&
		[...statements, ...fetched.filter(({isSilent}) => !isSilent)].filter((each) => isWithin(day, each)).length ===
			1;
	const truthOf = (day: string): DayTruth | null => {
		if (isNew && day < coveredFrom) return null;
		if (
			day === csvDay &&
			(balanceOnly ?? '') <= day &&
			!statements.some(({through}) => through === day) &&
			'csv' in told.at(-1)!
		)
			return {day, amount: held(addDays(day, -1)) - 7, shape: 'as it was told', canBeBlank: false};
		const isPartOfShown = fetched.some((each) => !each.isMain && isWithin(day, each)) && fetched.length === 2;
		const isBeforeBalanceOnly = balanceOnly !== null && day > LAST_FETCH && day <= balanceOnly;
		if (
			running &&
			!isBeforeBalanceOnly &&
			isWithin(day, {from: running.from, through: running.on}) &&
			(day > LAST_FETCH || day === running.on)
		)
			return {day, amount: held(day), shape: 'exact', canBeBlank: false};
		const isInSecondLink = fetched.some((each) => each.isSecond && !each.isSilent && isWithin(day, each));
		if (balanceOnly === LAST_FETCH && day === LAST_FETCH && !isInSecondLink) {
			if (lastDayTold !== null) return {day, amount: lastDayTold, shape: 'as it was told', canBeBlank: false};
			if (!sendsBooked) return null;
			return {day, amount: held(day), shape: 'exact', canBeBlank: false};
		}
		if (shown && isPartOfShown && !isLinked && !isPartReplaced) {
			const {on, rows: atRemoval} = shown;
			const amount = shownAmount(shown);
			const part = fetched.find((each) => !each.isMain)!;
			const paidAfter = (after: string) => paidWithin(atRemoval, after, on);
			if (amount - paidAfter(part.through) === part.available)
				return {day, amount: amount - paidAfter(day), shape: 'as it was told', canBeBlank: false};
		}
		if (shown && day >= shown.bank.from && (isLinked || day <= laterDate(shown.on, shown.bank.through))) {
			const {on, leftOut, rows: atRemoval} = shown;
			const counts = isLinked || holdsOnlyBalance() ? leftOut : rows;
			const amount = shownAmount(shown) + paidWithin(counts, on, day);
			const counted = isLinked ? rows : atRemoval;
			return {day, amount: amount - paidWithin(counted, day, on), shape: 'as it was told', canBeBlank: false};
		}
		const sorted = [...facts].sort();
		const lastFact = sorted.findLast((each) => each <= day);
		const nextFact = sorted.find((each) => each > day);
		const untold = lastFact || !nextFact ? untoldIn(lastFact ?? '', day) : -untoldIn(day, nextFact);
		const banks = fetched.filter((each) => isWithin(day, each) && !each.isSilent);
		const isInStatement = statements.some((each) => isWithin(day, each) || addDays(each.from, -1) === day);
		const factsOf = ({from, through}: Fetched) =>
			facts.filter((each) => isWithin(each, {from: addDays(from, -1), through})).sort();
		if (!statements.some((each) => isWithin(day, each)) && banks.length === 0) {
			const isPendingAfterFact = rows.some(
				(row) => row.day > (lastFact ?? '') && row.day <= day && !row.paid.isSent,
			);
			if (isBeforeBalanceOnly ? !sendsBooked : kind === 'nothing' && (isPendingAfterFact || csvDay)) return null;
			if (shown && !balanceOnly && !isLinked && day > shown.on) {
				const {on} = shown;
				const amount = shownAmount(shown);
				return {day, amount: amount + paidWithin(rows, on, day), shape: 'as it was told', canBeBlank: false};
			}
			if (balanceOnly && !isLinked && !told.some((each) => 'typed' in each)) return null;
			const typedOn = told.flatMap((each) => ('typed' in each ? each.typed.day : [])).at(-1);
			const nextBalance = sendsBooked && balanceOnly && balanceOnly >= day ? balanceOnly : undefined;
			const [next] = [nextFact ?? typedOn ?? running?.on, nextBalance].flatMap((each) => each ?? []).sort();
			return {
				day,
				amount: held(day) + (next ? untoldIn(day, next) : 0),
				shape: 'nobody told of a payment',
				canBeBlank: true,
				or: day === balanceOnly ? held(day) : held(day) - untoldIn(lastFact ?? '', day),
			};
		}
		if (!sendsBooked && !isInStatement && !banks.some((each) => factsOf(each).length > 0)) {
			const {opening, from} = banks.at(-1)!;
			const amount =
				opening + total(rows.filter((row) => row.day >= from && row.day <= day).map((row) => row.paid));
			return {day, amount, shape: 'as it was told', canBeBlank: false};
		}
		const isUncertain = ({through, ...bank}: Fetched) => {
			const [firstFact] = factsOf({through, ...bank});
			return firstFact === undefined || (day < firstFact && daysApart(firstFact, through) <= LATE_DAYS);
		};
		return {
			day,
			amount: held(day) - untold - (isToldOnlyByFirst(day, lastFact) ? neverTold : 0),
			...(!sendsBooked && nextFact && {or: held(day) + untoldIn(day, nextFact)}),
			shape: untold === 0 ? 'exact' : 'nobody told of a payment',
			canBeBlank: !sendsBooked && !isInStatement && banks.every(isUncertain),
		};
	};
	const near = Array.from({length: 22}, (_, index) => after(index - 9));
	const days = ['2020-06-15', '2020-07-25', '2020-08-31', ...near, after(15), after(18), '2020-11-07']
		.filter((day) => covered.some((each) => isWithin(day, each)))
		.flatMap((day) => truthOf(day) ?? []);
	return {
		told,
		days,
		sendsBooked,
		hasEqualPending: isEqual && pending.length > 1,
		isBookedLate: pending.some(({made, booked}) => booked !== null && daysApart(made, booked) > MATCHED_DAYS),
	};
}
