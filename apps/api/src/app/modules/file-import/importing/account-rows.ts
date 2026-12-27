import type {DateRange} from '@wisp/contracts';

import {addDays} from '@core/time/days';
import {BankIdentity, bicBankIdentity, namedBank} from '@modules/banking/bank-identity';
import {withoutGaps} from '@modules/banking/reports/date-ranges';

import {FORMAT_BANKS, NormalizedRow, NormalizedStatement, StatementFormat} from '../parsers/parse-result';
import {CSV_LAYOUTS} from '../parsers/tables/csv-layouts';
import {ClosingBalance, RepeatedRows, StatementGap, joinStatements, sum} from './statement-chain';

export type BankEvidence = {identity: BankIdentity; name: string | null; file: number};

export type AccountRows = {
	identifier: string;
	iban: string | null;
	bank: string | null;
	learnedBank: string | null;
	bankEvidence: BankEvidence[];
	currency: string;
	byFormat: {
		format: StatementFormat;
		layout: string | null;
		learned: boolean;
		rows: NormalizedRow[];
		newestFirst: NormalizedRow[];
		byStatement: NormalizedRow[][];
	}[];
	repeated: RepeatedRows;
	gaps: StatementGap[];
	closingBalances: ClosingBalance[];
	fileDays: DateRange[];
};

// apps/api/docs/file-import.md, "Matching": each format's rows meet the rows earlier formats added, so a payment
// exported twice imports once.
const FORMAT_MATCH_ORDER: Record<StatementFormat, number> = {
	camt053: 0,
	mt940: 1,
	abnAmroTxt: 2,
	revolutCsv: 3,
	revolutXlsx: 4,
	csv: 5,
	ofx: 6,
};

function accountIdentifier(statement: NormalizedStatement): [kind: 'iban' | 'other' | 'bank', identifier: string] {
	if (statement.accountIban) return ['iban', statement.accountIban];
	if (statement.accountOtherId) return ['other', statement.accountOtherId];
	return ['bank', statement.bank as string];
}

export function groupByAccount(
	statements: readonly NormalizedStatement[],
	learnedBanks: ReadonlyMap<string, string>,
	evidenceFiles: ReadonlyMap<NormalizedStatement, number>,
): AccountRows[] {
	const ordered = [...statements].sort(compareStatements);
	const groups = new Map<
		string,
		Omit<AccountRows, 'byFormat' | 'repeated' | 'gaps' | 'closingBalances' | 'fileDays'> & {
			parts: {
				format: StatementFormat;
				layout: string | null;
				learned: boolean;
				statements: NormalizedStatement[];
			}[];
		}
	>();
	for (const statement of ordered) {
		const [kind, identifier] = accountIdentifier(statement);
		const key = JSON.stringify([kind, identifier, statement.accountCurrency]);
		const group = groups.get(key) ?? {
			identifier,
			iban: statement.accountIban,
			bank: statement.accountIban || statement.accountOtherId ? null : statement.bank,
			learnedBank: null,
			bankEvidence: [],
			currency: statement.accountCurrency,
			parts: [],
		};
		const evidence = statementBankEvidence(statement, learnedBanks);
		if (evidence && !group.bankEvidence.some((known) => known.identity === evidence.identity)) {
			group.bankEvidence.push({...evidence, file: evidenceFiles.get(statement)!});
		}
		const learnedBank = (statement.layout && learnedBanks.get(statement.layout)) ?? null;
		if (statement.accountIban) group.learnedBank ??= learnedBank;
		const part = group.parts.find(({format, layout}) => format === statement.format && layout === statement.layout);
		if (part) part.statements.push(statement);
		else {
			group.parts.push({
				format: statement.format,
				layout: statement.layout,
				learned: learnedBank !== null,
				statements: [statement],
			});
		}
		groups.set(key, group);
	}
	return [...groups.values()].map(({parts, ...account}) => {
		parts.sort(
			(left, right) =>
				FORMAT_MATCH_ORDER[left.format] - FORMAT_MATCH_ORDER[right.format] ||
				(left.layout ?? '').localeCompare(right.layout ?? ''),
		);
		const joined = parts.map(({statements: partStatements}) => joinStatements(partStatements));
		return {
			...account,
			byFormat: parts.map(({format, layout, learned}, index) => ({
				format,
				layout,
				learned,
				rows: joined[index].rows,
				newestFirst: joined[index].newestFirst,
				byStatement: parts[index].statements.map((statement) => statement.rows),
			})),
			repeated: {
				reference: sum(joined.map(({repeated}) => repeated.reference)),
				balance: sum(joined.map(({repeated}) => repeated.balance)),
				date: sum(joined.map(({repeated}) => repeated.date)),
			},
			gaps: joined.flatMap(({gaps}) => gaps),
			// apps/api/docs/file-import.md, "Balances": of two closing balances on one day, the last one stored is the account's.
			closingBalances: [...joined].reverse().flatMap(({closingBalances}) => closingBalances),
			fileDays: parts.flatMap(({statements: partStatements}, index) =>
				daysOfFiles(partStatements, joined[index].gaps, evidenceFiles),
			),
		};
	});
}

