import {crc32, deflateRawSync} from 'node:zlib';

export const EXAMPLE_IBAN = 'NL91ABNA0417164300';
export const OTHER_EXAMPLE_IBAN = 'DE89370400440532013000';
export const THIRD_EXAMPLE_IBAN = 'GB82WEST12345698765432';

export function exampleNlIban(number: number): string {
	const bban = `ABNA${String(number).padStart(10, '0')}`;
	const digits = `${bban}NL00`.replace(/[A-Z]/g, (letter) => String(letter.charCodeAt(0) - 55));
	const check = 98 - Number(BigInt(digits) % 97n);
	return `NL${String(check).padStart(2, '0')}${bban}`;
}

export function exampleAccountsStatement(numbers: number[]): Buffer {
	return Buffer.from(
		camt053(
			numbers.map((number) => ({
				iban: exampleNlIban(number),
				entries: [{amount: '1.00', indicator: 'DBIT', bookingDate: '2026-10-01', info: 'Example Shop'}],
			})),
		),
	);
}

export type CamtEntry = {
	amount: string;
	indicator?: 'CRDT' | 'DBIT';
	status?: string;
	bookingDate?: string | null;
	valueDate?: string;
	reference?: string;
	/** CAMT.053: raw `NtryDtls` content, one or more `TxDtls`; card payments carry none. */
	details?: string;
	info?: string;
	currency?: string;
};

export type CamtStatement = {
	iban?: string;
	otherId?: string;
	currency?: string;
	sequence?: string;
	opening?: string;
	closing?: string;
	openingDate?: string;
	closingDate?: string;
	servicerBic?: string | null;
	/** ABN AMRO: lists a statement's entries newest first. */
	entries: CamtEntry[];
};

/** CAMT.053: each version has its own namespace, and from 08 on, status and BIC take later shapes. */
export function camt053(statements: CamtStatement[], version = '02'): string {
	const laterStatus = Number(version) >= 8;
	return (
		`<?xml version="1.0" encoding="UTF-8"?>` +
		`<Document xmlns="urn:iso:std:iso:20022:tech:xsd:camt.053.001.${version}"><BkToCstmrStmt>` +
		`<GrpHdr><MsgId>EXAMPLE</MsgId><CreDtTm>2026-03-01T00:00:00</CreDtTm></GrpHdr>` +
		statements.map((statement) => camtStatement(statement, laterStatus)).join('') +
		`</BkToCstmrStmt></Document>`
	);
}

function camtStatement(statement: CamtStatement, laterStatus: boolean): string {
	const currency = statement.currency ?? 'EUR';
	const id = statement.otherId
		? `<Othr><Id>${statement.otherId}</Id></Othr>`
		: `<IBAN>${statement.iban ?? EXAMPLE_IBAN}</IBAN>`;
	const bic = statement.servicerBic === undefined ? 'ABNANL2A' : statement.servicerBic;
	const bicElement = laterStatus ? 'BICFI' : 'BIC';
	const servicer = bic ? `<Svcr><FinInstnId><${bicElement}>${bic}</${bicElement}></FinInstnId></Svcr>` : '';
	const balance = (type: string, amount: string, date = '2026-03-01') =>
		`<Bal><Tp><CdOrPrtry><Cd>${type}</Cd></CdOrPrtry></Tp><Amt Ccy="${currency}">${amount.replace('-', '')}</Amt>` +
		`<CdtDbtInd>${amount.startsWith('-') ? 'DBIT' : 'CRDT'}</CdtDbtInd><Dt><Dt>${date}</Dt></Dt></Bal>`;
	return (
		`<Stmt><Id>EXAMPLE-STMT</Id>` +
		(statement.sequence ? `<ElctrncSeqNb>${statement.sequence}</ElctrncSeqNb>` : '') +
		`<Acct><Id>${id}</Id><Ccy>${currency}</Ccy>${servicer}</Acct>` +
		(statement.opening ? balance('PRCD', statement.opening, statement.openingDate) : '') +
		(statement.closing ? balance('CLBD', statement.closing, statement.closingDate) : '') +
		statement.entries.map((entry) => camtEntry(entry, currency, laterStatus)).join('') +
		`</Stmt>`
	);
}

