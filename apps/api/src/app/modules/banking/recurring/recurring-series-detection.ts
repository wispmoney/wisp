import type {
	BankTransactionCategory,
	DateRange,
	RecurringAmountKind,
	RecurringAmountRange,
	RecurringCadence,
	RecurringPayment,
	RecurringPriceChange,
	RecurringPriceRun,
	RecurringSeriesDirection,
	RecurringSeriesFlag,
	RecurringSeriesStatus,
} from '@wisp/contracts';
import {createHash} from 'node:crypto';

import {addDays, daysBetween} from '@core/time/days';

import {BANK_TRANSACTION_DIRECTIONS, type BankTransactionDirection} from '../bank-transaction-direction';
import {parseMerchantKey} from '../categorization/bank-transaction-merchant-key';
import {divideRounded, formatCents, medianCents} from '../reports/bank-transaction-summary';
import {isOrdinaryRetailCategory} from './recurring-series-eligibility';

export type RecurringCandidate = {
	id: string;
	bankAccountId: string;
	date: string;
	merchantKey: string;
	recurringPayeeKey?: string;
	personTransfer?: boolean;
	recipientIbans?: readonly string[];
	sourceMerchantKey?: string;
	currency: string;
	amountCents: bigint;
	baseAmountCents: bigint | null;
	name: string;
	category: BankTransactionCategory | null;
};

export type UndatedRecurringSeries = {
	key: string;
	merchantKey: string;
	bankAccountId: string;
	name: string;
	direction: RecurringSeriesDirection;
	cadence: RecurringCadence;
	amountKind: RecurringAmountKind;
	currency: string;
	typicalAmount: string;
	latestAmount: string;
	usualMonthlyEquivalent: bigint | null;
	usualBaseAmount: bigint | null;
	paidMonthlyEquivalent: bigint | null;
	amountRange: RecurringAmountRange | null;
	recentPayments: RecurringPayment[];
	higherThanUsual: boolean;
	transactionIds: string[];
	restartTransactionIds: string[];
	firstDate: string;
	lastDate: string;
	nextExpectedDate: string;
	anchorDay: number | null;
	priceChange: RecurringPriceChange | null;
	priceHistory: PriceRun[] | null;
	category: BankTransactionCategory | null;
	calendarTransactionIds?: string[];
	priceTransactionIds?: string[];
	missingDays?: readonly DateRange[];
};

export type PriceRun = RecurringPriceRun & {firstAmount: string};

export type DetectedRecurringSeries = UndatedRecurringSeries & {
	status: RecurringSeriesStatus;
	flags: RecurringSeriesFlag[];
	monthlyEquivalent: bigint | null;
	yearlyEquivalent: bigint | null;
};

type CadenceRule = {
	cadence: RecurringCadence;
	medianGap: [number, number];
	nominalDays: number;
	toleranceDays: number;
	months: number;
	paymentsPerYear: bigint;
	minCount: number;
	allowsVariable: boolean;
};

const CADENCE_RULES: readonly CadenceRule[] = [
	{
		cadence: 'WEEKLY',
		medianGap: [5, 9],
		nominalDays: 7,
		toleranceDays: 2,
		months: 0,
		paymentsPerYear: 52n,
		minCount: 3,
		allowsVariable: false,
	},
	{
		cadence: 'FOUR_WEEKLY',
		medianGap: [25, 31],
		nominalDays: 28,
		toleranceDays: 3,
		months: 0,
		paymentsPerYear: 13n,
		minCount: 4,
		allowsVariable: true,
	},
	{
		cadence: 'MONTHLY',
		medianGap: [28, 33],
		nominalDays: 30.44,
		toleranceDays: 6,
		months: 1,
		paymentsPerYear: 12n,
		minCount: 3,
		allowsVariable: true,
	},
	{
		cadence: 'QUARTERLY',
		medianGap: [85, 97],
		nominalDays: 91.31,
		toleranceDays: 12,
		months: 3,
		paymentsPerYear: 4n,
		minCount: 3,
		allowsVariable: true,
	},
	{
		cadence: 'YEARLY',
		medianGap: [350, 380],
		nominalDays: 365.25,
		toleranceDays: 20,
		months: 12,
		paymentsPerYear: 1n,
		minCount: 2,
		allowsVariable: true,
	},
];

function cadenceRule(cadence: RecurringCadence): CadenceRule {
	return CADENCE_RULES.find((rule) => rule.cadence === cadence)!;
}

// apps/api/docs/recurring-detection.md, "When a varying amount is one series": payments to a person and weekly spending
// need a fixed amount.
function variableAllowed(rule: CadenceRule, rows: readonly RecurringCandidate[], person: boolean): boolean {
	if (person || rows.some(isPersonTransferCategory)) return false;
	return (
		rule.allowsVariable ||
		rows.every(({merchantKey}) => parseMerchantKey(merchantKey).direction === BANK_TRANSACTION_DIRECTIONS.INCOME)
	);
}

const MAX_CYCLES_PER_GAP = 3;
const MIN_REGULAR_GAP_SHARE = 0.75;
const AMOUNT_TOLERANCE_PERCENT = 15n;
const AMOUNT_TOLERANCE_CENTS = 200n;
const PRICE_CHANGE: Threshold = {percent: 5n, cents: 50n};
const PRICE_CHANGE_SHOWN_PAYMENTS = 3;
export const ONE_OFF_JUMP: Threshold = {percent: 50n, cents: 500n};
const REPEAT_LOOKBACK_PAYMENTS = 3;
const RECENT_PAYMENTS = 6;
const HIGHER_THAN_USUAL: Threshold = {percent: 10n, cents: 500n};
const MIN_USUAL_PAYMENTS = 3;
const MAX_OTHER_PAYMENTS_IN_YEARLY_SPAN = 3;
const DAY_MS = 86_400_000;
const GRACE_DAYS = 5;
const SAME_BILLING_DAY_MAX_SPREAD_DAYS = GRACE_DAYS;
const PERSON_TRANSFER_CATEGORIES: ReadonlySet<string> = new Set<BankTransactionCategory>([
	'TRANSFER_OUT',
	'TRANSFER_IN',
]);

function usualPerYear({usualBaseAmount, cadence}: UndatedRecurringSeries): bigint | null {
	return usualBaseAmount === null ? null : usualBaseAmount * cadenceRule(cadence).paymentsPerYear;
}

// apps/api/docs/recurring-detection.md, "When the next payment is due": a series is late after its due date and ended
// after GRACE_DAYS more.
export function atDate(entry: UndatedRecurringSeries, today: string, isCancelled = false): DetectedRecurringSeries {
	const status: RecurringSeriesStatus =
		isCancelled || today > addDays(entry.nextExpectedDate, GRACE_DAYS) ? 'ENDED' : 'ACTIVE';
	const flags: RecurringSeriesFlag[] = [];
	if (status === 'ACTIVE' && today > entry.nextExpectedDate) flags.push('LATE');
	if (status === 'ACTIVE' && entry.higherThanUsual) flags.push('HIGHER_THAN_USUAL');
	const paidThisMonth = entry.paidMonthlyEquivalent !== null && entry.lastDate.slice(0, 7) === today.slice(0, 7);
	return {
		...entry,
		status,
		flags,
		priceChange: status === 'ACTIVE' ? entry.priceChange : null,
		monthlyEquivalent: paidThisMonth ? entry.paidMonthlyEquivalent : entry.usualMonthlyEquivalent,
		yearlyEquivalent: usualPerYear(entry),
	};
}