// apps/api/docs/file-import.md, "Final days and writing": each file covers its own first to last day, without the days its statements leave out.
function daysOfFiles(
	statements: readonly NormalizedStatement[],
	gaps: readonly StatementGap[],
	files: ReadonlyMap<NormalizedStatement, number>,
): DateRange[] {
	const leftOut = gaps.map(({from, to}) => ({from: addDays(from, 1), to: addDays(to, -1)}));
	return [...new Set(statements.map((statement) => files.get(statement)))].flatMap((file) => {
		const own = statements.filter((statement) => files.get(statement) === file);
		const days = own
			.flatMap(({rows, openingBalance, closingBalance}) => [
				...rows.map(({bookingDate}) => bookingDate),
				openingBalance?.date,
				closingBalance?.date,
			])
			.filter((day) => day != null)
			.sort();
		const [from] = days;
		if (!from) return [];
		return withoutGaps([{from, to: days.at(-1)!}], own.some(({closingBalance}) => closingBalance) ? leftOut : []);
	});
}

function compareStatements(left: NormalizedStatement, right: NormalizedStatement): number {
	const leftSequence = sequenceOf(left);
	const rightSequence = sequenceOf(right);
	if (leftSequence !== rightSequence) {
		if (leftSequence === null) return 1;
		if (rightSequence === null) return -1;
		return leftSequence < rightSequence ? -1 : 1;
	}
	return firstBookingDate(left).localeCompare(firstBookingDate(right));
}

function sequenceOf(statement: NormalizedStatement): bigint | null {
	return statement.sequenceNumber && /^\d+$/.test(statement.sequenceNumber) ? BigInt(statement.sequenceNumber) : null;
}

function firstBookingDate(statement: NormalizedStatement): string {
	return statement.rows.find(({bookingDate}) => bookingDate)?.bookingDate ?? '9999-12-31';
}

function statementBankEvidence(
	{format, layout, servicerBic}: NormalizedStatement,
	learnedBanks: ReadonlyMap<string, string>,
): {identity: BankIdentity; name: string | null} | null {
	const bank = formatBank(format, layout, learnedBanks);
	if (bank) {
		const {bankIdentity, bankName} = namedBank(bank);
		return {identity: bankIdentity, name: bankName};
	}
	return servicerBic ? {identity: bicBankIdentity(servicerBic), name: null} : null;
}

export function formatBank(
	format: StatementFormat,
	layout: string | null,
	learnedBanks: ReadonlyMap<string, string>,
): string | undefined {
	return (
		FORMAT_BANKS[format] ??
		(layout ? (CSV_LAYOUTS.find(({id}) => id === layout)?.bank ?? learnedBanks.get(layout)) : undefined)
	);
}
