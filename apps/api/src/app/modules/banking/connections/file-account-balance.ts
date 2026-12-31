import {laterDate} from '@core/time/days';

export const FILE_ANCHOR_MAX_DAYS = 30;

const SCALE = 8;

export type StatedBalanceRow = {bookingDate: string; amount: string; balanceAfter: string};

export type FileAnchor = {
	date: string;
	amount: string;
	importedAt?: string;
	isComplete?: boolean;
	bringsMore?: boolean;
	addedSince?: string[];
};

export type StatedAnchor = {date: string; amount: string; removedAt?: string};

export function findFileAnchor(rows: readonly StatedBalanceRow[]): FileAnchor | null {
	const byDay = new Map<string, StatedBalanceRow[]>();
	for (const row of rows) {
		const day = byDay.get(row.bookingDate);
		if (day) day.push(row);
		else byDay.set(row.bookingDate, [row]);
	}
	const days = [...byDay.keys()].sort().reverse().slice(0, FILE_ANCHOR_MAX_DAYS);
	for (const date of days) {
		const closing = closingBalance(byDay.get(date)!);
		if (closing !== null) return {date, amount: formatUnits(closing)};
	}
	return null;
}

function closingBalance(rows: readonly Pick<StatedBalanceRow, 'amount' | 'balanceAfter'>[]): bigint | null {
	const left = new Map<bigint, number>();
	for (const row of rows) {
		const after = toUnits(row.balanceAfter);
		left.set(after, (left.get(after) ?? 0) + 1);
	}
	for (const row of rows) {
		const before = toUnits(row.balanceAfter) - toUnits(row.amount);
		const count = left.get(before);
		if (count === undefined) continue;
		if (count === 1) left.delete(before);
		else left.set(before, count - 1);
	}
	const [only, ...others] = [...left.entries()];
	return only && others.length === 0 && only[1] === 1 ? only[0] : null;
}

export function toUnits(value: string): bigint {
	const [, sign, whole, fraction = ''] = /^([+-]?)(\d+)(?:\.(\d*))?$/.exec(value.trim()) ?? [];
	if (whole === undefined || fraction.length > SCALE) throw new RangeError('Not a decimal at scale 8');
	const units = BigInt(whole) * 10n ** BigInt(SCALE) + BigInt(fraction.padEnd(SCALE, '0'));
	return sign === '-' ? -units : units;
}

export function sumOf(amounts: readonly string[]): string {
	return formatUnits(amounts.reduce((sum, amount) => sum + toUnits(amount), 0n));
}

export function formatUnits(units: bigint): string {
	const negative = units < 0n;
	const digits = (negative ? -units : units).toString().padStart(SCALE + 1, '0');
	return `${negative ? '-' : ''}${digits.slice(0, -SCALE)}.${digits.slice(-SCALE)}`;
}

// apps/api/docs/totals-and-reports.md, "What a removed bank leaves": of one day, a complete statement's closing balance beats a payment's running one, unless that one goes on from it; without an opening balance it needs payments the running one lacks.
export function newestFileAnchor(row: FileAnchor | null, statement: FileAnchor | null): FileAnchor | null {
	if (!row || !statement) return row ?? statement;
	if (row.date === statement.date) {
		const {addedSince = [], ...running} = row;
		const {bringsMore, ...closing} = statement;
		const isTrusted = statement.isComplete || bringsMore;
		const goesOn = toUnits(sumOf([statement.amount, ...addedSince])) === toUnits(row.amount);
		if (row.importedAt && !goesOn && !isTrusted) return running;
		return {
			...(row.importedAt && goesOn ? running : closing),
			importedAt: laterDate(row.importedAt ?? '', statement.importedAt ?? ''),
		};
	}
	return row.date > statement.date ? row : statement;
}

export type BalanceAnchor = {date: string; amount: string; source: 'file' | 'stated'};

// apps/api/docs/totals-and-reports.md, "What a removed bank leaves": of two balances of one day, a file imported after the removal decides, and an amount entered by hand stays.
export function newerBalanceAnchor(file: FileAnchor | null, stated: StatedAnchor | null): BalanceAnchor | null {
	if (file && (!stated || file.date > stated.date || (file.date === stated.date && isImportedAfter(file, stated))))
		return {date: file.date, amount: file.amount, source: 'file'};
	return stated && {date: stated.date, amount: stated.amount, source: 'stated'};
}

function isImportedAfter({importedAt}: FileAnchor, {removedAt}: StatedAnchor): boolean {
	return Boolean(removedAt && importedAt && importedAt > removedAt);
}
