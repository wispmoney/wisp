import {BANK_IMPORT_CURRENCIES} from '@wisp/contracts';

import {MaskedTable} from '../parsers/tables/table-mask';
import {TableSample} from '../parsers/tables/table-sample';
import {ISO_CURRENCY_CODES} from '../parsers/values/currency-codes';
import {LayoutAnswer} from './mapper/layout-mapper.contract';

export const IMPORT_CURRENCY_CODES: ReadonlySet<string> = new Set([...ISO_CURRENCY_CODES, ...BANK_IMPORT_CURRENCIES]);

const PROPOSED_LAYOUT_ID = 'proposed';
const PROPOSED_BANK = 'Proposed';

/** IBAN: two letters, two digits and 11 to 30 letters or digits, compact or in blocks of four. */
const MASKED_IBAN = /^[Aa]{2}99[Aa9]{11,30}$/;
const MASKED_IBAN_IN_TEXT = /(?<![Aa9])[Aa]{2}99(?:(?: [Aa9]{4}){2,7}(?: [Aa9]{1,4})?|[Aa9]{11,30})(?![Aa9])/;
const MASKED_ACCOUNT_NUMBER = /^9+$/;
const MASKED_BIC_AND_IBAN = /^[A9]{8}(?:[A9]{3})? [Aa]{2}99[Aa9]{11,30}$/;
const MASKED_DATE_WITHOUT_YEAR = /^9{1,2}[./-]9{1,2}\.?$/;

function withReadableAccounts(answer: LayoutAnswer, sample: TableSample): LayoutAnswer {
	const holds = (columns: number | {moneyIn: number; moneyOut: number}, fits: (shape: string) => boolean) =>
		(typeof columns === 'number' ? [columns] : [columns.moneyIn, columns.moneyOut]).every((column) =>
			(sample.masked.columns[column]?.shapes ?? []).every((shape) => shape === '' || fits(shape)),
		);
	const iban = (shape: string) => MASKED_IBAN.test(shape.replace(/ /g, ''));
	const {account, counterpartyAccount, balance} = answer;
	const accountReadable =
		account === null ||
		('column' in account
			? holds(account.column, iban)
			: !!sample.masked.linesAbove
					.find(({line}) => line === account.line)
					?.cells.some((cell) => MASKED_IBAN_IN_TEXT.test(cell)));
	const counterpartyReadable =
		counterpartyAccount === null ||
		holds(
			counterpartyAccount,
			(shape) =>
				iban(shape) || MASKED_ACCOUNT_NUMBER.test(shape.replace(/ /g, '')) || MASKED_BIC_AND_IBAN.test(shape),
		);
	return {
		...answer,
		account: accountReadable ? account : null,
		counterpartyAccount: counterpartyReadable ? counterpartyAccount : null,
		balance: balance && sample.masked.columns[balance.column]?.sameValue ? null : balance,
	};
}

const SINGLE_CURRENCY_SYMBOLS: ReadonlyMap<string, string> = new Map([
	['€', 'EUR'],
	['£', 'GBP'],
	['zł', 'PLN'],
	['Kč', 'CZK'],
	['Ft', 'HUF'],
	['₹', 'INR'],
	['₺', 'TRY'],
	['₽', 'RUB'],
	['₴', 'UAH'],
	['₪', 'ILS'],
	['₦', 'NGN'],
	['₫', 'VND'],
	['฿', 'THB'],
	['₸', 'KZT'],
	['₾', 'GEL'],
	['₼', 'AZN'],
]);

function currencyShown(code: string, masked: MaskedTable): boolean {
	const sent = [
		...(masked.header ?? []),
		...masked.linesAbove.flatMap(({cells}) => cells),
		...masked.rows.flat(),
		...masked.linesBelow.flat(),
		...masked.columns.flatMap(({shapes}) => shapes),
	];
	const tokens = [
		code,
		...[...SINGLE_CURRENCY_SYMBOLS].filter(([, symbolCode]) => symbolCode === code).map(([symbol]) => symbol),
	];
	return tokens.some((token) => {
		const word = new RegExp(`(?<!\\p{L})${token}(?!\\p{L})`, 'u');
		return sent.some((cell) => word.test(cell));
	});
}

