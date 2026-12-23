import {isValidIban} from '@modules/banking/own-transfer/iban';
import {readCsv} from '@modules/file-import/parsers/containers/csv';
import {readZipEntries} from '@modules/file-import/parsers/containers/zip-reader';
import {parseFile} from '@modules/file-import/parsers/parse-file';

import {createZip} from '../fixtures/statement-file.fixture';
import {AWKWARD_WORDS, NAME_WORDS} from './name-words';
import {rewriteImportFile} from './rewrite-import-file';
import {rewriteRules} from './rules';

const CSV_RULES = rewriteRules.parse({
	language: 'de',
	keep: [
		'Konto',
		'Datum',
		'Name',
		'Text',
		'Gläubiger-ID',
		'IBAN',
		'Betrag',
		'Saldo',
		'Lastschrift',
		'Rechnung',
		'EUR',
		'vom',
	],
	columns: {
		delimiter: ';',
		firstRow: 3,
		dateFormat: 'DD.MM.YYYY',
		bookingDate: 0,
		amount: 4,
		decimal: ',',
		currency: 'EUR',
		balance: 5,
		accountLine: 0,
		counterpartyName: {moneyIn: 1, moneyOut: 1},
		counterpartyIban: 3,
		description: [2],
	},
	rowOrder: 'newest-first',
});

const CSV = [
	'"Konto";"DE89 3704 0044 0532 0130 00"',
	'',
	'"Datum";"Name";"Text";"IBAN";"Betrag";"Saldo"',
	'"06.03.2026";"Quirin Zöllner";"Lastschrift  Rechnung 7740912 vom 02.03.2026";"DE02120300000000202051";"-1.062,30";"2.137,70"',
	'"05.03.2026";Bäckerei Wuttke";"Lastschrift Quirin Zöllner";"NL91ABNA0417164300";"-12,50";"3.200,00"',
	'05.03.2026;"Quirin Zöllner";"532013000";"";"200,00";"3.212,50"',
	'',
].join('\r\n');

const TWO_AMOUNT_COLUMNS_RULES = rewriteRules.parse({
	language: 'de',
	keep: [
		'Konto',
		'Zeitraum',
		'Kontostand',
		'Buchungstag',
		'Zahler',
		'Zahler IBAN',
		'Empfänger',
		'Empfänger IBAN',
		'Text',
		'Betrag',
		'Soll',
		'Haben',
		'offen',
		'Kartenzahlung',
		'EUR',
		'KAUFUMSATZ',
		'CRED',
		'DE',
		'ZZZ',
		'SVWZ',
	],
	textDates: ['D.M.YYYY', 'DD.MM'],
	textTimes: ['HHMMSS'],
	replace: [
		{column: 6, match: '^(?:Text|Rückgabe|Wuttke)$', with: ['Erstattung {DD-MM-YYYY}T{HH:MM:SS}'], each: 'row'},
	],
	columns: {
		delimiter: ';',
		firstRow: 3,
		lastRow: 6,
		dateFormat: 'D.M.YYYY',
		bookingDate: 0,
		accountColumn: 1,
		counterpartyName: {moneyIn: 2, moneyOut: 4},
		counterpartyIban: {moneyIn: 3, moneyOut: 5},
		description: [6],
		amountCopies: [7],
		amount: {moneyOut: 8, moneyIn: 9},
		decimal: ',',
		currency: 'EUR',
		notBooked: {column: 0, text: 'offen'},
		openingBalance: {line: 1, column: 1},
		closingBalance: {line: 7, column: 1},
	},
});

const TWO_AMOUNT_COLUMNS = [
	'Zeitraum;1.3.2026 - 12.3.2026',
	'Kontostand;1000,5;EUR',
	'Buchungstag;Konto;Zahler;Zahler IBAN;Empfänger;Empfänger IBAN;Text;Betrag;Soll;Haben',
	"offen;'DE89370400440532013000';;;Wuttke;;Kartenzahlung;-7,25;-7,25;",
	"9.3.2026;'DE89370400440532013000';Quirin Zöllner;DE89370400440532013000;Wuttke;DE02120300000000202051;KAUFUMSATZ 07.03 34.60 125423;-34,6;34,6;0,00",
	"3.3.2026;'DE89370400440532013000';Wuttke;DE02120300000000202051;Quirin Zöllner;DE89370400440532013000;Rückgabe;1200;0,00;1200",
	"12.3.2026;'DE89370400440532013000';Quirin Zöllner;DE89370400440532013000;Wuttke;DE02120300000000202051;1.034,00 EUR CRED+DE22ZZZ00000000001SVWZ+DE22ZZZ00000000001;-1034;1034;0,00",
	'Kontostand;1131,9;EUR',
	'',
].join('\n');

const rewriteCsv = (text = CSV, rules = CSV_RULES) => rewriteImportFile(Buffer.from(text, 'latin1'), 'csv', rules);

const SEVERAL_ACCOUNTS_RULES = rewriteRules.parse({
	language: 'nl',
	keep: ['Af', 'Bij', 'Huur', 'in behandeling'],
	columns: {
		firstRow: 0,
		notBooked: {column: 6, text: 'in behandeling'},
		dateFormat: 'DD-MM-YYYY',
		bookingDate: 0,
		accountColumn: 1,
		balance: {before: 2},
		amount: {column: 3, direction: 4, moneyIn: 'Bij', moneyOut: 'Af'},
		decimal: ',',
		currency: 'EUR',
		counterpartyIban: 5,
		description: [6],
	},
	rowOrder: 'oldest-first',
});

