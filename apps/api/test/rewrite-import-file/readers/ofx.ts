import {Balance, Field, Row, Statement, StatementFile, decodeText} from '../statement-file';
import {Element, childrenAt, leavesOf, markupText, readMarkup} from './markup';

const DATE = {format: 'YYYYMMDD'};
const WHOLE_DATE = /^\d{8}(?:\d{6}[^<\s]*)?\s*</;
const DATES = ['DTSERVER', 'DTPROFUP', 'DTACCTUP', 'DTSTART', 'DTEND', 'DTPOSTED', 'DTASOF', 'DTUSER', 'DTAVAIL'];
const CODES = new Set(['ACCTTYPE', 'CODE', 'CURDEF', 'LANGUAGE', 'SEVERITY', 'TRNTYPE']);

export function readOfx(bytes: Buffer): StatementFile {
	const {text, encode} = decodeText(bytes);
	const {root, fields} = readMarkup(text, CODES);
	const writtenIn = (field: Field) => text.slice(field.pieces[0].start, field.pieces[0].end);
	for (const field of DATES.flatMap((name) => leavesOf(root, name))) {
		const [{start}] = field.pieces;
		Object.assign(field, {role: 'date', date: DATE, pieces: [{start, end: start + DATE.format.length}]});
	}
	const amounts = ['TRNAMT', 'BALAMT'].flatMap((name) => leavesOf(root, name));
	for (const field of amounts) field.role = 'money';
	for (const field of ['FITID', 'CHECKNUM'].flatMap((name) => leavesOf(root, name))) field.isCode = true;
	for (const field of leavesOf(root, 'NAME')) field.role = 'name';
	for (const field of leavesOf(root, 'ACCTID')) field.role = 'account';

	let rowCount = 0;
	const statements = [
		...childrenAt(root, 'OFX', 'BANKMSGSRSV1', 'STMTTRNRS', 'STMTRS'),
		...childrenAt(root, 'OFX', 'CREDITCARDMSGSRSV1', 'CCSTMTTRNRS', 'CCSTMTRS'),
	].map((statement): Statement => {
		const rows = childrenAt(statement, 'BANKTRANLIST', 'STMTTRN').map((transaction) =>
			transactionRow(transaction, rowCount++, text),
		);
		const holder = [...childrenAt(statement, 'BANKACCTFROM'), ...childrenAt(statement, 'CCACCTFROM')];
		const account = ['BANKID', 'BRANCHID', 'ACCTID'].flatMap((name) => childrenAt(holder[0], name));
		const [ledger] = childrenAt(statement, 'LEDGERBAL').map(balanceIn);
		const coversRows = ledger && rows.every(({bookingDate}) => writtenIn(bookingDate!) <= writtenIn(ledger.date!));
		return {
			currency: writtenIn(childrenAt(statement, 'CURDEF')[0].leaf!),
			account: (read) => account.map(({leaf}) => read(leaf)).join(' '),
			closing: coversRows ? ledger : undefined,
			otherBalances: [
				...(ledger && !coversRows ? [ledger] : []),
				...childrenAt(statement, 'AVAILBAL').map(balanceIn),
			],
			rows,
		};
	});
	return {
		text,
		encode,
		...markupText,
		decimal: amounts.some((field) => writtenIn(field).includes(',')) ? ',' : '.',
		fields,
		statements,
	};
}

function balanceIn(element: Element): Balance {
	return {amount: childrenAt(element, 'BALAMT')[0].leaf!, date: childrenAt(element, 'DTASOF')[0].leaf};
}

function transactionRow(transaction: Element, row: number, text: string): Row {
	for (const field of leavesOf(transaction)) field.row = row;
	const leaf = (name: string) => childrenAt(transaction, name)[0]?.leaf;
	const madeOn = leaf('DTUSER');
	const isWholeDate = madeOn && WHOLE_DATE.test(text.slice(madeOn.pieces[0].start));
	return {
		amount: leaf('TRNAMT')!,
		copies: [],
		parts: [],
		bookingDate: leaf('DTPOSTED'),
		transactionDate: isWholeDate ? madeOn : undefined,
		texts: (read) => ({
			counterpartyName: read(leaf('NAME')),
			counterpartyIban: null,
			remittanceInformation: read(leaf('MEMO')),
			description: null,
		}),
	};
}