// apps/api/docs/recurring-detection.md, "When the next payment is due": no payment is expected in missing days, and one still awaited when they begin moves past them.
export function outsideMissingDays(
	entry: UndatedRecurringSeries,
	missingDays: readonly DateRange[],
): UndatedRecurringSeries {
	const cycleDays = Math.ceil(cadenceRule(entry.cadence).nominalDays);
	const nextExpectedDate = missingDays.reduce((due, {from, to}) => {
		const endedBefore = addDays(due, GRACE_DAYS) < addDays(from, -1);
		if (endedBefore || due > to) return due;
		return expectedDatesBetween(entry, addDays(to, 1), addDays(to, 2 * cycleDays))[0] ?? due;
	}, entry.nextExpectedDate);
	return {...entry, nextExpectedDate, missingDays};
}

export function earlierPaymentDay(entry: Pick<UndatedRecurringSeries, 'cadence' | 'firstDate'>): string {
	const {nominalDays, toleranceDays} = cadenceRule(entry.cadence);
	return addDays(entry.firstDate, -Math.round(nominalDays + toleranceDays));
}

export function expectedDatesThrough(entry: UndatedRecurringSeries, until: string): string[] {
	return expectedDatesBetween(entry, entry.nextExpectedDate, until);
}

export function expectedDatesBetween(entry: UndatedRecurringSeries, from: string, until: string): string[] {
	const anchorDay = entry.anchorDay ?? Number(entry.nextExpectedDate.slice(8, 10));
	const rule = cadenceRule(entry.cadence);
	const isMissing = (date: string) =>
		(entry.missingDays ?? []).some((missing) => missing.from <= date && date <= missing.to);
	const dates: string[] = [];
	const [year, month] = entry.nextExpectedDate.split('-').map(Number);
	const [fromYear, fromMonth] = from.split('-').map(Number);
	const skipped =
		rule.months > 0
			? Math.floor(((fromYear - year) * 12 + fromMonth - month) / rule.months) - 1
			: Math.floor(daysBetween(entry.nextExpectedDate, from) / rule.nominalDays);
	for (let cycles = Math.max(0, skipped); ; cycles++) {
		const date =
			rule.months > 0
				? anchorDate(year, month - 1 + rule.months * cycles, anchorDay)
				: addDays(entry.nextExpectedDate, rule.nominalDays * cycles);
		// JavaScript: `toISOString` writes a year past 9999 as `+010000`, which sorts before every four-digit year.
		if (date > until || date.startsWith('+')) return dates;
		if (date >= from && !isMissing(date)) dates.push(date);
	}
}

// apps/api/docs/recurring-detection.md, "When the next payment is due": a payment a few days early belongs to the month
// it was due in.
export function paymentMonth(
	entry: Pick<UndatedRecurringSeries, 'cadence' | 'anchorDay' | 'nextExpectedDate'>,
	date: string,
): string {
	const {anchorDay} = entry;
	if (anchorDay === null) return date.slice(0, 7);
	const rule = cadenceRule(entry.cadence);
	const monthIndex = (day: string) => Number(day.slice(0, 4)) * 12 + Number(day.slice(5, 7)) - 1;
	const slotMonths = monthIndex(entry.nextExpectedDate) % rule.months;
	const paid = monthIndex(date);
	const distance = (slot: string) => Math.abs(toDayNumber(slot) - toDayNumber(date));
	const slots = [paid - 1, paid, paid + 1]
		.filter((index) => (((index - slotMonths) % rule.months) + rule.months) % rule.months === 0)
		.map((index) => anchorDate(Math.floor(index / 12), index % 12, anchorDay))
		.filter((slot) => distance(slot) <= rule.toleranceDays)
		.sort((a, b) => distance(a) - distance(b));
	return (slots[0] ?? date).slice(0, 7);
}

export function detectRecurringSeries(
	candidates: readonly RecurringCandidate[],
	today: string,
): DetectedRecurringSeries[] {
	return detectUndatedRecurringSeries(candidates).map((entry) => atDate(entry, today));
}

// apps/api/docs/recurring-detection.md, "Which payments are compared": only payments of one account, merchant, currency
// and direction are compared.
export function detectUndatedRecurringSeries(candidates: readonly RecurringCandidate[]): UndatedRecurringSeries[] {
	const byId = new Map(candidates.map((row) => [row.id, row]));
	const namingPeriod = createNamingPeriodLookup(byId);
	const personKeys = new Set<string>();
	const partitions = new Map<string, RecurringCandidate[]>();
	for (const candidate of candidates) {
		const payeeKey = candidate.recurringPayeeKey ?? candidate.merchantKey;
		if (candidate.personTransfer) personKeys.add(payeeKey);
		const partitionKey = `${candidate.bankAccountId}\u0000${payeeKey}\u0000${candidate.currency}`;
		const partition = partitions.get(partitionKey);
		const row = grouped(candidate, payeeKey);
		if (partition) partition.push(row);
		else partitions.set(partitionKey, [row]);
	}

	const series = [...partitions.values()].flatMap((rows) =>
		detectAccountPartition(rows, personKeys.has(rows[0].merchantKey), namingPeriod),
	);
	return reconcileAccountSeries(series, byId, namingPeriod);
}

function grouped(candidate: RecurringCandidate, payeeKey: string): RecurringCandidate {
	return {...candidate, merchantKey: payeeKey, sourceMerchantKey: candidate.merchantKey};
}

function detectAccountPartition(
	rows: RecurringCandidate[],
	person: boolean,
	namingPeriod: NamingPeriodLookup,
): UndatedRecurringSeries[] {
	const whole = detectPartition(rows, person);
	if (
		!rows[rows.length - 1].recurringPayeeKey ||
		(whole.length === 1 && whole[0].transactionIds.length === rows.length)
	)
		return whole;
	const currentRows = namingPeriod(rows, person);
	if (!currentRows || currentRows.length === rows.length) return whole;
	const currentIds = new Set(currentRows.map(({id}) => id));
	const previous = rows.filter(({id}) => !currentIds.has(id));
	return [...detectAccountPartition(previous, person, namingPeriod), completePartition(currentRows, person)!];
}

function completePartition(rows: readonly RecurringCandidate[], person: boolean): UndatedRecurringSeries | null {
	const detected = recognizePartition([...rows], person);
	if (detected.length !== 1 || detected[0].rows.length !== rows.length) return null;
	const current = detected[0];
	return buildSeries(current.rows, current.rule, current.amountKind);
}

function detectPartition(rows: RecurringCandidate[], person: boolean): UndatedRecurringSeries[] {
	return recognizePartition(rows, person).map(({rows, rule, amountKind}) => buildSeries(rows, rule, amountKind));
}

type RecognizedPartition = {
	rows: RecurringCandidate[];
	rule: CadenceRule;
	amountKind: RecurringAmountKind;
};

// apps/api/docs/recurring-detection.md, "When a price change stays one series": payments before a four-weekly price
// count only as a series of their own.
function qualifiedBillingHistory(rows: RecurringCandidate[], person: boolean): RecurringCandidate[] {
	const firstPrice = priceRuns(rows).find((period) => matchCadence(period)?.cadence === 'FOUR_WEEKLY');
	if (!firstPrice) return rows;
	const priceStart = rows.indexOf(firstPrice[0]);
	const earlierSupported = [priceStart, priceStart + 1].some((end) => {
		const earlier = rows.slice(0, end);
		const earlierRule = matchCadence(earlier);
		return (
			earlierRule &&
			(streamAmountKind(earlier, earlierRule) === 'FIXED' || variableAllowed(earlierRule, earlier, person))
		);
	});
	return earlierSupported ? rows : rows.slice(priceStart);
}