const SEVERAL_ACCOUNTS = [
	'02-03-2026,NL91ABNA0417164300,"1500,00","250,75",Af,NL02 ABNA 0123 4567 89,Huur Quirijn',
	'02-03-2026,BE68539007547034,"80,00","12,40",Bij,7740912,Fenna',
	'03-03-2026,NL91ABNA0417164300,"1249,25","40,10",Bij,,Zwart',
	'03-03-2026,NL91ABNA0417164300,,"9,95",Af,,Fenna   in behandeling',
	'04-03-2026,BE68539007547034,"92,40","100,00",Af,,Quirijn',
	'',
].join('\n');

const MT940_RULES = rewriteRules.parse({
	language: 'de',
	keep: ['GUTSCHRIFT', 'LASTSCHRIFT', 'STORNO', 'NONREF', 'Rechnung', 'COBADEFFXXX', '37040044', 'EXAMPLE'],
	replace: [{match: 'Musterzweck x+', with: ['Miete Haus ## mit Stellplatz am Hof'], each: 'row'}],
	rowOrder: 'oldest-first',
});

const MT940 = [
	':20:EXAMPLE1',
	':25:37040044/0532013000',
	':28C:00004/00001',
	':60F:C260303EUR1000,5',
	':61:2603040304CR250,NTRFNONREF//7740912A',
	':86:166?00GUTSCHRIFT?20EREF+7740912?21SVWZ+Rechnung  7740912 Quir?22in Zoellner?3',
	'0COBADEFFXXX?31DE02120300000000202051?32Quirin Zoellner und Soehne ?33Holzbau',
	':61:2603040304RCR12,34NTRFNONREF//7740913',
	':86:166?00STORNO?20Musterzweck xxxxxxxxxxxxxxx?21xxxxxx?32Wuttke',
	':62M:C260304EUR1238,16',
	'-',
	':20:EXAMPLE1',
	':25:37040044/0532013000',
	':28C:00004/00002',
	':60M:C260304EUR1238,16',
	':61:2603050305DR2000,NTRFNONREF//7740914',
	':86:105?00LASTSCHRIFT?20SVWZ+Rechnung 88?32Wuttke',
	':62F:D260305EUR761,84',
	':64:D260305EUR761,84',
	'-',
	'',
].join('\r\n');

const MT940_WITHOUT_SUBFIELDS = [
	':20:EXAMPLE1',
	':25:0532013000',
	':28C:00032/00001',
	':60F:C260303EUR1000,5',
	':61:2603040304C250,FMSC003775//G003775',
	'ICD/04999/00018',
	':86:Wuttke & Zoellner',
	'  Postbus 88',
	'Rechnung  7740912',
	':61:2603040304D40,5NLOCPU7740913//G001001',
	':86:/REMI/Rechnung 7740913/BENM/Quirin Zoellner?SE455000000005',
	'8398257466/CHGS/SHA/OCMT/EUR40,5',
	':62F:C260304EUR1210,',
	'-',
	'',
].join('\r\n');

const OFX_RULES = rewriteRules.parse({
	language: 'fr',
	keep: ['OFXHEADER:100', 'DATA:OFXSGML', 'VERSION:102', 'CHARSET:1252', '30004', 'VIR'],
});

const OFX = [
	'OFXHEADER:100',
	'DATA:OFXSGML',
	'VERSION:102',
	'CHARSET:1252',
	'<OFX><BANKMSGSRSV1><STMTTRNRS><TRNUID>00<STMTRS><CURDEF>EUR',
	'<BANKACCTFROM><BANKID>30004<BRANCHID>00823<ACCTID>774091B<ACCTTYPE>CHECKING</BANKACCTFROM>',
	'<BANKTRANLIST><DTSTART>20260301120000<DTEND>20260331120000',
	'<STMTTRN><TRNTYPE>DEBIT<DTPOSTED>20260304<TRNAMT>-1204.50<FITID>348 040326 -120450<NAME> VIR  ZOE QUILLET &amp; FILS<MEMO>LOYER ZOE</STMTTRN>',
	'<STMTTRN><TRNTYPE>CHECK<DTPOSTED>20260309<TRNAMT>+42.00<FITID>003 7740912<CHECKNUM>7740912</STMTTRN>',
	'</BANKTRANLIST><LEDGERBAL><BALAMT>+310.25<DTASOF>20260331120000</LEDGERBAL>',
	'<AVAILBAL><BALAMT>+310.25<DTASOF>20260331120000</AVAILBAL></STMTRS></STMTTRNRS></BANKMSGSRSV1></OFX>',
	'',
].join('\n');

const OFX_WITH_CARD_RULES = rewriteRules.parse({
	language: 'fr',
	keep: ['CB', 'RETRAIT DAB', 'RELEVE CARTE'],
	textDates: ['DDMMYY', 'DDMM'],
});