function camtEntry(entry: CamtEntry, accountCurrency: string, laterStatus: boolean): string {
	const status = entry.status ?? 'BOOK';
	return (
		`<Ntry><Amt Ccy="${entry.currency ?? accountCurrency}">${entry.amount}</Amt>` +
		`<CdtDbtInd>${entry.indicator ?? 'DBIT'}</CdtDbtInd>` +
		(laterStatus ? `<Sts><Cd>${status}</Cd></Sts>` : `<Sts>${status}</Sts>`) +
		(entry.bookingDate === null ? '' : `<BookgDt><Dt>${entry.bookingDate ?? '2026-03-02'}</Dt></BookgDt>`) +
		`<ValDt><Dt>${entry.valueDate ?? entry.bookingDate ?? '2026-03-02'}</Dt></ValDt>` +
		(entry.reference ? `<AcctSvcrRef>${entry.reference}</AcctSvcrRef>` : '') +
		`<BkTxCd><Domn><Cd>PMNT</Cd><Fmly><Cd>CCRD</Cd><SubFmlyCd>POSD</SubFmlyCd></Fmly></Domn></BkTxCd>` +
		(entry.details ? `<NtryDtls>${entry.details}</NtryDtls>` : '') +
		(entry.info ? `<AddtlNtryInf>${entry.info}</AddtlNtryInf>` : '') +
		`</Ntry>`
	);
}

type WorkbookValue = string | number | null | {number: string};

/**
 * XLSX: dates are day serials, counted from 1904 when the workbook's date1904 flag is set.
 */
export function createWorkbook(rows: WorkbookValue[][], {date1904 = false} = {}): Buffer {
	const column = (index: number) => String.fromCharCode(65 + index);
	const escape = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;');
	const sheetRows = rows.map(
		(cells, rowIndex) =>
			`<row r="${rowIndex + 1}">${cells
				.map((cell, index) => {
					const reference = `${column(index)}${rowIndex + 1}`;
					if (cell === null) return '';
					return typeof cell !== 'string'
						? `<c r="${reference}"><v>${typeof cell === 'number' ? cell : cell.number}</v></c>`
						: `<c r="${reference}" t="inlineStr"><is><t>${escape(cell)}</t></is></c>`;
				})
				.join('')}</row>`,
	);
	return createZip([
		{
			name: 'xl/workbook.xml',
			content:
				'<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
				(date1904 ? '<workbookPr date1904="1"/>' : '') +
				'<sheets><sheet name="Sheet1" sheetId="1" r:id="rId1"/></sheets></workbook>',
		},
		{
			name: 'xl/_rels/workbook.xml.rels',
			content:
				'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>',
		},
		{
			name: 'xl/worksheets/sheet1.xml',
			content: `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${sheetRows.join('')}</sheetData></worksheet>`,
		},
	]);
}

export type ZipEntry = {
	name: string;
	content: Buffer | string;
	/** ZIP: method 8 is deflate and 0 is stored. */
	method?: 0 | 8;
	declaredSize?: number;
	crc?: number;
	deflated?: Buffer;
};