// apps/api/docs/recurring-detection.md, "How one merchant's payments become series": a run replaces the earlier result
// unless a fixed series has more payments.
function recognizePartition(rows: RecurringCandidate[], person: boolean): RecognizedPartition[] {
	rows.sort(byDateThenId);
	// apps/api/docs/recurring-detection.md, "When yearly payments count": two payments are yearly only at the same
	// amount, and never for a person.
	const cadenceOf = (chain: readonly RecurringCandidate[]) => {
		const rule = matchCadence(chain);
		if (rule?.cadence !== 'YEARLY') return rule;
		const coincidence = person || chain.some(isPersonTransferCategory) || isCoincidentalYearlyChain(rows, chain);
		const enoughHistory =
			chain.length >= 3 ||
			(isSameAmount(chain) && !chain.every(({category}) => isOrdinaryRetailCategory(category)));
		return coincidence || !enoughHistory ? null : rule;
	};
	const chains = chainByAmount(rows);
	const combined = qualifiedBillingHistory(rows, person);
	const combinedRule = cadenceOf(combined);
	const fixed = successivePriceChains(chains, cadenceOf).flatMap((chain): RecognizedPartition[] => {
		chain = qualifiedBillingHistory(chain, person);
		const rule = cadenceOf(chain);
		return rule ? [{rows: chain, rule, amountKind: 'FIXED'}] : [];
	});
	const fixedRows = chains.filter((chain) => cadenceOf(chain)).reduce((count, chain) => count + chain.length, 0);
	const rule = fixedRows / rows.length < MIN_REGULAR_GAP_SHARE ? combinedRule : null;
	const pricePartitions = (): RecognizedPartition[] => {
		if (combinedRule && latestPricePeriod(combined, chains, combinedRule)) {
			return [{rows: combined, rule: combinedRule, amountKind: 'FIXED'}];
		}
		if (rule && variableAllowed(rule, combined, person) && !hasRecurringOverlap(combined, rule)) {
			return [{rows: combined, rule, amountKind: 'VARIABLE'}];
		}
		return fixed;
	};
	const recognized = pricePartitions();
	const sources = new Set(rows.map(({sourceMerchantKey}) => sourceMerchantKey));
	const renamed = sources.size > 1 || sources.has(undefined);
	if (renamed && rows.some(({recurringPayeeKey}) => recurringPayeeKey)) return recognized;
	const streams = rhythmStreams(rows, cadenceOf, person);
	if (streams.length === 0) return recognized;
	const covered = (parts: readonly RecognizedPartition[]) =>
		parts.reduce((count, part) => count + part.rows.length, 0);
	if (streams.length > 1) return covered(streams) > covered(recognized) ? streams : recognized;
	const [stream] = streams;
	if (recognized.length === 1 && recognized[0].rows.length === stream.rows.length) {
		return [{...recognized[0], amountKind: stream.amountKind === 'FIXED' ? 'FIXED' : recognized[0].amountKind}];
	}
	const longerFixed = recognized.some(
		({rows, amountKind}) => amountKind === 'FIXED' && rows.length > stream.rows.length,
	);
	return longerFixed ? recognized : [stream];
}

// apps/api/docs/recurring-detection.md, "Which payments are compared": a merchant's series on several accounts join
// only when they read as one.
function reconcileAccountSeries(
	series: readonly UndatedRecurringSeries[],
	byId: ReadonlyMap<string, RecurringCandidate>,
	namingPeriod: NamingPeriodLookup,
): UndatedRecurringSeries[] {
	const sourceStreamById = new Map<string, ReadonlySet<string>>();
	for (const entry of series) {
		const ids = new Set(entry.transactionIds);
		for (const id of ids) sourceStreamById.set(id, ids);
	}
	const groups = new Map<string, UndatedRecurringSeries[]>();
	for (const entry of series) {
		const first = byId.get(entry.transactionIds[0])!;
		const groupKey = first.recurringPayeeKey
			? `${entry.merchantKey}\u0000${entry.currency}\u0000${entry.cadence}`
			: entry.key;
		const group = groups.get(groupKey) ?? [];
		group.push(entry);
		groups.set(groupKey, group);
	}
	return [...groups.values()]
		.flatMap((group) => {
			if (group.length === 1) return group;
			const whole = joinSeries(group, byId, namingPeriod);
			if (whole) return [whole];

			const neighbours = group.map(() => [] as number[]);
			for (let left = 0; left < group.length; left++) {
				for (let right = left + 1; right < group.length; right++) {
					if (!joinSeries([group[left], group[right]], byId, namingPeriod)) continue;
					neighbours[left].push(right);
					neighbours[right].push(left);
				}
			}
			return connectedComponents(neighbours).flatMap((indices) => {
				const parts = indices.sort((a, b) => a - b).map((index) => group[index]);
				const joined = parts.length > 1 ? joinSeries(parts, byId, namingPeriod) : null;
				return joined ? [joined] : parts;
			});
		})
		.map((entry) => withCurrentSourceStream(entry, byId, sourceStreamById, namingPeriod));
}

function joinSeries(
	parts: readonly UndatedRecurringSeries[],
	byId: ReadonlyMap<string, RecurringCandidate>,
	namingPeriod: NamingPeriodLookup,
): UndatedRecurringSeries | null {
	const rows = parts.flatMap((entry) => entry.transactionIds.map((id) => grouped(byId.get(id)!, entry.merchantKey)));
	rows.sort(byDateThenId);
	const joined = completePartition(rows, false);
	if (joined?.cadence === parts[0].cadence) return joined;
	const rule = matchCadence(rows);
	if (!rule || rule.cadence !== parts[0].cadence || hasRecurringOverlap(rows, rule)) return null;
	const currentRows = namingPeriod(rows, false, rule.cadence);
	if (!currentRows || currentRows.length === rows.length) return null;
	const currentIds = new Set(currentRows.map(({id}) => id));
	if (rows.some(({id, date}) => !currentIds.has(id) && date >= currentRows[0].date)) return null;
	const current = completePartition(currentRows, false)!;
	return buildSeries(rows, rule, current.amountKind, {priceRows: currentRows});
}

function connectedComponents(neighbours: readonly (readonly number[])[]): number[][] {
	const seen = new Set<number>();
	const components: number[][] = [];
	for (let start = 0; start < neighbours.length; start++) {
		if (seen.has(start)) continue;
		const stack = [start];
		const indices: number[] = [];
		while (stack.length) {
			const current = stack.pop()!;
			if (seen.has(current)) continue;
			seen.add(current);
			indices.push(current);
			stack.push(...neighbours[current]);
		}
		components.push(indices);
	}
	return components;
}

function withCurrentSourceStream(
	entry: UndatedRecurringSeries,
	byId: ReadonlyMap<string, RecurringCandidate>,
	sourceStreamById: ReadonlyMap<string, ReadonlySet<string>>,
	namingPeriod: NamingPeriodLookup,
): UndatedRecurringSeries {
	const sources = entry.transactionIds.map((id) => byId.get(id)!);
	const latest = sources[sources.length - 1];
	if (!latest.recurringPayeeKey) return entry;
	const rows = sources.map((row) => grouped(row, entry.merchantKey));
	const rule = cadenceRule(entry.cadence);
	const calendarRows = (prefix: readonly RecurringCandidate[]) =>
		currentSourceRows(prefix, sourceStreamById, rule, namingPeriod);
	const currentRows = calendarRows(rows);
	if (currentRows === rows) return entry;
	const [current] = recognizePartition([...currentRows], false);
	return buildSeries(rows, rule, current.amountKind, {calendarRows, priceRows: currentRows});
}

function currentSourceRows(
	rows: readonly RecurringCandidate[],
	sourceStreamById: ReadonlyMap<string, ReadonlySet<string>>,
	rule: CadenceRule,
	namingPeriod: NamingPeriodLookup,
): readonly RecurringCandidate[] {
	const recognized = (prefix: RecurringCandidate[]) => completePartition(prefix, false)?.cadence === rule.cadence;
	const currentRows = namingPeriod(rows, false, rule.cadence);
	if (currentRows) return currentRows.length === rows.length ? rows : currentRows;
	const sourceIds = sourceStreamById.get(rows[rows.length - 1].id)!;
	const sourceRows = rows.filter(({id}) => sourceIds.has(id));
	return sourceRows.length !== rows.length && recognized(sourceRows) ? sourceRows : rows;
}