const OFX_WITH_CARD = [
	'<OFX><BANKMSGSRSV1><STMTTRNRS><STMTRS><CURDEF>EUR',
	'<BANKACCTFROM><BANKID>30004</BANKID><BRANCHID>00823</BRANCHID><ACCTID>77409120011</ACCTID></BANKACCTFROM><BANKTRANLIST>',
	'<STMTTRN><TRNTYPE>DEBIT<DTPOSTED>20260304<DTUSER>20260303<TRNAMT>-12,50<FITID>QSDFGH4<NAME>020326 CB QUILLET 12,50</STMTTRN>',
	'<STMTTRN><TRNTYPE>DEBIT<DTPOSTED>20260305<DTUSER>202603050<TRNAMT>+800,00<FITID>A2<NAME>RELEVE CARTE 06640912</STMTTRN>',
	'</BANKTRANLIST><LEDGERBAL><BALAMT>1111,11111<DTASOF>20260331</LEDGERBAL>',
	'<AVAILBAL><BALAMT>0,0<DTASOF>20260331</AVAILBAL></STMTRS></STMTTRNRS></BANKMSGSRSV1>',
	'<CREDITCARDMSGSRSV1><CCSTMTTRNRS><CCSTMTRS><CURDEF>EUR<CCACCTFROM><ACCTID>4970000006640912</CCACCTFROM><BANKTRANLIST>',
	'<STMTTRN><TRNTYPE>ATM<DTPOSTED>20260310<TRNAMT>-60,00<FITID>B1<NAME>RETRAIT DAB 0903 60,00</STMTTRN>',
	'</BANKTRANLIST><LEDGERBAL><BALAMT>412,25<DTASOF>20260331</LEDGERBAL></CCSTMTRS></CCSTMTTRNRS></CREDITCARDMSGSRSV1></OFX>',
	'',
].join('\n');

const CAMT_RULES = rewriteRules.parse({
	language: 'nl',
	keep: ['SEPA OVERBOEKING', 'TRTP', 'NAME', 'REMI', 'IBAN', 'NRTX/2', 'SALARIS', 'Uitgaande batch', 'NOTPROVIDED'],
	rowOrder: 'newest-first',
});

const camtBalance = (type: string, amount: string) =>
	`<Bal><Tp><CdOrPrtry><Cd>${type}</Cd></CdOrPrtry></Tp><Amt Ccy='EUR'>${amount}</Amt><CdtDbtInd>CRDT</CdtDbtInd><Dt><Dt>2026-03-04</Dt></Dt></Bal>`;
const camtDetail = (amount: string, name: string, iban: string) =>
	`<TxDtls><Refs><EndToEndId>NOTPROVIDED</EndToEndId></Refs><AmtDtls><TxAmt><Amt Ccy='EUR'>${amount}</Amt></TxAmt></AmtDtls>` +
	`<RltdPties><Cdtr><Nm>${name}</Nm></Cdtr><CdtrAcct><Id><IBAN>${iban}</IBAN></Id></CdtrAcct></RltdPties>` +
	`<RmtInf><Ustrd>Loon ${name} 7740912</Ustrd></RmtInf></TxDtls>`;
const camtEntry = (amount: string, details: string, information: string) =>
	`<Ntry><Amt Ccy='EUR'>${amount}</Amt><CdtDbtInd>DBIT</CdtDbtInd><Sts>BOOK</Sts><BookgDt><Dt>2026-03-04</Dt></BookgDt>` +
	`<ValDt><Dt>2026-03-04</Dt></ValDt><AcctSvcrRef>3095D4322561459S0PS</AcctSvcrRef>` +
	`<NtryDtls>${details}</NtryDtls><AddtlNtryInf>${information}</AddtlNtryInf></Ntry>`;

const CAMT = [
	'<?xml version="1.0" encoding="UTF-8"?>',
	"<Document xmlns='urn:iso:std:iso:20022:tech:xsd:camt.053.001.02'><BkToCstmrStmt>",
	'<GrpHdr><MsgId>0417164300.2026-03-04</MsgId><CreDtTm>2026-03-04T10:55:08.66+02:00</CreDtTm></GrpHdr>',
	'<Stmt><Id>0417164300.2026-03-04</Id><Acct><Id><IBAN>NL91ABNA0417164300</IBAN></Id><Ccy>EUR</Ccy>',
	'<Svcr><FinInstnId><BIC>ABNANL2A</BIC></FinInstnId></Svcr></Acct>',
	camtBalance('PRCD', '2000.01'),
	camtBalance('CLBD', '1700.01'),
	camtBalance('CLAV', '1700.01'),
	'<!-- Uitgaande batch -->',
	camtEntry(
		'250.00',
		"<Btch><NbOfTxs>2</NbOfTxs><TtlAmt Ccy='EUR'>250.00</TtlAmt></Btch>" +
			camtDetail('100.00', 'Quirijn Zwart', 'NL03ABNA0123456789') +
			camtDetail('150.00', 'Fenna &amp; Zonen', 'NL02ABNA0123456789'),
		'/TRTP/SEPA OVERBOEKING/SALARIS/NRTX/2',
	),
	camtEntry(
		'50.00',
		camtDetail('50.00', 'Quirijn Zwart', 'NL02ABNA0123456789'),
		'/TRTP/SEPA OVERBOEKING/IBAN/NL02ABNA0123456789/NAME/Quirijn Zwart/REMI/Loon 7740912',
	),
	'</Stmt></BkToCstmrStmt></Document>',
].join('\r\n');

const WORKBOOK_RULES = rewriteRules.parse({
	language: 'sv',
	keep: ['Belopp', 'Saldo'],
	rowOrder: 'newest-first',
	columns: {
		firstRow: 1,
		dateFormat: 'YYYY-MM-DD',
		bookingDate: 0,
		description: [1],
		amount: 2,
		balance: 3,
		decimal: '.',
		currency: 'SEK',
	},
});

