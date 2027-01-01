const AVAILABLE_BALANCE_PREFERENCE = 2;
const BOOKED_BALANCE_PREFERENCE = 1;
const UNKNOWN_BALANCE_PREFERENCE = 0;

const BALANCE_PREFERENCES: Readonly<Record<string, number>> = {
	AVAILABLE: AVAILABLE_BALANCE_PREFERENCE,
	AVAILABLEBALANCE: AVAILABLE_BALANCE_PREFERENCE,
	CLAV: AVAILABLE_BALANCE_PREFERENCE,
	CLOSINGAVAILABLE: AVAILABLE_BALANCE_PREFERENCE,
	FORWARDAVAILABLE: AVAILABLE_BALANCE_PREFERENCE,
	FWAV: AVAILABLE_BALANCE_PREFERENCE,
	INTERIMAVAILABLE: AVAILABLE_BALANCE_PREFERENCE,
	ITAV: AVAILABLE_BALANCE_PREFERENCE,
	OPAV: AVAILABLE_BALANCE_PREFERENCE,
	OPENINGAVAILABLE: AVAILABLE_BALANCE_PREFERENCE,
	BOOKED: BOOKED_BALANCE_PREFERENCE,
	BOOKEDBALANCE: BOOKED_BALANCE_PREFERENCE,
	CLBD: BOOKED_BALANCE_PREFERENCE,
	CLOSINGBOOKED: BOOKED_BALANCE_PREFERENCE,
	INTERIMBOOKED: BOOKED_BALANCE_PREFERENCE,
	ITBD: BOOKED_BALANCE_PREFERENCE,
	OPBD: BOOKED_BALANCE_PREFERENCE,
	OPENINGBOOKED: BOOKED_BALANCE_PREFERENCE,
	PRCD: BOOKED_BALANCE_PREFERENCE,
	INFO: UNKNOWN_BALANCE_PREFERENCE,
	OTHR: UNKNOWN_BALANCE_PREFERENCE,
	XPCD: UNKNOWN_BALANCE_PREFERENCE,
};

function normalizeBalanceType(balanceType: string): string {
	return balanceType
		.trim()
		.toUpperCase()
		.replace(/[\s_-]+/g, '');
}

export function getBalancePreference(balanceType: string): number {
	const preference = BALANCE_PREFERENCES[normalizeBalanceType(balanceType)];
	return typeof preference === 'number' ? preference : UNKNOWN_BALANCE_PREFERENCE;
}

export function isOfKnownKind({balanceType}: Pick<BalanceCandidate, 'balanceType'>): boolean {
	return getBalancePreference(balanceType) !== UNKNOWN_BALANCE_PREFERENCE;
}

export function countsOnlyBookedPayments({balanceType}: Pick<BalanceCandidate, 'balanceType'>): boolean {
	return getBalancePreference(balanceType) === BOOKED_BALANCE_PREFERENCE;
}

const BALANCE_MOMENTS: Readonly<Record<string, 'opening' | 'closing'>> = {
	OPAV: 'opening',
	OPBD: 'opening',
	OPENINGAVAILABLE: 'opening',
	OPENINGBOOKED: 'opening',
	CLAV: 'closing',
	CLBD: 'closing',
	CLOSINGAVAILABLE: 'closing',
	CLOSINGBOOKED: 'closing',
	PRCD: 'closing',
};

export function balanceMoment(balanceType: string): 'opening' | 'closing' | 'any' {
	return BALANCE_MOMENTS[normalizeBalanceType(balanceType)] ?? 'any';
}

function compareDescending(left: string, right: string): number {
	if (left === right) return 0;
	return left > right ? -1 : 1;
}

type BalanceCandidate = {
	name?: string | null;
	balanceType: string;
	amount: string;
	currency: string;
	lastChangeDateTime?: string | Date | null;
	referenceDate?: string | null;
	lastCommittedTransaction?: string | null;
};

function getLastChange(balance: BalanceCandidate): string {
	const value = balance.lastChangeDateTime;
	return value instanceof Date ? value.toISOString() : (value ?? '');
}

function getBalanceTieBreaker(balance: BalanceCandidate): string {
	return JSON.stringify([
		balance.balanceType,
		balance.amount,
		balance.currency,
		balance.name ?? '',
		getLastChange(balance),
		balance.referenceDate ?? '',
		balance.lastCommittedTransaction ?? '',
	]);
}

export function selectPreferredBalance<T extends BalanceCandidate>(balances: T[]): T | undefined {
	return [...balances].sort((left, right) => {
		const preferenceDifference = getBalancePreference(right.balanceType) - getBalancePreference(left.balanceType);
		if (preferenceDifference !== 0) return preferenceDifference;

		const referenceDateDifference = compareDescending(left.referenceDate ?? '', right.referenceDate ?? '');
		if (referenceDateDifference !== 0) return referenceDateDifference;

		const lastChangeDifference = compareDescending(getLastChange(left), getLastChange(right));
		if (lastChangeDifference !== 0) return lastChangeDifference;

		return compareDescending(getBalanceTieBreaker(left), getBalanceTieBreaker(right));
	})[0];
}

export function normalizeBankCode(value: string): string {
	return value.trim().toUpperCase();
}

export function normalizeBankTransactionText(value: string | null | undefined): string | null {
	const normalizedValue = value?.replace(/\s+/g, ' ').trim();
	return normalizedValue || null;
}

export function truncate(value: string | null | undefined, length: number): string | null {
	return value ? value.slice(0, length) : null;
}

export function toDateOnly(value: Date | string | undefined): string | null {
	if (!value) return null;
	if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
		const date = new Date(`${value}T00:00:00.000Z`);
		return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value ? value : null;
	}

	const date = value instanceof Date ? value : new Date(value);
	return Number.isNaN(date.getTime()) ? null : date.toISOString().slice(0, 10);
}

const HOSTNAME_PATTERN = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;

export function isHostname(value: string): boolean {
	return HOSTNAME_PATTERN.test(value);
}

export const BATCH_WRITE_CHUNK_SIZE = 1000;

export function chunkArray<T>(items: readonly T[], size: number): T[][] {
	const chunks: T[][] = [];
	for (let index = 0; index < items.length; index += size) chunks.push(items.slice(index, index + size));
	return chunks;
}

export function buildPostgresValuesList(
	rows: readonly (readonly unknown[])[],
	casts: readonly string[],
): {sql: string; parameters: unknown[]} {
	const parameters: unknown[] = [];
	const sql = rows
		.map((row) => {
			const placeholders = casts.map((cast, column) => {
				parameters.push(row[column]);
				return `$${parameters.length}::${cast}`;
			});
			return `(${placeholders.join(', ')})`;
		})
		.join(', ');
	return {sql, parameters};
}

// apps/api/docs/derived-data-writes.md, "Writes": recomputes write rows sorted by id, so concurrent writers lock in one order.
export function sortInLockOrder(rows: Array<{id: string}>): void {
	rows.sort((first, second) => {
		if (first.id === second.id) return 0;
		return first.id < second.id ? -1 : 1;
	});
}
