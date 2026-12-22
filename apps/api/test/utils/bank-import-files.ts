import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';

import {CamtEntry, CamtStatement, EXAMPLE_IBAN, OTHER_EXAMPLE_IBAN, camt053} from '../fixtures/statement-file.fixture';

export const statementFile = (name: string) => readFileSync(join(__dirname, '../fixtures/file-import', name));

export const ARCHIVE = statementFile('camt053-synthetic.zip');
export const STATEMENT_FILES = ['020326', '030326', '040326'].map((day) =>
	statementFile(`0417164300_99999999_${day}000000.xml`),
);
export const CAMT_FILES = [...STATEMENT_FILES, statementFile('0417164300_99999999_050326000000.xml')];
export const MT940_FILE = statementFile('MT940260305120000.STA');
export const TXT_FILE = statementFile('TXT260305120000.TAB');
export const REVOLUT_CSV = statementFile('account-statement_2026-03-01_2026-03-05_en-gb_a0b1c2.csv');
export const REVOLUT_XLSX = statementFile('account-statement_2026-03-01_2026-03-05_en-gb_a0b1c2.xlsx');
export const RABOBANK_CSV = statementFile('rabobank-synthetic.csv');
export const OFX_FILE = statementFile('ofx-sgml-synthetic.ofx');
export const ING_CSV = statementFile('ing-synthetic.csv');
export const CROSS_NUMBERING_CAMT = statementFile('cross-numbering-camt-synthetic.xml');
export const CROSS_NUMBERING_MT940 = statementFile('cross-numbering-mt940-synthetic.sta');
export const NONREF_CAMT = statementFile('nonref-camt-synthetic.xml');
export const TYPE_CODE_MT940 = statementFile('type-code-reference-mt940-synthetic.sta');
export const BANK_CODE_OFX = statementFile('bank-code-account-ofx-synthetic.ofx');
export const BANK_CODE_OTHER_ROWS_OFX = statementFile('bank-code-account-other-rows-ofx-synthetic.ofx');
export const BLZ_MT940 = statementFile('blz-account-mt940-synthetic.sta');

// Enable Banking: hashes an IBAN account's identification in this shape.
export const EXAMPLE_IBAN_HASH = [
	Buffer.from(
		JSON.stringify([
			['account', 'account_id', 'iban'],
			['account', 'currency'],
		]),
	).toString('base64url'),
	createHash('sha256').update(`[\n"${EXAMPLE_IBAN}",\n"EUR"\n]`).digest('base64url'),
].join('.');

export const OTHER_STATEMENT = Buffer.from(
	camt053([
		{
			iban: OTHER_EXAMPLE_IBAN,
			sequence: '1',
			entries: [
				{amount: '20.00', reference: 'OTHER-1', bookingDate: '2026-03-05', info: 'Example Cafe'},
				{
					amount: '75.00',
					indicator: 'CRDT',
					reference: 'OTHER-2',
					bookingDate: '2026-03-06',
					info: 'Example refund',
				},
			],
		},
	]),
);

const archiveRow = (
	bookingDate: string,
	valueDate: string,
	amount: string,
	entryReference: string,
	balanceAfterAmount: string,
) => ({bookingDate, valueDate, amount, entryReference, balanceAfterAmount});
// ABN AMRO: its statements list rows newest first.
export const ARCHIVE_ROWS = [
	archiveRow('2026-03-02', '2026-03-01', '-12.50000000', '6061000000000001', '987.50000000'),
	archiveRow('2026-03-02', '2026-03-02', '-850.00000000', '6061000000000002', '137.50000000'),
	archiveRow('2026-03-02', '2026-03-02', '2500.00000000', '6061000000000003', '2637.50000000'),
	archiveRow('2026-03-04', '2026-03-03', '-12.50000000', '6063000000000001', '2625.00000000'),
	archiveRow('2026-03-04', '2026-03-03', '-12.50000000', '6063000000000002', '2612.50000000'),
	archiveRow('2026-03-04', '2026-03-04', '-39.99000000', '6063000000000003', '2572.51000000'),
	archiveRow('2026-03-04', '2026-03-04', '-1.95000000', '6063000000000004', '2570.56000000'),
];
export const MARCH_ROWS = [
	...ARCHIVE_ROWS,
	archiveRow('2026-03-05', '2026-03-05', '-24.95000000', '6064000000000001', '2545.61000000'),
];

export function exampleStatement(
	entries: Array<{amount: string; bookingDate: string | null; valueDate?: string; reference?: string}>,
	balances: Pick<CamtStatement, 'opening' | 'closing' | 'openingDate' | 'closingDate' | 'servicerBic'> | null = null,
): Buffer {
	return Buffer.from(
		camt053([
			{
				sequence: '1',
				...balances,
				entries: entries.map(({amount, ...entry}) => ({
					...entry,
					amount: amount.replace('-', ''),
					indicator: amount.startsWith('-') ? 'DBIT' : 'CRDT',
					info: 'Example Shop',
				})),
			},
		]),
	);
}

export function ofOtherAccount(entries: Array<{amount: string; bookingDate: string}>): CamtStatement {
	return {
		iban: OTHER_EXAMPLE_IBAN,
		sequence: '1',
		entries: entries.map(({amount, bookingDate}) => ({
			amount: amount.replace('-', ''),
			bookingDate,
			info: 'Example Shop',
		})),
	};
}

export function localAccountStatement(
	servicerBic: string | null,
	entries: CamtEntry[],
	balances: Pick<CamtStatement, 'opening' | 'closing'> = {},
) {
	return Buffer.from(camt053([{otherId: '001234', servicerBic, ...balances, entries}]));
}

export function debit(amount: string, bookingDate: string, info: string): CamtEntry {
	return {amount, indicator: 'DBIT', bookingDate, info};
}

export const REVOLUT_HEADER = 'Type,Product,Started Date,Completed Date,Description,Amount,Fee,Currency,State,Balance';

export type RevolutRow = readonly [day: string, amount: string, currency: string];

export function revolutStatement(rows: readonly RevolutRow[]): Buffer {
	const cents = new Map<string, number>();
	const lines = rows.map(([day, amount, currency], index) => {
		const balance = (cents.get(currency) ?? 100_000) + Math.round(Number(amount) * 100);
		cents.set(currency, balance);
		return `Card Payment,Current,${day} 10:00:00,${day} 12:00:00,Example Shop ${index + 1},${amount},0,${currency},COMPLETED,${(balance / 100).toFixed(2)}`;
	});
	return Buffer.from([REVOLUT_HEADER, ...lines, ''].join('\r\n'));
}