export function createZip(entries: ZipEntry[]): Buffer {
	const locals: Buffer[] = [];
	const centrals: Buffer[] = [];
	let offset = 0;
	for (const entry of entries) {
		const content = Buffer.isBuffer(entry.content) ? entry.content : Buffer.from(entry.content);
		const method = entry.deflated ? 8 : (entry.method ?? 8);
		const data = entry.deflated ?? (method === 8 ? deflateRawSync(content) : content);
		const name = Buffer.from(entry.name);
		const checksum = entry.crc ?? crc32(content);
		const size = entry.declaredSize ?? content.length;

		const local = Buffer.alloc(30);
		local.writeUInt32LE(0x04034b50, 0);
		local.writeUInt16LE(20, 4);
		local.writeUInt16LE(method, 8);
		local.writeUInt32LE(checksum, 14);
		local.writeUInt32LE(data.length, 18);
		local.writeUInt32LE(size, 22);
		local.writeUInt16LE(name.length, 26);
		locals.push(local, name, data);

		const central = Buffer.alloc(46);
		central.writeUInt32LE(0x02014b50, 0);
		central.writeUInt16LE(20, 4);
		central.writeUInt16LE(20, 6);
		central.writeUInt16LE(method, 10);
		central.writeUInt32LE(checksum, 16);
		central.writeUInt32LE(data.length, 20);
		central.writeUInt32LE(size, 24);
		central.writeUInt16LE(name.length, 28);
		central.writeUInt32LE(offset, 42);
		centrals.push(central, name);

		offset += local.length + name.length + data.length;
	}
	const directory = Buffer.concat(centrals);
	const end = Buffer.alloc(22);
	end.writeUInt32LE(0x06054b50, 0);
	end.writeUInt16LE(entries.length, 8);
	end.writeUInt16LE(entries.length, 10);
	end.writeUInt32LE(directory.length, 12);
	end.writeUInt32LE(offset, 16);
	return Buffer.concat([...locals, directory, end]);
}

// OFX: the period (`DTEND`) and the day of the ledger balance (`DTASOF`) are stated apart.
export function ofx(
	iban: string,
	{payments, through, balanceOn}: {payments: readonly string[]; through?: string; balanceOn: string},
): Buffer {
	const day = (date: string) => date.replaceAll('-', '');
	const rows = payments.map(
		(date, index) =>
			`<STMTTRN><TRNTYPE>POS</TRNTYPE><DTPOSTED>${day(date)}</DTPOSTED><TRNAMT>-7.00</TRNAMT><FITID>EX-${index}</FITID><NAME>Example Shop</NAME></STMTTRN>`,
	);
	const period = through ? `<DTEND>${day(through)}</DTEND>` : '';
	return Buffer.from(
		`<?xml version="1.0" encoding="UTF-8"?><?OFX OFXHEADER="200" VERSION="220"?><OFX><BANKMSGSRSV1><STMTTRNRS><STMTRS>
<CURDEF>EUR</CURDEF><BANKACCTFROM><BANKID>000000000</BANKID><ACCTID>${iban}</ACCTID></BANKACCTFROM>
<BANKTRANLIST>${period}${rows.join('')}</BANKTRANLIST>
<LEDGERBAL><BALAMT>520.00</BALAMT><DTASOF>${day(balanceOn)}</DTASOF></LEDGERBAL>
</STMTRS></STMTTRNRS></BANKMSGSRSV1></OFX>`,
	);
}

export type Stated = {
	opens?: [day: string, amount: string];
	closes?: [day: string, amount: string];
	rows: Array<[day: string, amount: string]>;
};

export const statementOf = ({opens, closes, rows}: Stated, account: Partial<CamtStatement> = {}): CamtStatement => ({
	openingDate: opens?.[0],
	opening: opens?.[1],
	closingDate: closes?.[0],
	closing: closes?.[1],
	entries: rows.toReversed().map(([bookingDate, amount]) => ({
		bookingDate,
		amount: amount.replace('-', ''),
		indicator: amount.startsWith('-') ? 'DBIT' : 'CRDT',
		reference: `${account.iban ?? EXAMPLE_IBAN}-${bookingDate}`,
		info: 'Example Shop',
	})),
	...account,
});

export const THREE_MONTHS: readonly Stated[] = [
	{opens: ['2025-01-01', '1000.00'], closes: ['2025-01-31', '900.00'], rows: [['2025-01-20', '-100.00']]},
	{opens: ['2025-02-01', '900.00'], closes: ['2025-02-28', '1000.00'], rows: [['2025-02-10', '100.00']]},
	{opens: ['2025-03-01', '1050.00'], closes: ['2025-03-31', '1060.00'], rows: [['2025-03-10', '10.00']]},
];