type NamingPeriodCache = Map<string, {start: number | null; children: NamingPeriodCache}>;
type QualificationCache = {cadence?: RecurringCadence | null; children: Map<string, QualificationCache>};
type NamingPeriodLookup = (
	rows: readonly RecurringCandidate[],
	person: boolean,
	cadence?: RecurringCadence,
) => RecurringCandidate[] | null;

function createNamingPeriodLookup(byId: ReadonlyMap<string, RecurringCandidate>): NamingPeriodLookup {
	const periods = new Map<string, NamingPeriodCache>();
	const qualifications = new Map<boolean, QualificationCache>();
	return (rows, person, cadence) => {
		const mode = `${person}:${cadence ?? ''}`;
		if (!periods.has(mode)) periods.set(mode, new Map());
		if (!qualifications.has(person)) qualifications.set(person, {children: new Map()});
		return latestNamingPeriod(
			rows,
			byId,
			(part) => {
				let qualified = qualifications.get(person)!;
				for (const {id} of part) {
					if (!qualified.children.has(id)) qualified.children.set(id, {children: new Map()});
					qualified = qualified.children.get(id)!;
				}
				if (qualified.cadence === undefined) {
					const detected = recognizePartition([...part], person);
					qualified.cadence =
						detected.length === 1 && detected[0].rows.length === part.length
							? detected[0].rule.cadence
							: null;
				}
				return qualified.cadence !== null && (!cadence || qualified.cadence === cadence);
			},
			periods.get(mode)!,
		);
	};
}

// apps/api/docs/recurring-detection.md, "What a linked series takes from its current name": the price and due date come
// from the current name once its payments are a series by themselves.
function latestNamingPeriod(
	rows: readonly RecurringCandidate[],
	byId: ReadonlyMap<string, RecurringCandidate>,
	recognized: (part: RecurringCandidate[]) => boolean,
	cache: NamingPeriodCache,
): RecurringCandidate[] | null {
	const latest = byId.get(rows[rows.length - 1].id)!;
	const accountRows = rows.filter(({id}) => byId.get(id)!.bankAccountId === latest.bankAccountId);
	const firstByKey = new Map<string, number>();
	let start: number | null = null;
	for (const [index, {id}] of accountRows.entries()) {
		const key = byId.get(id)!.merchantKey;
		if (!firstByKey.has(key)) firstByKey.set(key, index);
		let node = cache.get(id);
		if (!node) {
			let current: number | null = null;
			if (firstByKey.size > 1) {
				if (start !== null && start > 0 && recognized(accountRows.slice(start, index + 1))) current = start;
				let boundary = index + 1;
				while (boundary > (current ?? -1) && boundary > 0) {
					boundary--;
					for (let member = boundary; member >= boundary; member--) {
						boundary = Math.min(boundary, firstByKey.get(byId.get(accountRows[member].id)!.merchantKey)!);
					}
					if (current !== null && boundary <= current) break;
					if (recognized(accountRows.slice(boundary, index + 1))) {
						current = boundary;
						break;
					}
				}
			}
			node = {start: current, children: new Map()};
			cache.set(id, node);
		}
		start = node.start;
		cache = node.children;
	}
	if (firstByKey.size === 1) return recognized(accountRows) ? accountRows : null;
	return start === null ? null : accountRows.slice(start);
}

export function isPersonTransferCategory({category}: Pick<RecurringCandidate, 'category'>): boolean {
	return category !== null && PERSON_TRANSFER_CATEGORIES.has(category);
}

export function foldName(name: string): string {
	return name.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/\s+/g, ' ').trim();
}

function isSameAmount(rows: readonly RecurringCandidate[]): boolean {
	return rows.every(({amountCents}) => amountCents === rows[0].amountCents);
}

// apps/api/docs/recurring-detection.md, "When yearly payments count": too many other payments in between make a yearly
// rhythm chance.
function isCoincidentalYearlyChain(rows: readonly RecurringCandidate[], chain: readonly RecurringCandidate[]): boolean {
	const first = chain[0].date;
	const last = chain[chain.length - 1].date;
	const inChain = new Set(chain.map(({id}) => id));
	const others = rows.filter(({id}) => !inChain.has(id));
	const between = others.filter(({date}) => date >= first && date <= last);
	const [minGap, maxGap] = cadenceRule('YEARLY').medianGap;
	const ownYearlyPair = (row: RecurringCandidate) =>
		others.some((other) => {
			const gap = Math.abs(toDayNumber(other.date) - toDayNumber(row.date));
			return other.amountCents === row.amountCents && gap >= minGap && gap <= maxGap;
		});
	const repeatsPair =
		chain.length === 2 && between.some((row) => row.amountCents === chain[0].amountCents && !ownYearlyPair(row));
	return repeatsPair || between.length > MAX_OTHER_PAYMENTS_IN_YEARLY_SPAN;
}

// apps/api/docs/recurring-detection.md, "When amounts are close enough": each amount is compared with the one before
// it.
function chainByAmount(rows: readonly RecurringCandidate[]): RecurringCandidate[][] {
	const chains: RecurringCandidate[][] = [];
	for (const row of rows) {
		let best: RecurringCandidate[] | null = null;
		let bestDistance = 0n;
		for (const chain of chains) {
			const latest = chain[chain.length - 1].amountCents;
			const distance = abs(row.amountCents - latest);
			if (!withinAmountTolerance(distance, latest)) continue;
			if (!best || distance < bestDistance) {
				best = chain;
				bestDistance = distance;
			}
		}
		if (best) {
			const prefix = best.slice(0, -1);
			const rule = matchCadence(prefix);
			if (rule) {
				const expected = toDayNumber(addCycles(prefix, rule, 1));
				const last = best[best.length - 1];
				if (
					toDayNumber(last.date) < expected - rule.toleranceDays &&
					Math.abs(toDayNumber(row.date) - expected) <= rule.toleranceDays
				) {
					best.pop();
					chains.push([last]);
				}
			}
			best.push(row);
		} else chains.push([row]);
	}
	return chains;
}

// apps/api/docs/recurring-detection.md, "When a price change stays one series": read by price, a new price joins only
// the one price it follows by a cycle.
function successivePriceChains(
	chains: readonly RecurringCandidate[][],
	cadenceOf: (rows: readonly RecurringCandidate[]) => CadenceRule | null,
): RecurringCandidate[][] {
	const rules = chains.map(cadenceOf);
	const successors = chains.map(() => [] as number[]);
	const predecessors = chains.map(() => [] as number[]);
	for (let from = 0; from < chains.length; from++) {
		const rule = rules[from];
		if (!rule) continue;
		for (let to = from + 1; to < chains.length; to++) {
			if (rules[to]?.cadence !== rule.cadence) continue;
			const older = chains[from];
			const newer = chains[to];
			const gap = toDayNumber(newer[0].date) - toDayNumber(older[older.length - 1].date);
			if (Math.abs(gap - rule.nominalDays) > rule.toleranceDays) continue;
			const joined = [...older, ...newer];
			if (cadenceOf(joined)?.cadence !== rule.cadence || !latestPricePeriod(joined, [older, newer], rule))
				continue;
			successors[from].push(to);
			predecessors[to].push(from);
		}
	}

	const consumed = new Set<number>();
	const result: RecurringCandidate[][] = [];
	for (let start = 0; start < chains.length; start++) {
		if (consumed.has(start)) continue;
		let joined = chains[start];
		let current = start;
		while (successors[current].length === 1) {
			const next = successors[current][0];
			if (predecessors[next].length !== 1) break;
			const extended = [...joined, ...chains[next]];
			const rule = cadenceOf(extended);
			if (!rule || !latestPricePeriod(extended, chains, rule)) break;
			joined = extended;
			consumed.add(next);
			current = next;
		}
		result.push(joined);
	}
	return retainIsolatedPayments(result, chains, cadenceOf);
}