export function buildLayout(
	proposed: LayoutAnswer,
	sample: TableSample,
	defaultCurrency: string,
): {layout: unknown; currencyNeeded: boolean} | null {
	const {shape} = sample;
	const answer = withReadableAccounts(proposed, sample);
	if (answer.currency && 'code' in answer.currency && !IMPORT_CURRENCY_CODES.has(answer.currency.code)) return null;
	if (answer.currency && 'code' in answer.currency && !currencyShown(answer.currency.code, sample.masked)) {
		answer.currency = null;
	}
	const datesWithoutYear = sample.masked.columns[answer.bookingDate]?.shapes.some((dateShape) =>
		MASKED_DATE_WITHOUT_YEAR.test(dateShape),
	);
	const dates =
		datesWithoutYear && answer.transactionDate !== null
			? {bookingDate: answer.transactionDate, yearlessSettlementDate: answer.bookingDate}
			: {
					bookingDate: answer.bookingDate,
					...(answer.transactionDate === null ? {} : {transactionDate: answer.transactionDate}),
				};
	return {
		currencyNeeded: answer.currency === null,
		layout: {
			id: PROPOSED_LAYOUT_ID,
			bank: PROPOSED_BANK,
			recognize: sample.header ? {header: sample.header} : {columnCount: sample.columnCount},
			...(shape.source === 'xlsx'
				? {source: 'xlsx'}
				: {delimiter: shape.delimiter, quote: shape.quote, encoding: shape.encoding}),
			...(sample.skipBefore > 0 ? {skipBefore: sample.skipBefore} : {}),
			...(sample.skipAfter > 0 ? {skipAfter: sample.skipAfter} : {}),
			...(sample.endsWithLineBreak === null ? {} : {endsWithLineBreak: sample.endsWithLineBreak}),
			decimalMark: answer.decimalMark,
			amountStyle: {thousandsSeparator: answer.thousandsSeparator},
			dateFormat: answer.dateFormat,
			...(answer.account && 'column' in answer.account ? {accountIban: answer.account.column} : {}),
			...(answer.account && 'line' in answer.account ? {accountIbanLine: answer.account.line} : {}),
			...(!answer.account && proposed.account && 'column' in proposed.account
				? {oneAccountColumn: proposed.account.column}
				: {}),
			currency: layoutCurrency(answer.currency, defaultCurrency),
			...dates,
			...(answer.valueDate === null ? {} : {valueDate: answer.valueDate}),
			amount: layoutAmount(answer.amount),
			...(answer.balance ? {balance: answer.balance} : {}),
			...(answer.counterpartyName === null ? {} : {counterpartyName: answer.counterpartyName}),
			...(answer.counterpartyAccount === null ? {} : {counterpartyIban: answer.counterpartyAccount}),
			...(answer.pending === null ? {} : {pendingColumn: answer.pending}),
			description: answer.description,
			...(sample.textSpills &&
			answer.amount.kind !== 'debitCredit' &&
			answer.description.includes(sample.columnCount - 1)
				? {textSpills: true}
				: {}),
			...(sample.continuationColumn === null ? {} : {continuationColumn: sample.continuationColumn}),
		},
	};
}

function layoutCurrency(currency: LayoutAnswer['currency'], defaultCurrency: string) {
	if (currency === null) return {fixed: defaultCurrency};
	if ('code' in currency) return {fixed: currency.code};
	return {column: currency.column};
}

function layoutAmount(amount: LayoutAnswer['amount']) {
	if (amount.kind === 'signed' || amount.kind === 'positiveOut') return amount;
	if (amount.kind === 'direction') {
		return {
			kind: 'direction',
			column: amount.column,
			directionColumn: amount.directionColumn,
			debit: amount.moneyOut,
			credit: amount.moneyIn,
		};
	}
	return {kind: 'debitCredit', debitColumn: amount.moneyOutColumn, creditColumn: amount.moneyInColumn};
}