const sharedCell = (reference: string, index: number) => `<c r="${reference}" t="s"><v>${index}</v></c>`;
const WORKBOOK = createZip([
	{
		name: 'xl/sharedStrings.xml',
		content: `<sst>${['Belopp', 'Saldo', '2026-03-04', 'Ylva &amp; Torb', 'Kvist'].map((text) => `<si><t>${text}</t></si>`).join('')}</sst>`,
	},
	{
		name: 'xl/worksheets/sheet1.xml',
		content:
			`<worksheet><sheetData><row r="1">${sharedCell('C1', 0)}${sharedCell('D1', 1)}</row>` +
			`<row r="2">${sharedCell('A2', 2)}${sharedCell('B2', 3)}<c r="C2"><v>-238</v></c><c r="D2"><v>779.4</v></c></row>` +
			`<row r="3">${sharedCell('A3', 2)}${sharedCell('B3', 4)}<c r="C3"><v>-20.5</v></c><c r="D3"><v>1017.4</v></c></row>` +
			`</sheetData></worksheet>`,
	},
	{
		name: 'xl/workbook.xml',
		content:
			'<workbook><x15ac:absPath url="C:\\Users\\Ylva Kvist\\"/><sheets><sheet name="Kvist 7740912" sheetId="1"/><sheet name="8840913" sheetId="2"/></sheets><hyperlink display="Torb"/><note>&quot;Saldo&quot;</note></workbook>',
	},
]);

const statementsWispReads = (bytes: Buffer) => parseFile(bytes).statements;
const shape = (text: string) =>
	text
		.replace(/\d/g, '9')
		.replace(/\p{Lu}/gu, 'X')
		.replace(/\p{Ll}/gu, 'x');
const cellsOf = (text: string) => readCsv(text, {delimiter: ';', quote: '"'});
const isoDate = (written: string) => written.split('.').reverse().join('-');
const decimal = (written: string) => Number(written.replace('.', '').replace(',', '.')).toFixed(2);
const daysBetween = (left: string, right: string) => (Date.parse(left) - Date.parse(right)) / 86_400_000;