// apps/api/docs/recurring-detection.md, "When a price change stays one series": a single payment is added to changed
// prices only when one series has an empty cycle for it.
function retainIsolatedPayments(
	groups: readonly RecurringCandidate[][],
	chains: readonly RecurringCandidate[][],
	cadenceOf: (rows: readonly RecurringCandidate[]) => CadenceRule | null,
): RecurringCandidate[][] {
	const established = groups.flatMap((rows) => {
		const rule = cadenceOf(rows);
		return rule ? [{rows, rule, additions: [] as RecurringCandidate[]}] : [];
	});
	for (const chain of chains) {
		if (cadenceOf(chain)) continue;
		for (const row of chain) {
			const owners = established.filter(({rows, rule}) => {
				const neighbours = [
					rows.findLast(({date}) => date <= row.date),
					rows.find(({date}) => date >= row.date),
				];
				return neighbours.every(
					(neighbour) =>
						!neighbour ||
						Math.abs(Math.abs(toDayNumber(row.date) - toDayNumber(neighbour.date)) - rule.nominalDays) <=
							rule.toleranceDays,
				);
			});
			if (owners.length === 1) owners[0].additions.push(row);
		}
	}
	return groups.map((rows) => {
		const owner = established.find((entry) => entry.rows === rows);
		if (chains.includes(rows) || !owner?.additions.length) return rows;
		const additions = owner.additions.filter((row) =>
			owner.additions.every(
				(other) =>
					row === other ||
					Math.abs(toDayNumber(row.date) - toDayNumber(other.date)) >=
						owner.rule.nominalDays - owner.rule.toleranceDays,
			),
		);
		const extended = [...rows, ...additions].sort(byDateThenId);
		return cadenceOf(extended)?.cadence === owner.rule.cadence && latestPricePeriod(extended, chains, owner.rule)
			? extended
			: rows;
	});
}

// apps/api/docs/recurring-detection.md, "When one merchant has two series": beside a varying series, the other payments
// must all keep one fixed price.
function rhythmStreams(
	rows: readonly RecurringCandidate[],
	cadenceOf: (rows: readonly RecurringCandidate[]) => CadenceRule | null,
	person: boolean,
): RecognizedPartition[] {
	const single = rhythmStream(rows, cadenceOf, false, person);
	if (single) return [single];
	const main = rhythmStream(rows, cadenceOf, true, person);
	if (!main) return [];
	const inMain = new Set(main.rows);
	const outside = rows.filter((row) => !inMain.has(row));
	const second = rhythmStream(outside, cadenceOf, false, person);
	return second?.amountKind === 'FIXED' && second.rows.length === outside.length ? [main, second] : [];
}

// apps/api/docs/recurring-detection.md, "When a varying amount is one series": a run on a rhythm among other payments
// must not be chance.
function rhythmStream(
	rows: readonly RecurringCandidate[],
	cadenceOf: (rows: readonly RecurringCandidate[]) => CadenceRule | null,
	rhythmicLeftovers: boolean,
	person: boolean,
): RecognizedPartition | null {
	let best: RecognizedPartition | null = null;
	for (const rule of CADENCE_RULES) {
		const path = rhythmPaths(rows, rule)
			.map((candidate) => qualifiedBillingHistory(candidate, person))
			.find((candidate) => cadenceOf(candidate)?.cadence === rule.cadence);
		if (!path) continue;
		const inPath = new Set(path);
		const outside = rows.filter((row) => !inPath.has(row));
		const days = new Set(path.map(({date}) => date));
		if (outside.some(({date}) => days.has(date))) continue;
		if (alternatesPrices(path) || hasOtherCadencePrice(path, rule)) continue;
		const amountKind = streamAmountKind(path, rule);
		if (amountKind === 'VARIABLE' && !variableAllowed(rule, path, person)) continue;
		if (
			amountKind === 'VARIABLE' &&
			!rhythmicLeftovers &&
			parseMerchantKey(path[0].merchantKey).direction === 'EXPENSE'
		) {
			const inSpan = rows.filter(({date}) => date >= path[0].date && date <= path[path.length - 1].date);
			if (path.length * 2 <= inSpan.length) continue;
		}
		const purposes = new Set(path.flatMap(({category}) => (category ? [category] : [])));
		if (amountKind === 'VARIABLE' && purposes.size > 1) continue;
		if (best && path.length <= best.rows.length) continue;
		if (!rhythmicLeftovers && CADENCE_RULES.some((other) => cadenceOf(rhythmPath(outside, other) ?? []))) continue;
		best = {rows: [...path], rule, amountKind};
	}
	return best;
}

function alternatesPrices(rows: readonly RecurringCandidate[]): boolean {
	const near = (a: RecurringCandidate, b: RecurringCandidate) => nearAmount(a.amountCents, b.amountCents);
	return rows.some(
		(row, index) =>
			index > 0 &&
			index < rows.length - 1 &&
			!near(row, rows[index - 1]) &&
			!near(row, rows[index + 1]) &&
			near(rows[index - 1], rows[index + 1]) &&
			rows.slice(index + 2, index + 2 + MAX_CYCLES_PER_GAP).some((later) => near(later, row)),
	);
}

function hasOtherCadencePrice(rows: readonly RecurringCandidate[], rule: CadenceRule): boolean {
	return chainByAmount(rows).some((chain) => {
		if (chain.length < rule.minCount) return false;
		const matches = matchingCadences(chain);
		return matches.length > 0 && !matches.includes(rule);
	});
}

function rhythmPaths(rows: readonly RecurringCandidate[], rule: CadenceRule): RecurringCandidate[][] {
	const best = rhythmPath(rows, rule);
	if (!best) return [];
	if (rule.cadence !== 'YEARLY') return [best];
	const byAmount = new Map<bigint, RecurringCandidate[]>();
	for (const row of rows) {
		const group = byAmount.get(row.amountCents);
		if (group) group.push(row);
		else byAmount.set(row.amountCents, [row]);
	}
	if (byAmount.size === 1) return [best];
	const sameAmount = [...byAmount.values()].flatMap((group) => {
		const path = rhythmPath(group, rule);
		return path?.length === best.length ? [path] : [];
	});
	return [best, ...sameAmount];
}

function rhythmPath(rows: readonly RecurringCandidate[], rule: CadenceRule): RecurringCandidate[] | null {
	const days = rows.map((row) => toDayNumber(row.date));
	const maxGap = rule.nominalDays * MAX_CYCLES_PER_GAP + rule.toleranceDays;
	const count: number[] = [];
	const drift: number[] = [];
	const previous: number[] = [];
	let end = -1;
	for (let index = 0; index < rows.length; index++) {
		count[index] = 1;
		drift[index] = 0;
		previous[index] = -1;
		for (let before = index - 1; before >= 0 && days[index] - days[before] <= maxGap; before--) {
			const gap = days[index] - days[before];
			if (!isRegularGap(gap, rule)) continue;
			const cycles = Math.max(1, Math.round(gap / rule.nominalDays));
			const candidateDrift = drift[before] + Math.abs(gap - cycles * rule.nominalDays);
			if (
				count[before] + 1 > count[index] ||
				(count[before] + 1 === count[index] && candidateDrift < drift[index])
			) {
				count[index] = count[before] + 1;
				drift[index] = candidateDrift;
				previous[index] = before;
			}
		}
		if (end < 0 || count[index] > count[end] || (count[index] === count[end] && drift[index] < drift[end])) {
			end = index;
		}
	}
	if (end < 0 || count[end] < rule.minCount) return null;
	const path: RecurringCandidate[] = [];
	for (let index = end; index >= 0; index = previous[index]) path.unshift(rows[index]);
	return path;
}

