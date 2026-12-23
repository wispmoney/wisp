import {NormalizedRow, NormalizedStatement, ParseRefusal} from '../parse-result';
import {CURRENCY_CODE} from '../values/currency-codes';
import {checkedDate} from '../values/dates';
import {amountScale, formatUnits, parseDecimal} from '../values/decimal';
import {runningBalanceHolds} from '../values/statement-balance';
import {abnAmroDescriptionFields, abnAmroIban} from './abn-amro';

const COLUMNS = 8;
const AMOUNT = /^[+-]?\d{1,15},\d{2}$/;

/** ABN AMRO: every TXT line is 8 tab-separated columns: an account number, then a currency and a `YYYYMMDD` date. */
export function looksLikeAbnAmroTxt(bytes: Uint8Array): boolean {
	const lines = linesOf(bytes);
	return (
		lines.length > 0 &&
		lines.every((line) => {
			const columns = line.split('\t');
			return columns.length === COLUMNS && /^\d+$/.test(columns[0]) && /^\d{8}$/.test(columns[2]);
		})
	);
}

/**
 * ABN AMRO: the TXT export is latin-1, tab-separated, without a header and oldest first: account number, currency,
 * date, balance before, balance after, date again, amount, description.
 */
export function parseAbnAmroTxt(bytes: Uint8Array): NormalizedStatement[] {
	const statements = new Map<string, NormalizedStatement>();
	const lastBalances = new Map<string, bigint>();
	for (const line of linesOf(bytes)) {
		const [account, currency, bookingDay, before, after, valueDay, amount, text] = line.split('\t');
		const iban = abnAmroIban(account);
		const [balanceBefore, balanceAfter, change] = [before, after, amount].map((value) =>
			AMOUNT.test(value) ? parseDecimal(value, ',') : null,
		);
		if (!iban || !CURRENCY_CODE.test(currency) || !balanceBefore || !balanceAfter || !change) {
			throw new ParseRefusal('parse_failed');
		}
		const key = JSON.stringify([iban, currency]);
		const balances = [
			{units: 0n, balance: balanceBefore.units},
			{units: change.units, balance: balanceAfter.units},
		];
		if (!runningBalanceHolds(balances, lastBalances.get(key))) throw new ParseRefusal('parse_failed');
		lastBalances.set(key, balanceAfter.units);

		const statement: NormalizedStatement = statements.get(key) ?? {
			format: 'abnAmroTxt',
			layout: null,
			accountIban: iban,
			accountOtherId: null,
			bank: null,
			servicerBic: null,
			accountCurrency: currency,
			sequenceNumber: null,
			entriesSkipped: 0,
			openingBalance: null,
			closingBalance: null,
			rows: [],
		};
		statements.set(key, statement);
		const description = text.trimEnd();
		const fields = abnAmroDescriptionFields(description);
		const row: NormalizedRow = {
			bookingDate: compactDate(bookingDay),
			valueDate: compactDate(valueDay),
			transactionDate: null,
			amount: formatUnits(change.units, amountScale(change)),
			creditDebitIndicator: change.units < 0n ? 'DBIT' : 'CRDT',
			currency,
			balanceAfter: formatUnits(balanceAfter.units, amountScale(balanceAfter)),
			bankReference: null,
			counterpartyName: fields.counterpartyName,
			counterpartyIban: fields.counterpartyIban,
			remittanceInformation: fields.remittanceInformation,
			description: description || null,
			bankTransactionCode: null,
			bankTransactionSubCode: null,
			referenceNumber: fields.referenceNumber,
		};
		statement.rows.push(row);
	}
	return [...statements.values()];
}

function linesOf(bytes: Uint8Array): string[] {
	return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength)
		.toString('latin1')
		.split(/\r?\n/)
		.filter((line) => line.length > 0);
}

function compactDate(value: string): string {
	return checkedDate(/^\d{8}$/.test(value) ? `${value.slice(0, 4)}-${value.slice(4, 6)}-${value.slice(6, 8)}` : '');
}