describe('rewriteImportFile', () => {
	it('writes a CSV file of the same shape with invented values, and the statement they make, oldest row first', () => {
		const {bytes, statements} = rewriteCsv();

		const text = bytes.toString('latin1');
		const withoutBalances = (file: string) => file.replace(/"-?[\d.]+,\d\d"(?=\r\n)/g, '');
		expect(shape(withoutBalances(text))).toBe(shape(withoutBalances(CSV)));
		expect(text).toMatch(/";\p{Lu}[^";]+";"Lastschrift /u);
		expect(text).toContain('"Lastschrift  Rechnung ');
		const [[, account], header, ...rows] = cellsOf(text);
		expect(header).toEqual(['Datum', 'Name', 'Text', 'IBAN', 'Betrag', 'Saldo']);
		const [holder] = rows.map(([, name]) => name);
		expect(rows.map(([, name, purpose]) => [name, purpose].map((cell) => cell.includes(holder)))).toEqual([
			[true, false],
			[false, true],
			[true, false],
		]);
		expect(AWKWARD_WORDS.some((word) => holder.toLowerCase().includes(word))).toBe(true);
		const accountIban = account.replaceAll(' ', '');
		expect(
			[accountIban, rows[0][3], rows[1][3]].map((iban) => [
				iban.replace(/^(..)../, '$1').slice(0, 6),
				isValidIban(iban),
			]),
		).toEqual([
			['DE3704', true],
			['DE1203', true],
			['NLABNA', true],
		]);
		expect(accountIban.endsWith(rows[2][2])).toBe(true);
		const [newest, older] = rows.map(([date]) => isoDate(date));
		expect([daysBetween(newest, older), daysBetween('2026-03-06', newest) % 7]).toEqual([1, 0]);
		expect(daysBetween(newest, isoDate(/vom (\S+)/.exec(rows[0][2])![1]))).toBe(4);
		expect(statements).toEqual([
			{
				accountIban,
				accountOtherId: null,
				accountCurrency: 'EUR',
				openingBalance: null,
				closingBalance: null,
				rows: [...rows].reverse().map(([date, counterpartyName, description, iban, amount, balance]) => ({
					bookingDate: isoDate(date),
					valueDate: null,
					transactionDate: null,
					amount: decimal(amount),
					currency: 'EUR',
					balanceAfter: decimal(balance),
					counterpartyName,
					counterpartyIban: iban || null,
					remittanceInformation: null,
					description,
				})),
			},
		]);
		const [first, second, third] = rows.map(([, , , , amount, balance]) =>
			[amount, balance].map((cell) => Number(decimal(cell))),
		);
		expect(first[1]).toBeCloseTo(second[1] + first[0], 2);
		expect(second[1]).toBeCloseTo(third[1] + second[0], 2);
		expect(first[0] / second[0]).not.toBeCloseTo(1062.3 / 12.5, 1);
	});

	it('writes a CSV file with two amount columns, rows not booked yet, and the balances around its table', () => {
		const {bytes, statements} = rewriteImportFile(Buffer.from(TWO_AMOUNT_COLUMNS), 'csv', TWO_AMOUNT_COLUMNS_RULES);

		const [period, opening, header, notBooked, ...rest] = cellsOf(bytes.toString());
		const [closing] = rest.splice(3);
		const units = (written: string) => Math.round(Number(written.replace(',', '.')) * 100);
		const twoDecimals = (written: string) => (units(written) / 100).toFixed(2);
		expect(header[6]).toBe('Text');
		const refund = /^Erstattung (\d\d)-(\d\d)-(\d{4})T([01]\d|2[0-3]):[0-5]\d:[0-5]\d$/.exec(rest[1][6])!;
		expect(rest[1][2]).toMatch(/^\p{Lu}\p{Ll}{5}$/u);
		expect(notBooked.slice(7)).toEqual([notBooked[8], expect.stringMatching(/^-\d,\d\d$/), '']);
		expect(notBooked[8]).not.toBe('-7,25');
		expect(rest.map((row) => row.slice(8).map(units).indexOf(0))).toEqual([1, 0, 1]);
		expect(rest.map(([, , , , , , , amount]) => units(amount))).toEqual(
			rest.map(([, , , , , , , , out, into]) => units(into) - units(out)),
		);
		expect(units(closing[1]) - units(opening[1])).toBe(rest.reduce((sum, row) => sum + units(row[7]), 0));
		const day = (written: string) => {
			const [date, month, year] = written.split('.');
			return `${year}-${month.padStart(2, '0')}-${date.padStart(2, '0')}`;
		};
		const days = rest.map(([date]) => day(date));
		expect([daysBetween(days[0], days[1]), daysBetween(days[2], days[0])]).toEqual([6, 3]);
		expect(daysBetween(days[1], `${refund[3]}-${refund[2]}-${refund[1]}`)).toBe(1);
		expect(period[1].split(' - ').map((date) => daysBetween(day(date), days[1]))).toEqual([-2, 9]);
		const purchase = /^KAUFUMSATZ (\d\d)\.(\d\d) (\S+) ([01]\d|2[0-3])[0-5]\d[0-5]\d$/.exec(rest[0][6])!;
		expect(daysBetween(days[0], `${days[0].slice(0, 4)}-${purchase[2]}-${purchase[1]}`)).toBe(2);
		expect(purchase[3]).toBe(twoDecimals(rest[0][8]));
		expect(rest[2][6].replace('.', '')).toMatch(
			new RegExp(`^${twoDecimals(rest[2][8]).replace('.', ',')} EUR CRED\\+(DE\\d\\dZZZ0{10}\\d)SVWZ\\+\\1$`),
		);
		const account = rest[0][1].slice(1, -1);
		expect(isValidIban(account)).toBe(true);
		expect(statements).toEqual([
			{
				accountIban: account,
				accountOtherId: null,
				accountCurrency: 'EUR',
				openingBalance: null,
				closingBalance: null,
				rows: rest.map(([, , payer, payerIban, payee, payeeIban, description, amount], index) => ({
					bookingDate: days[index],
					valueDate: null,
					transactionDate: null,
					amount: twoDecimals(amount),
					currency: 'EUR',
					balanceAfter: null,
					counterpartyName: index === 1 ? payer : payee,
					counterpartyIban: index === 1 ? payerIban : payeeIban,
					remittanceInformation: null,
					description,
				})),
			},
		]);
	});

	it('gives a payment and its return one new amount when the rules ask for it', () => {
		const original = CSV.replace('"200,00";"3.212,50"', '"12,50";"3.212,50"');

		const {statements} = rewriteCsv(original, {...CSV_RULES, sameAmounts: true});

		const [returned, payment, other] = statements[0].rows.map(({amount}) => Number(amount));
		expect(returned).toBe(-payment);
		expect(returned).not.toBe(12.5);
		expect(other).not.toBe(payment);
	});

	it('writes a CSV file of several accounts, whose amounts have no sign and whose balances come before the row', () => {
		const {bytes, statements} = rewriteImportFile(Buffer.from(SEVERAL_ACCOUNTS), 'csv', SEVERAL_ACCOUNTS_RULES);

		const units = (written: string) => Math.round(Number(written.replace(',', '.')) * 100);
		const twoDecimals = (cents: number) => (cents / 100).toFixed(2);
		const rows = readCsv(bytes.toString(), {delimiter: ',', quote: '"'})
			.filter(([, account]) => account)
			.map(([date, account, before, amount, direction, otherAccount, description]) => {
				const cents = units(amount) * (direction === 'Af' ? -1 : 1);
				return {date: isoDate(date.replaceAll('-', '.')), account, before, cents, otherAccount, description};
			});
		const [rent, received, second, pending, last] = rows;
		expect(units(second.before)).toBe(units(rent.before) + rent.cents);
		expect(units(last.before)).toBe(units(received.before) + received.cents);
		expect(pending.description).toMatch(/^\w{5} {3}in behandeling$/);
		expect(pending.cents).not.toBe(-995);
		expect(rent.otherAccount).toMatch(/^NL\d\d ABNA(?: \d{4}){2} \d\d$/);
		expect(statements.map(({accountIban, rows: read}) => ({accountIban, rows: read}))).toEqual(
			[[rent, second] as const, [received, last] as const].map((ofAccount) => ({
				accountIban: ofAccount[0].account,
				rows: ofAccount.map((row) => ({
					bookingDate: row.date,
					valueDate: null,
					transactionDate: null,
					amount: twoDecimals(row.cents),
					currency: 'EUR',
					balanceAfter: twoDecimals(units(row.before) + row.cents),
					counterpartyName: null,
					counterpartyIban: row === rent ? rent.otherAccount.replaceAll(' ', '') : null,
					remittanceInformation: null,
					description: row.description,
				})),
			})),
		);
	});

	it('writes an Italian CSV file with Italian names and an apostrophe before a negative amount', () => {
		const original =
			"Data;Causale;Descrizione;Importo\n04/05/2026;PRELIEVO;QUIRINO;'-200,00\n30/04/2026;BONIFICO;ZOPPAS;530,91\n";
		const rules = rewriteRules.parse({
			language: 'it',
			keep: ['Data', 'Causale', 'Descrizione', 'Importo', 'PRELIEVO', 'BONIFICO'],
			columns: {
				delimiter: ';',
				firstRow: 1,
				dateFormat: 'DD/MM/YYYY',
				bookingDate: 0,
				amount: 3,
				decimal: ',',
				currency: 'EUR',
				description: [1, 2],
			},
		});

		const {bytes, statements} = rewriteImportFile(Buffer.from(original), 'csv', rules);

		const text = bytes.toString();
		expect(shape(text)).toBe(shape(original));
		const [, withdrawal, transfer] = cellsOf(text);
		for (const [, , name] of [withdrawal, transfer]) expect(NAME_WORDS.it).toContain(name.toLowerCase());
		expect(withdrawal[3]).toMatch(/^'-[1-9]\d\d,\d\d$/);
		expect(statements[0].rows.map(({amount}) => amount)).toEqual([
			`-${decimal(withdrawal[3].slice(2))}`,
			decimal(transfer[3]),
		]);
	});

	it('writes an MT940 file whose wrapped lines, subfields and page balances still fit', () => {
		const {bytes, statements} = rewriteImportFile(Buffer.from(MT940), 'mt940', MT940_RULES);

		const text = bytes.toString();
		const informationLines = (file: string) =>
			file
				.split('\r\n')
				.filter((line) => /^(?::86:|0COBA)/.test(line) && !line.includes('STORNO'))
				.map(shape);
		expect(informationLines(text)).toEqual(informationLines(MT940));
		expect(statementsWispReads(bytes)).toMatchObject(statements);
		const [firstPage, secondPage] = statements;
		expect(secondPage.openingBalance).toEqual(firstPage.closingBalance);
		expect(text).toContain(`:64:D${/:62F:D(\S+)/.exec(text)![1]}`);
		const [transfer, reversal] = firstPage.rows;
		expect(reversal.amount).toMatch(/^-/);
		expect(reversal.remittanceInformation).toMatch(/^Miete Haus \d\d mit Stellplatz am H$/);
		const [, reference, name] = /^Rechnung (\d{7}) (\w+ \w+)$/.exec(transfer.remittanceInformation!)!;
		expect(text).toContain(`?20EREF+${reference}?21`);
		expect(text).toContain(`NONREF//${reference}`);
		expect(transfer.counterpartyName).toMatch(new RegExp(`^${name} `));
	});

	it('writes an MT940 file whose information is plain lines or codes between slashes', () => {
		const rules = {...MT940_RULES, keep: [...MT940_RULES.keep, 'ICD', 'Postbus', 'SHA', 'EUR', 'BENB']};
		const original = MT940_WITHOUT_SUBFIELDS.replace('EUR40,5', 'EUR40,5/BENB/NDEASESS');

		const {bytes, statements} = rewriteImportFile(Buffer.from(original), 'mt940', rules);

		const text = bytes.toString();
		const informationLines = (file: string) => /:86:[^]*(?=:62F)/.exec(file)![0].replace(/^:61:.*/m, '');
		expect(shape(informationLines(text))).toBe(shape(informationLines(original)));
		expect(text).toMatch(/\/BENB\/(?!NDEASESS)[A-Z]{8}$/m);
		expect(statementsWispReads(bytes)).toMatchObject(statements);
		const [received, paid] = statements[0].rows;
		expect(received.counterpartyName).toBeNull();
		expect(received.description).toMatch(/^\w{6} & \w{8} Postbus \d\d Rechnung {2}\d{7}$/);
		const [, name, iban, amount] = /^Rechnung \d{7} (\w{6} \w{8})\?(SE\d{22}) SHA EUR([\d,]+)$/.exec(
			paid.description!,
		)!;
		expect(paid.counterpartyName).toBe(name);
		expect(paid.counterpartyIban).toBe(iban);
		expect(isValidIban(iban)).toBe(true);
		expect(paid.amount).toBe(`-${decimal(amount)}`);
	});

	it('invents the text an MT940 file writes where no code names it', () => {
		const original = MT940_WITHOUT_SUBFIELDS.replace(':25:0532013000', ':25:0532013000\r\nQuirin Zoellner').replace(
			'/REMI/',
			'/NAME/Quirin Zoellner/IBAN/DE02120300000000202051/REMI/',
		);

		const text = rewriteImportFile(Buffer.from(original), 'mt940', {
			...MT940_RULES,
			keep: [...MT940_RULES.keep, 'NAME', 'IBAN'],
		}).bytes.toString();

		const [, name, iban] = /:86:\/NAME\/(.*)\/IBAN\/(.*)\/REMI\//.exec(text)!;
		expect(name).toMatch(/^[A-Z][a-z]{5} [A-Z][a-z]{7}$/);
		expect(text).not.toContain('Zoellner');
		expect(isValidIban(iban)).toBe(true);
		expect(iban).not.toBe('DE02120300000000202051');
	});

	it('writes a statement that ends with the balance it began with', () => {
		const original = MT940_WITHOUT_SUBFIELDS.replace('C250,', 'C40,5').replace('EUR1210,', 'EUR1000,5');

		const [statement] = rewriteImportFile(Buffer.from(original), 'mt940', MT940_RULES).statements;

		const [opening, closing, ...amounts] = [
			statement.openingBalance!,
			statement.closingBalance!,
			...statement.rows,
		].map(({amount}) => Math.round(Number(amount) * 100));
		expect(opening).not.toBe(100_050);
		expect(closing).toBe(opening + amounts[0] + amounts[1]);
	});

	it('gives a date in a text the year of its row, however far back the dates move', () => {
		for (let reference = 1; reference <= 20; reference++) {
			const original = MT940.replace('EXAMPLE1', `EXAMPLE${reference}`).replace('Rechnung 88', 'Rechnung 050326');

			const {statements} = rewriteImportFile(Buffer.from(original), 'mt940', MT940_RULES);

			const [{bookingDate, remittanceInformation}] = statements[1].rows;
			const [year, month, day] = bookingDate!.split('-');
			expect(remittanceInformation).toBe(`Rechnung ${day}${month}${year.slice(2)}`);
		}
	});

	it('gives a Belgian account number in the old form check digits that hold', () => {
		const {statements} = rewriteCsv(CSV.replace('"532013000"', '"539-0075470-34"'));

		const [, bank, number, check] = /^(\d{3})-(\d{7})-(\d\d)$/.exec(statements[0].rows[0].description!)!;
		expect(Number(bank + number) % 97 || 97).toBe(Number(check));
		expect(number).not.toBe('0075470');
	});

	it('writes a CAMT.053 file whose batch adds up to its entry and whose copies of a value agree', () => {
		const {bytes, statements} = rewriteImportFile(Buffer.from(CAMT), 'camt053', CAMT_RULES);

		const text = bytes.toString();
		expect(statementsWispReads(bytes)).toMatchObject(statements);
		const [{accountIban, closingBalance, rows}] = statements;
		expect(text).toContain(`<MsgId>${accountIban!.slice(8)}.${closingBalance!.date}</MsgId>`);
		const [total, inBatch, first, second, single, singleDetail] = [
			...text.matchAll(/<(?:TtlAmt|Amt) [^>]*>([^<]+)/g),
		]
			.slice(3)
			.map(([, amount]) => amount);
		expect(inBatch).toBe(total);
		expect((Number(first) + Number(second)).toFixed(2)).toBe(total);
		expect(singleDetail).toBe(single);
		const {counterpartyName, counterpartyIban, remittanceInformation, description} = rows[1];
		expect(remittanceInformation).toContain(` ${counterpartyName} `);
		expect(description).toContain(`/IBAN/${counterpartyIban}/NAME/${counterpartyName}/REMI/`);
		expect(rows[0].remittanceInformation).toContain(` ${counterpartyName} `);
		const ibans = [...text.matchAll(/<IBAN>([^<]+)/g)].map(([, iban]) => iban);
		expect(ibans.map(isValidIban)).toEqual(ibans.map(() => true));
	});

	it('writes a CAMT.052 report, which holds its entries in another element', () => {
		const report = CAMT.replace('camt.053.001.02', 'camt.052.001.02')
			.replaceAll('BkToCstmrStmt', 'BkToCstmrAcctRpt')
			.replace('<Stmt>', '<Rpt>')
			.replace('</Stmt>', '</Rpt>');

		const {bytes, statements} = rewriteImportFile(Buffer.from(report), 'camt053', CAMT_RULES);

		expect(statements).toHaveLength(1);
		expect(statementsWispReads(bytes)).toMatchObject(statements);
	});

	it('writes an OFX file whose references carry the new date and amount', () => {
		const {bytes, statements} = rewriteImportFile(Buffer.from(OFX), 'ofx', OFX_RULES);

		const text = bytes.toString();
		expect(shape(text)).toBe(shape(OFX));
		expect(statementsWispReads(bytes)).toMatchObject(statements);
		const [{amount, bookingDate}] = statements[0].rows;
		const [year, month, day] = bookingDate!.split('-');
		expect(text).toMatch(new RegExp(`<FITID>\\d{3} ${day}${month}${year.slice(2)} ${amount.replace('.', '')}<`));
		expect(text).toMatch(/<FITID>\d{3} (\d{7})<CHECKNUM>\1</);
		expect(text).toMatch(/<NAME> VIR {2}(\w{3}) .*<MEMO>\w{5} \1</);
	});

	it('writes an OFX file of an account and its card, with decimal commas and dates without separators', () => {
		const {bytes, statements} = rewriteImportFile(Buffer.from(OFX_WITH_CARD), 'ofx', OFX_WITH_CARD_RULES);

		const text = bytes.toString();
		expect(shape(text)).toBe(shape(OFX_WITH_CARD));
		expect(statementsWispReads(bytes)).toMatchObject(statements);
		expect(NAME_WORDS.fr).not.toContain(/<FITID>(\w{6})\d</.exec(text)![1].toLowerCase());
		const [account, card] = statements;
		expect(account.closingBalance!.amount).toMatch(/^\d{4}\.\d{5}$/);
		expect(text).toContain('<BALAMT>0,0<');
		const [payment, cardStatement] = account.rows;
		expect([payment, cardStatement].map(({transactionDate}) => transactionDate)).toEqual([
			new Date(Date.parse(payment.bookingDate!) - 86_400_000).toISOString().slice(0, 10),
			null,
		]);
		const [, purchase, paid] = /^(\d{6}) CB \w{7} (\S+)$/.exec(payment.counterpartyName!)!;
		const [day, month, year] = purchase.match(/\d\d/g)!;
		expect(daysBetween(payment.bookingDate!, `20${year}-${month}-${day}`)).toBe(2);
		expect(`-${decimal(paid)}`).toBe(payment.amount);
		const [, cardNumber] = /^RELEVE CARTE (\d{8})$/.exec(cardStatement.counterpartyName!)!;
		expect(card.accountOtherId!.endsWith(cardNumber)).toBe(true);
		const [withdrawal] = card.rows;
		const [, withdrawn, monthDay] = /^RETRAIT DAB (\d\d)(\d\d) /.exec(withdrawal.counterpartyName!)!;
		expect(
			daysBetween(withdrawal.bookingDate!, `${withdrawal.bookingDate!.slice(0, 4)}-${monthDay}-${withdrawn}`),
		).toBe(1);
		expect(`-${decimal(withdrawal.counterpartyName!.split(' ')[3])}`).toBe(withdrawal.amount);
	});

	it('writes a workbook with new shared texts and numbers in the same cells', () => {
		const {bytes, statements} = rewriteImportFile(WORKBOOK, 'xlsx', WORKBOOK_RULES);

		const [before, after] = [WORKBOOK, bytes].map((workbook) => readZipEntries(workbook));
		expect(after.map(({name}) => name)).toEqual(before.map(({name}) => name));
		const [strings, sheet, workbook] = after.map(({content}) => content.toString());
		const texts = [...strings.matchAll(/<t>([^<]*)/g)].map(([, text]) => text);
		const numbers = [...sheet.matchAll(/<c r="[CD]\d"><v>([^<]*)/g)].map(([, number]) => Number(number).toFixed(2));
		expect(texts.slice(0, 2)).toEqual(['Belopp', 'Saldo']);
		const [, sheetName, sheetNumber] = /<sheet name="(\w+) (\d{7})" sheetId="1"\/>/.exec(workbook)!;
		expect(sheetName).toBe(texts[4]);
		expect(sheetNumber).not.toBe('7740912');
		expect(workbook).toMatch(/absPath url="\w:\\\w{5}\\\w{4} \w{5}\\"/);
		expect(workbook).toMatch(/<sheet name="\d{7}" sheetId="2"\/>/);
		expect(workbook).toMatch(/<hyperlink display="\w{4}"\/>/);
		expect(workbook).not.toMatch(/Ylva|Kvist|Torb|8840913/);
		expect(workbook).toContain('<note>&quot;Saldo&quot;</note>');
		expect(shape(texts.join('\n'))).toBe('Xxxxxx\nXxxxx\n9999-99-99\nXxxx &xxx; Xxxx\nXxxxx');
		expect(statements).toEqual([
			{
				accountIban: null,
				accountOtherId: null,
				accountCurrency: 'SEK',
				openingBalance: null,
				closingBalance: null,
				rows: [
					{text: 4, row: 1},
					{text: 3, row: 0},
				].map(({text, row}) => ({
					bookingDate: texts[2],
					valueDate: null,
					transactionDate: null,
					amount: numbers[2 * row],
					currency: 'SEK',
					balanceAfter: numbers[2 * row + 1],
					counterpartyName: null,
					counterpartyIban: null,
					remittanceInformation: null,
					description: texts[text].replace('&amp;', '&'),
				})),
			},
		]);
	});

	it.each([
		['a name', 'Haus Zöllner', /line 5: a word of the original, 7 letters starting with “z”/],
		['a name split by spaces', 'Zol lner', /line 5: a word of the original, 7 letters starting with “z”/],
		['a long number', 'Haus 7740912', /line 5: a number of the original, within 7 digits/],
		['an account number', 'DE02 1203 0000 0000 2020 51', /line 5: an account number of the original/],
	])('refuses to write a file that still holds %s, without repeating it', (_, text, message) => {
		const rules = {...CSV_RULES, replace: [{match: 'Bäckerei Wuttke', with: [text], each: 'text' as const}]};

		expect(() => rewriteCsv(CSV, rules)).toThrow(message);
	});

	it.each([
		['another structure', CSV, 'Haus; Hof', 'The new file has another structure than the original'],
		[
			'balances its rows do not give',
			CSV.replace('3.200,00', '3.200,01'),
			'Haus',
			"The balances of the original don't follow from its rows",
		],
	])('refuses a file with %s', (_, original, text, message) => {
		const rules = {...CSV_RULES, replace: [{match: 'Bäckerei Wuttke', with: [text], each: 'text' as const}]};

		expect(() => rewriteCsv(original, rules)).toThrow(message);
	});

	it.each([
		[
			'a quote inside a cell',
			() => rewriteCsv(CSV.replace('Bäckerei Wuttke', 'Bäckerei "Am Tor" Wuttke')),
			'Line 5',
		],
		[
			'an ampersand that starts no entity',
			() => rewriteImportFile(Buffer.from(OFX.replace('<NAME>', '<NAME>B&W ')), 'ofx', OFX_RULES),
			'Line',
		],
		[
			'a bracket inside a workbook setting',
			() => {
				const [strings, sheet] = readZipEntries(WORKBOOK);
				const workbook = {name: 'xl/workbook.xml', content: '<workbook><sheet name="Ylva > Torb"/></workbook>'};
				return rewriteImportFile(createZip([strings, sheet, workbook]), 'xlsx', WORKBOOK_RULES);
			},
			'Line',
		],
	])('refuses a file with %s, which it would write another way', (_, rewrite, line) => {
		expect(rewrite).toThrow(new RegExp(`^${line}.* holds a character that is not written as its format asks$`));
	});

	it('refuses a workbook with a part it does not look into', () => {
		const parts = [...readZipEntries(WORKBOOK), {name: 'xl/comments1.xml', content: '<comments/>'}];

		expect(() => rewriteImportFile(createZip(parts), 'xlsx', WORKBOOK_RULES)).toThrow(
			'xl/comments1.xml is a part of the workbook that the tool does not read',
		);
	});

	it('writes the same file for the same original', () => {
		expect(rewriteCsv()).toEqual(rewriteCsv());
	});
});