function priceRuns(rows: readonly RecurringCandidate[]): RecurringCandidate[][] {
	const runs: RecurringCandidate[][] = [];
	for (const row of rows) {
		const run = runs[runs.length - 1];
		if (run && nearAmount(row.amountCents, run[run.length - 1].amountCents)) run.push(row);
		else runs.push([row]);
	}
	return runs;
}

// apps/api/docs/recurring-detection.md, "When a varying amount is one series": the amount is fixed while the current
// price, or the one before it, has held.
function streamAmountKind(rows: readonly RecurringCandidate[], rule: CadenceRule): RecurringAmountKind {
	const runs = priceRuns(rows);
	const sustained = (run: readonly RecurringCandidate[]) => run.length >= rule.minCount;
	const current = runs[runs.length - 1];
	const changing = !sustained(current) && runs.length > 1 && sustained(runs[runs.length - 2]);
	if (!sustained(current) && !changing) return 'VARIABLE';
	const settled = runs.filter(sustained).reduce((total, run) => total + run.length, 0);
	return settled + (changing ? current.length : 0) >= rows.length * MIN_REGULAR_GAP_SHARE ? 'FIXED' : 'VARIABLE';
}

// apps/api/docs/recurring-detection.md, "When a varying amount is one series": extra charges with a rhythm of their own
// are another bill.
function hasRecurringOverlap(rows: readonly RecurringCandidate[], rule: CadenceRule): boolean {
	const overlapping = shortGapRows(rows, rule);
	const followsCadence = (path: readonly RecurringCandidate[], lastIndex: number): boolean => {
		if (matchCadence(path)?.cadence === rule.cadence) return true;
		if (path.length >= rule.minCount + 1) return false;
		for (let next = lastIndex + 1; next < overlapping.length; next++) {
			const gap = toDayNumber(overlapping[next].date) - toDayNumber(overlapping[lastIndex].date);
			if (gap > rule.nominalDays * MAX_CYCLES_PER_GAP + rule.toleranceDays) break;
			if (isRegularGap(gap, rule) && followsCadence([...path, overlapping[next]], next)) return true;
		}
		return false;
	};
	return overlapping.some((row, index) => followsCadence([row], index));
}

function hasOverlappingCycles(rows: readonly RecurringCandidate[], rule: CadenceRule): boolean {
	return shortGapRows(rows, rule).length > 0;
}

function shortGapRows(rows: readonly RecurringCandidate[], rule: CadenceRule): RecurringCandidate[] {
	return rows.filter(
		(row, index) =>
			index > 0 &&
			toDayNumber(row.date) - toDayNumber(rows[index - 1].date) < rule.nominalDays - rule.toleranceDays,
	);
}

// apps/api/docs/recurring-detection.md, "When a price change stays one series": prices that each hold, one after
// another on one rhythm, are one series.
function latestPricePeriod(
	rows: readonly RecurringCandidate[],
	chains: readonly RecurringCandidate[][],
	rule: CadenceRule,
): RecurringCandidate[] | null {
	if (hasOverlappingCycles(rows, rule)) return null;
	const chainOf = new Map<RecurringCandidate, RecurringCandidate[]>();
	for (const chain of chains) {
		if (chain.length >= rule.minCount) for (const row of chain) chainOf.set(row, chain);
	}
	const periods: RecurringCandidate[][] = [];
	let previous: RecurringCandidate[] | undefined;
	for (const row of rows) {
		const chain = chainOf.get(row);
		if (!chain) continue;
		if (chain === previous) periods[periods.length - 1].push(row);
		else periods.push([row]);
		previous = chain;
	}
	const sustained = periods.filter((period) => period.length >= rule.minCount);
	if (
		periods.some(
			(period) =>
				period.length < rule.minCount && matchCadence(chainOf.get(period[0])!)?.cadence === rule.cadence,
		)
	)
		return null;
	if (
		sustained.some((period) => {
			const periodRule = matchCadence(period);
			return periodRule !== null && periodRule.cadence !== rule.cadence;
		})
	)
		return null;
	const sustainedCount = sustained.reduce((count, period) => count + period.length, 0);
	return sustained.length > 1 && sustainedCount / rows.length >= MIN_REGULAR_GAP_SHARE
		? sustained[sustained.length - 1]
		: null;
}

export function nearAmount(amount: bigint, reference: bigint): boolean {
	return withinAmountTolerance(abs(amount - reference), reference);
}

function withinAmountTolerance(distance: bigint, reference: bigint): boolean {
	const percentTolerance = (reference * AMOUNT_TOLERANCE_PERCENT) / 100n;
	return distance <= (percentTolerance > AMOUNT_TOLERANCE_CENTS ? percentTolerance : AMOUNT_TOLERANCE_CENTS);
}

// apps/api/docs/recurring-detection.md, "Which rhythm payments have": a skipped payment does not break a rhythm.
function matchingCadences(rows: readonly RecurringCandidate[]): CadenceRule[] {
	if (rows.length < 2) return [];
	const days = rows.map((row) => toDayNumber(row.date));
	const gaps = days.slice(1).map((day, index) => day - days[index]);
	const medianGap = medianNumber(gaps);
	return CADENCE_RULES.filter((rule) => {
		const [min, max] = rule.medianGap;
		if (medianGap < min || medianGap > max || rows.length < rule.minCount) return false;
		if (
			rule.cadence === 'FOUR_WEEKLY' &&
			!cadenceDistances(rows, days, rule).every((distance) => distance <= rule.toleranceDays)
		)
			return false;
		const regular = gaps.filter((gap) => isRegularGap(gap, rule)).length;
		return regular / gaps.length >= MIN_REGULAR_GAP_SHARE;
	});
}

// apps/api/docs/recurring-detection.md, "Which rhythm payments have": between monthly and four-weekly, a steady day of
// the month means monthly.
function matchCadence(rows: readonly RecurringCandidate[]): CadenceRule | null {
	const matches = matchingCadences(rows);
	if (matches.length < 2) return matches[0] ?? null;
	const days = rows.map((row) => toDayNumber(row.date));
	const scored = matches.map((rule) => ({rule, distances: cadenceDistances(rows, days, rule)}));
	const monthly = scored.find(({rule}) => rule.cadence === 'MONTHLY');
	const fourWeekly = scored.find(({rule}) => rule.cadence === 'FOUR_WEEKLY');
	if (
		monthly &&
		fourWeekly &&
		monthly.distances.every((distance) => distance <= monthly.rule.toleranceDays) &&
		!days.every((day) => (day - days[0]) % fourWeekly.rule.nominalDays === 0)
	)
		return monthly.rule;
	return scored
		.map(({rule, distances}) => ({rule, drift: distances.reduce((total, distance) => total + distance, 0)}))
		.sort((a, b) => a.drift - b.drift || Number(b.rule.months > 0) - Number(a.rule.months > 0))[0].rule;
}

function cadenceDistances(rows: readonly RecurringCandidate[], days: readonly number[], rule: CadenceRule): number[] {
	if (rule.months === 0) {
		const offsets = days.map((day) => {
			const elapsed = day - days[0];
			return elapsed - Math.round(elapsed / rule.nominalDays) * rule.nominalDays;
		});
		const phase = medianNumber(offsets);
		return offsets.map((offset) => Math.abs(offset - phase));
	}
	const anchorDay = rowsAnchorDay(rows);
	return rows.map((row, index) => Math.abs(days[index] - toDayNumber(calendarPaymentDate(row.date, anchorDay))));
}

