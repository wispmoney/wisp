import {Balance, Field, ReadText, Row, RowTexts, Statement, StatementFile, decodeText} from '../statement-file';
import {Element, childrenAt, leavesOf, markupText, readMarkup} from './markup';

const DATE = {format: 'YYYY-MM-DD'};
const CODES = new Set([
	'BIC',
	'BICFI',
	'Ccy',
	'Cd',
	'CdtDbtInd',
	'Ctry',
	'ElctrncSeqNb',
	'Issr',
	'LastPgInd',
	'NbOfTxs',
	'PgNb',
	'RvslInd',
	'Sts',
	'SubFmlyCd',
]);

export function readCamt053(bytes: Buffer): StatementFile {
	const {text, encode} = decodeText(bytes);
	const {root, fields} = readMarkup(text, CODES);
	const codeOf = (element: Element, ...path: string[]) => {
		const [{start, end}] = childrenAt(element, ...path)[0].leaf!.pieces;
		return text.slice(start, end);
	};
	for (const name of ['Dt', 'DtTm', 'CreDtTm', 'FrDtTm', 'ToDtTm']) {
		for (const field of leavesOf(root, name)) {
			const [{start, end}] = field.pieces;
			const dateEnd = start + DATE.format.length;
			Object.assign(field, {role: 'date', date: DATE, pieces: [{start, end: dateEnd}]});
			const time = /^T(\d\d:\d\d:\d\d)/.exec(text.slice(dateEnd, end));
			if (time) fields.push({pieces: [{start: dateEnd + 1, end: dateEnd + time[0].length}], role: 'text'});
		}
	}
	for (const name of ['Amt', 'TtlAmt']) for (const field of leavesOf(root, name)) field.role = 'money';
	for (const field of leavesOf(root, 'Nm')) field.role = 'name';
	for (const field of leavesOf(root, 'IBAN')) field.role = 'account';

	let row = 0;
	const statements = [
		...childrenAt(root, 'Document', 'BkToCstmrStmt', 'Stmt'),
		...childrenAt(root, 'Document', 'BkToCstmrAcctRpt', 'Rpt'),
	].map((statement): Statement => {
		const [account] = childrenAt(statement, 'Acct', 'Id');
		const [holder] = [...childrenAt(account, 'IBAN'), ...childrenAt(account, 'Othr', 'Id')];
		holder.leaf!.role = 'account';
		const balances = childrenAt(statement, 'Bal').map((element) => ({
			type: codeOf(element, 'Tp', 'CdOrPrtry', 'Cd'),
			balance: balanceIn(element),
		}));
		const named = (types: string[]) => balances.find(({type}) => types.includes(type));
		const [opening, closing] = [named(['OPBD', 'PRCD']), named(['CLBD'])];
		const entries = childrenAt(statement, 'Ntry').map((entry) => {
			for (const field of leavesOf(entry)) field.row = row;
			row++;
			return {status: codeOf(entry, 'Sts'), row: entryRow(entry, codeOf(entry, 'CdtDbtInd') === 'DBIT')};
		});
		if (entries.some(({status}) => status !== 'BOOK')) throw new Error('Pending entries are not handled yet');
		fields.push(...balances.map(({balance}) => balance.mark!.field));
		return {
			currency: codeOf(statement, 'Acct', 'Ccy'),
			account: (read) => read(holder.leaf),
			opening: opening?.balance,
			closing: closing?.balance,
			otherBalances: balances
				.filter((balance) => balance !== opening && balance !== closing)
				.map(({balance}) => balance),
			rows: entries.map((entry) => entry.row),
		};
	});
	return {text, encode, ...markupText, decimal: '.', fields, statements};
}

function balanceIn(element: Element): Balance {
	const [mark] = childrenAt(element, 'CdtDbtInd');
	return {
		amount: childrenAt(element, 'Amt')[0].leaf!,
		mark: {field: {...mark.leaf!, role: 'mark'}, credit: 'CRDT', debit: 'DBIT'},
		date: leavesOf(childrenAt(element, 'Dt')[0])[0],
	};
}

function entryRow(entry: Element, debit: boolean): Row {
	const batches = childrenAt(entry, 'NtryDtls', 'Btch', 'TtlAmt').map(({leaf}) => leaf!);
	const details = childrenAt(entry, 'NtryDtls', 'TxDtls');
	return {
		amount: childrenAt(entry, 'Amt')[0].leaf!,
		debit,
		copies: batches,
		parts: details.map((detail) => leavesOf(detail, 'Amt')).filter((amounts) => amounts.length > 0),
		bookingDate: childrenAt(entry, 'BookgDt', 'Dt')[0]?.leaf,
		valueDate: childrenAt(entry, 'ValDt', 'Dt')[0]?.leaf,
		texts: (read) => entryTexts(entry, details, debit, read),
	};
}

function entryTexts(entry: Element, details: Element[], debit: boolean, read: ReadText): RowTexts {
	const [party, account, ultimate] = debit ? ['Cdtr', 'CdtrAcct', 'UltmtCdtr'] : ['Dbtr', 'DbtrAcct', 'UltmtDbtr'];
	const texts = (from: Element, ...path: string[]) =>
		childrenAt(from, ...path).flatMap(({leaf}: {leaf?: Field}) => read(leaf) ?? []);
	const inAll = (...paths: string[][]) => {
		const [first, ...others] = details.map((detail) =>
			paths.map((path) => texts(detail, 'RltdPties', ...path)[0] ?? null),
		);
		return first && others.every((other) => other.join('\n') === first.join('\n')) ? first : [];
	};
	const [name, iban] = inAll([party, 'Nm'], [account, 'Id', 'IBAN']);
	const [behind] = inAll([ultimate, 'Nm']);
	const counterpartyName = name ?? behind ?? null;
	const information = [...texts(entry, 'AddtlNtryInf'), ...(behind && behind !== counterpartyName ? [behind] : [])];
	const remittance = details.flatMap((detail) => [
		...texts(detail, 'RmtInf', 'Ustrd'),
		...texts(detail, 'RmtInf', 'Strd', 'AddtlRmtInf'),
		...texts(detail, 'RmtInf', 'Strd', 'CdtrRefInf', 'Ref'),
	]);
	return {
		counterpartyName,
		counterpartyIban: iban ?? null,
		remittanceInformation: remittance.join(' ') || null,
		description: information.join(' ') || null,
	};
}