function isRegularGap(gap: number, rule: CadenceRule): boolean {
	for (let cycles = 1; cycles <= MAX_CYCLES_PER_GAP; cycles++) {
		if (Math.abs(gap - cycles * rule.nominalDays) <= rule.toleranceDays) return true;
	}
	return false;
}

export function seriesFrom(
	entry: UndatedRecurringSeries,
	rows: readonly RecurringCandidate[],
): UndatedRecurringSeries | null {
	if (rows.length === 0) return null;
	const rule = cadenceRule(entry.cadence);
	const role = (ids: readonly string[] | undefined) => {
		const kept = new Set(ids);
		const cut = ids ? rows.filter(({id}) => kept.has(id)) : [];
		return cut.length > 0 ? cut : rows;
	};
	const calendar = role(entry.calendarTransactionIds);
	const built = buildSeries(rows, rule, entry.amountKind, {
		calendarRows: () => calendar,
		priceRows: role(entry.priceTransactionIds),
	});
	const {key, merchantKey, name, direction, currency, firstDate, category} = entry;
	const counted = new Set(rows.map(({id}) => id));
	return {
		...built,
		key,
		merchantKey,
		name,
		direction,
		currency,
		restartTransactionIds: entry.restartTransactionIds.filter((id) => counted.has(id)),
		firstDate,
		category,
		calendarTransactionIds: entry.calendarTransactionIds,
		priceTransactionIds: entry.priceTransactionIds,
	};
}

export function monthlyContinuationPart(rows: readonly RecurringCandidate[]): UndatedRecurringSeries {
	return seriesOnRhythm({cadence: 'MONTHLY', amountKind: 'FIXED'}, rows);
}

export function seriesOnRhythm(
	{cadence, amountKind}: Pick<UndatedRecurringSeries, 'cadence' | 'amountKind'>,
	rows: readonly RecurringCandidate[],
): UndatedRecurringSeries {
	return buildSeries([...rows].sort(byDateThenId), cadenceRule(cadence), amountKind);
}

export function hasSettledMonthlyPrice(rows: readonly RecurringCandidate[], amountCents: bigint): boolean {
	const {minCount} = cadenceRule('MONTHLY');
	return rows.length >= minCount && rows.slice(-minCount).every((row) => row.amountCents === amountCents);
}

export function occupiesMonthlySlots(
	older: readonly RecurringCandidate[],
	newer: readonly RecurringCandidate[],
): boolean {
	const rule = cadenceRule('MONTHLY');
	const prefix = [...older].sort(byDateThenId);
	for (const row of [...newer].sort(byDateThenId)) {
		let matches = false;
		for (let cycles = 1; cycles <= MAX_CYCLES_PER_GAP; cycles++) {
			if (Math.abs(toDayNumber(row.date) - toDayNumber(addCycles(prefix, rule, cycles))) <= rule.toleranceDays) {
				matches = true;
				break;
			}
		}
		if (!matches) return false;
		prefix.push(row);
	}
	return true;
}

function buildSeries(
	rows: readonly RecurringCandidate[],
	rule: CadenceRule,
	amountKind: RecurringAmountKind,
	{
		calendarRows,
		priceRows = rows,
	}: {
		calendarRows?: (prefix: readonly RecurringCandidate[]) => readonly RecurringCandidate[];
		priceRows?: readonly RecurringCandidate[];
	} = {},
): UndatedRecurringSeries {
	const first = rows[0];
	const latest = rows[rows.length - 1];
	const expectedDate = (prefix: readonly RecurringCandidate[]) =>
		addCycles(calendarRows?.(prefix) ?? prefix, rule, 1);
	const calendar = calendarRows?.(rows) ?? rows;
	const direction =
		parseMerchantKey(first.merchantKey).direction === BANK_TRANSACTION_DIRECTIONS.INCOME
			? BANK_TRANSACTION_DIRECTIONS.INCOME
			: BANK_TRANSACTION_DIRECTIONS.EXPENSE;
	const converted = rows.every((row) => row.baseAmountCents !== null);
	const perMonth = (perPayment: bigint) => divideRounded(perPayment * rule.paymentsPerYear, 12n);
	const amounts =
		amountKind === 'FIXED'
			? fixedAmounts(rows, converted, perMonth)
			: variableAmounts(priceRows, rule, direction, converted, perMonth);

	return {
		key: seriesKey(first.merchantKey, first.currency, first.id),
		merchantKey: first.merchantKey,
		bankAccountId: latest.bankAccountId,
		name: latest.name,
		direction,
		cadence: rule.cadence,
		amountKind,
		currency: first.currency,
		latestAmount: formatCents(latest.amountCents),
		...amounts,
		transactionIds: rows.map((row) => row.id),
		restartTransactionIds: rows
			.filter((row, index) => index > 0 && row.date > addDays(expectedDate(rows.slice(0, index)), GRACE_DAYS))
			.map((row) => row.id),
		firstDate: first.date,
		lastDate: latest.date,
		nextExpectedDate: expectedDate(rows),
		anchorDay: rule.months > 0 ? rowsAnchorDay(calendar) : null,
		category: latest.category,
		...(calendar.length !== rows.length && {calendarTransactionIds: calendar.map(({id}) => id)}),
		...(priceRows.length !== rows.length && {priceTransactionIds: priceRows.map(({id}) => id)}),
	};
}

type SeriesAmounts = Pick<
	UndatedRecurringSeries,
	| 'typicalAmount'
	| 'usualMonthlyEquivalent'
	| 'usualBaseAmount'
	| 'paidMonthlyEquivalent'
	| 'amountRange'
	| 'recentPayments'
	| 'higherThanUsual'
	| 'priceChange'
	| 'priceHistory'
>;

function fixedAmounts(
	rows: readonly RecurringCandidate[],
	converted: boolean,
	perMonth: (perPayment: bigint) => bigint,
): SeriesAmounts {
	const shown = shownPayment(rows);
	return {
		typicalAmount: formatCents(shown.amountCents),
		usualMonthlyEquivalent: converted ? perMonth(shown.baseAmountCents!) : null,
		usualBaseAmount: converted ? shown.baseAmountCents : null,
		paidMonthlyEquivalent: null,
		amountRange: null,
		recentPayments: [],
		higherThanUsual: false,
		priceChange: priceChange(rows, shown),
		priceHistory: priceHistory(rows),
	};
}

// apps/api/docs/recurring-detection.md, "Which amount is shown": a varying series shows the median of its recent
// payments.
function variableAmounts(
	rows: readonly RecurringCandidate[],
	rule: CadenceRule,
	direction: BankTransactionDirection,
	converted: boolean,
	perMonth: (perPayment: bigint) => bigint,
): SeriesAmounts {
	const recent = rows.slice(-RECENT_PAYMENTS);
	const amounts = recent.map(({amountCents}) => amountCents);
	const latest = recent[recent.length - 1];
	const before = amounts.slice(0, -1);
	const highestBefore = before.length ? maxCents(before) : 0n;
	const usualBaseAmount = converted ? medianCents(recent.map(({baseAmountCents}) => baseAmountCents!)) : null;
	return {
		typicalAmount: formatCents(medianCents(amounts)),
		usualMonthlyEquivalent: usualBaseAmount === null ? null : perMonth(usualBaseAmount),
		usualBaseAmount,
		paidMonthlyEquivalent: converted && rule.cadence === 'MONTHLY' ? latest.baseAmountCents : null,
		amountRange: {
			low: formatCents(amounts.reduce((low, amount) => (amount < low ? amount : low))),
			high: formatCents(maxCents(amounts)),
		},
		recentPayments: recent.map(({date, amountCents}) => ({date, amount: formatCents(amountCents)})),
		higherThanUsual:
			direction === BANK_TRANSACTION_DIRECTIONS.EXPENSE &&
			before.length >= MIN_USUAL_PAYMENTS &&
			latest.amountCents > highestBefore &&
			exceeds(latest.amountCents, highestBefore, HIGHER_THAN_USUAL),
		priceChange: null,
		priceHistory: null,
	};
}

function maxCents(values: readonly bigint[]): bigint {
	return values.reduce((high, amount) => (amount > high ? amount : high));
}

// apps/api/docs/recurring-detection.md, "Which amount is shown": a jump becomes the price only once it repeats.
function shownPayment(rows: readonly RecurringCandidate[]): RecurringCandidate {
	let shown = rows[0];
	for (let index = 1; index < rows.length; index++) {
		const row = rows[index];
		const next = rows[index + 1];
		const repeatedByNext = next !== undefined && !exceeds(next.amountCents, row.amountCents, ONE_OFF_JUMP);
		const repeatsRecent = rows
			.slice(Math.max(0, index - REPEAT_LOOKBACK_PAYMENTS), index)
			.some(({amountCents}) => nearAmount(amountCents, row.amountCents));
		const jumped = exceeds(row.amountCents, shown.amountCents, ONE_OFF_JUMP);
		if (!jumped || repeatedByNext || repeatsRecent) shown = row;
	}
	return shown;
}

type Threshold = {percent: bigint; cents: bigint};

function exceeds(amount: bigint, price: bigint, {percent, cents}: Threshold): boolean {
	const distance = abs(amount - price);
	return distance > cents && distance * 100n > price * percent;
}

// apps/api/docs/recurring-detection.md, "Which amount is shown": a one-off is no price change.
function priceChange(rows: readonly RecurringCandidate[], shown: RecurringCandidate): RecurringPriceChange | null {
	const latest = rows[rows.length - 1];
	if (shown !== latest) return null;
	let start = rows.length - 1;
	while (start > 0 && !exceeds(rows[start - 1].amountCents, shown.amountCents, PRICE_CHANGE)) start--;
	if (start === 0 || rows.length - start > PRICE_CHANGE_SHOWN_PAYMENTS) return null;
	const before = shownPayment(rows.slice(0, start)).amountCents;
	if (!exceeds(shown.amountCents, before, PRICE_CHANGE)) return null;
	return {amount: formatCents(shown.amountCents - before), since: rows[start].date};
}

function priceHistory(rows: readonly RecurringCandidate[]): PriceRun[] {
	const steps: RecurringCandidate[][] = [];
	for (const row of rows) {
		const step = steps[steps.length - 1];
		if (step && !exceeds(row.amountCents, step[step.length - 1].amountCents, PRICE_CHANGE)) step.push(row);
		else steps.push([row]);
	}
	const newestOneOff = shownPayment(rows) !== rows[rows.length - 1];
	const runs: {priced: RecurringCandidate[]; all: RecurringCandidate[]}[] = [];
	let carried: RecurringCandidate[] = [];
	steps.forEach((step, index) => {
		const last = index === steps.length - 1;
		const oneOff = step.length === 1 && steps.length > 1 && (!last || newestOneOff);
		const run = runs[runs.length - 1];
		if (oneOff && run) run.all.push(...step);
		else if (oneOff) carried = [...carried, ...step];
		else if (run && !exceeds(step[0].amountCents, run.priced[run.priced.length - 1].amountCents, PRICE_CHANGE)) {
			run.priced.push(...step);
			run.all.push(...step);
		} else {
			runs.push({priced: [...step], all: [...carried, ...step]});
			carried = [];
		}
	});
	if (runs.length === 0) runs.push({priced: carried, all: carried});
	return runs.map(({priced, all}) => ({
		amount: formatCents(priced[priced.length - 1].amountCents),
		firstAmount: formatCents(all[0].amountCents),
		from: all[0].date,
		to: all[all.length - 1].date,
		count: all.length,
	}));
}

export function seriesKey(merchantKey: string, currency: string, firstId: string) {
	return createHash('sha256').update([merchantKey, currency, firstId].join('\u0000')).digest('hex').slice(0, 32);
}

// apps/api/docs/recurring-detection.md, "When the next payment is due": monthly, quarterly and yearly payments are due
// on the usual day of the month.
function addCycles(rows: readonly RecurringCandidate[], rule: CadenceRule, cycles: number): string {
	const lastDate = rows[rows.length - 1].date;
	if (rule.months === 0) return addDays(lastDate, rule.nominalDays * cycles);
	const anchorDay = rowsAnchorDay(rows);
	const [year, month] = calendarPaymentDate(lastDate, anchorDay).split('-').map(Number);
	return anchorDate(year, month - 1 + rule.months * cycles, anchorDay);
}

function rowsAnchorDay(rows: readonly RecurringCandidate[]): number {
	const days = rows.map((row) => Number(row.date.slice(8, 10)));
	return calendarAnchorDay(days, days[days.length - 1]);
}

function calendarPaymentDate(date: string, anchorDay: number): string {
	const [year, month] = date.split('-').map(Number);
	return [-1, 0, 1]
		.map((offset) => anchorDate(year, month - 1 + offset, anchorDay))
		.reduce((best, candidate) =>
			Math.abs(toDayNumber(candidate) - toDayNumber(date)) < Math.abs(toDayNumber(best) - toDayNumber(date))
				? candidate
				: best,
		);
}

// apps/api/docs/recurring-detection.md, "When the next payment is due": the billing day moves once half of the payments
// are on the new day.
function calendarAnchorDay(days: readonly number[], latestDay: number): number {
	const unwrapped = unwrapAtLargestGap(days);
	const middle = Math.floor(unwrapped.length / 2);
	const wrap = (day: number) => ((day - 1) % 31) + 1;
	const atLeastTwoPaymentsOnEachSide = unwrapped.length >= 4 && unwrapped.length % 2 === 0;
	const billingDayMoved =
		atLeastTwoPaymentsOnEachSide && unwrapped[middle] - unwrapped[middle - 1] > SAME_BILLING_DAY_MAX_SPREAD_DAYS;
	if (billingDayMoved) {
		const distance = (day: number) =>
			Math.min(Math.abs(wrap(day) - latestDay), 31 - Math.abs(wrap(day) - latestDay));
		const [lower, upper] = [unwrapped[middle - 1], unwrapped[middle]];
		return wrap(distance(upper) < distance(lower) ? upper : lower);
	}
	return wrap(Math.round(medianNumber(unwrapped)));
}

function unwrapAtLargestGap(days: readonly number[]): number[] {
	const sorted = [...days].sort((a, b) => a - b);
	let start = 0;
	let largestGap = sorted[0] + 31 - sorted[sorted.length - 1];
	for (let index = 1; index < sorted.length; index++) {
		const gap = sorted[index] - sorted[index - 1];
		if (gap > largestGap) {
			largestGap = gap;
			start = index;
		}
	}
	return sorted.map((day) => (day < sorted[start] ? day + 31 : day)).sort((a, b) => a - b);
}

function anchorDate(year: number, monthIndex: number, anchorDay: number): string {
	const target = new Date(Date.UTC(year, monthIndex, 1));
	const lastDayOfMonth = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
	target.setUTCDate(Math.min(anchorDay, lastDayOfMonth));
	return target.toISOString().slice(0, 10);
}

function byDateThenId(a: RecurringCandidate, b: RecurringCandidate): number {
	return a.date.localeCompare(b.date) || a.id.localeCompare(b.id);
}

function toDayNumber(date: string): number {
	return Date.UTC(Number(date.slice(0, 4)), Number(date.slice(5, 7)) - 1, Number(date.slice(8, 10))) / DAY_MS;
}

function medianNumber(values: readonly number[]): number {
	const sorted = [...values].sort((a, b) => a - b);
	const middle = Math.floor(sorted.length / 2);
	return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

function abs(value: bigint): bigint {
	return value < 0n ? -value : value;
}
