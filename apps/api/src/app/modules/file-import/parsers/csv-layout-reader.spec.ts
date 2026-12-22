import {file, fixture, refusal} from '../../../../../test/fixtures/saved-csv-layouts.fixture';
import {MAX_LAYOUT_COLUMNS} from './csv-layout';
import {parseFile} from './parse-file';

const summary = (text: string) =>
	parseFile(file(text)).statements.map(({accountIban, rows}) => ({
		accountIban,
		rows: rows.map(({bookingDate, amount, balanceAfter}) => [bookingDate, amount, balanceAfter]),
	}));

const OTHER_BANK_IBAN = 'NL91ABNA0417164300';

describe('bank CSV layouts', () => {
	it('reads the statements of two accounts in one file, in booking order whichever way the file lists them', () => {
		const text = fixture('rabobank-synthetic.csv');
		const [header, ...rows] = text.trimEnd().split('\r\n');

		const forward = summary(text);
		const newestFirst = summary([header, ...rows.reverse(), ''].join('\r\n'));

		expect(forward).toEqual([
			{
				accountIban: 'NL38RABO0300000001',
				rows: [
					['2026-03-02', '-12.50', '987.50'],
					['2026-03-03', '-250.00', '737.50'],
					['2026-03-04', '2500.00', '3237.50'],
					['2026-03-05', '-39.99', '3197.51'],
				],
			},
			{accountIban: 'NL11RABO0300000002', rows: [['2026-03-02', '250.00', '5250.00']]},
		]);
		expect(newestFirst).toEqual(forward);
	});

	it('reads a Windows-1252 layout from a UTF-8 file too, and recognises a header by its trimmed, case-folded cells', () => {
		const rabobank = fixture('rabobank-synthetic.csv');
		const utf8 = Buffer.from(rabobank, 'utf8');
		const ing = fixture('ing-synthetic.csv')
			.replace('"MutatieSoort"', '"Mutatiesoort"')
			.replace('"Datum"', '" DATUM "');

		expect(parseFile(utf8).statements).toEqual(parseFile(file(rabobank)).statements);
		expect(parseFile(Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), file(ing)]))).toEqual(
			parseFile(file(fixture('ing-synthetic.csv'))),
		);
	});

	it.each([
		{
			layout: 'ing-nl',
			name: 'ing-synthetic.csv',
			change: 'swapped columns',
			from: '"Af","24,95"',
			to: '"24,95","Af"',
		},
		{
			layout: 'ing-nl',
			name: 'ing-synthetic.csv',
			change: 'a date in another format',
			from: '"20260305"',
			to: '"05-03-2026"',
		},
		{
			layout: 'ing-nl',
			name: 'ing-synthetic.csv',
			change: 'an account IBAN that fails its checksum',
			from: '"NL20INGB0001234567"',
			to: '"NL21INGB0001234567"',
		},
		{layout: 'ing-nl', name: 'ing-synthetic.csv', change: 'an unknown direction', from: '"Af"', to: '"Debit"'},
		{
			layout: 'ing-nl',
			name: 'ing-synthetic.csv',
			change: 'a counterparty account that is neither an IBAN nor an account number',
			from: '"NL91ABNA0417164300"',
			to: '"NL91ABNA041716430!"',
		},
		{
			layout: 'rabobank-nl',
			name: 'rabobank-synthetic.csv',
			change: 'swapped columns',
			from: '"2026-03-02","2026-03-02","-12,50"',
			to: '"-12,50","2026-03-02","2026-03-02"',
		},
		{
			layout: 'rabobank-nl',
			name: 'rabobank-synthetic.csv',
			change: 'a date in another format',
			from: '"2026-03-04","2026-03-04"',
			to: '"04-03-2026","2026-03-04"',
		},
		{
			layout: 'rabobank-nl',
			name: 'rabobank-synthetic.csv',
			change: 'a counterparty IBAN that fails its checksum',
			from: 'DE89370400440532013000',
			to: 'DE89370400440532013001',
		},
		{
			layout: 'rabobank-nl',
			name: 'rabobank-synthetic.csv',
			change: 'a balance that does not follow the amounts',
			from: '"+737,50"',
			to: '"+737,05"',
		},
		{
			layout: 'bunq-nl',
			name: 'bunq-nl-synthetic.csv',
			change: 'swapped columns',
			from: '"2026-03-02","-4,50"',
			to: '"-4,50","2026-03-02"',
		},
		{
			layout: 'bunq-nl',
			name: 'bunq-nl-synthetic.csv',
			change: 'a date in another format',
			from: '"2026-03-03"',
			to: '"2026/03/03"',
		},
		{
			layout: 'bunq-nl',
			name: 'bunq-nl-synthetic.csv',
			change: 'a counterparty IBAN that fails its checksum',
			from: 'NL91ABNA0417164300',
			to: 'NL91ABNA0417164301',
		},
		{
			layout: 'bunq-nl',
			name: 'bunq-nl-synthetic.csv',
			change: 'a byte that is not UTF-8',
			from: 'Naar bunq',
			to: 'Naar b\xfcnq',
		},
		{
			layout: 'bunq-en',
			name: 'bunq-en-synthetic.csv',
			change: 'a date in another format',
			from: '"2026-03-05"',
			to: '"20260305"',
		},
		{
			layout: 'bunq-en',
			name: 'bunq-en-synthetic.csv',
			change: 'an account IBAN that fails its checksum',
			from: '"NL86BUNQ2000000001"',
			to: '"NL87BUNQ2000000001"',
		},
		{
			layout: 'knab-nl',
			name: 'knab-synthetic.csv',
			change: 'swapped columns',
			from: '"D";"24,95"',
			to: '"24,95";"D"',
		},
		{
			layout: 'knab-nl',
			name: 'knab-synthetic.csv',
			change: 'a date in another format',
			from: '"05-03-2026";"EUR"',
			to: '"2026-03-05";"EUR"',
		},
		{
			layout: 'knab-nl',
			name: 'knab-synthetic.csv',
			change: 'an account IBAN that fails its checksum',
			from: '"NL71KNAB0100000001"',
			to: '"NL71KNAB0100000002"',
		},
		{
			layout: 'knab-nl',
			name: 'knab-synthetic.csv',
			change: 'a currency that is not a code',
			from: '"EUR"',
			to: '"Euro"',
		},
		{layout: 'knab-nl', name: 'knab-synthetic.csv', change: 'a missing column', from: '"Huur maart";', to: ''},
		{
			layout: 'ing-nl-11',
			name: 'ing-11-synthetic.csv',
			change: 'a balance that does not follow the amounts',
			from: '"2055,18"',
			to: '"2055,81"',
		},
		{
			layout: 'ing-en-11',
			name: 'ing-en-11-synthetic.csv',
			change: 'an unknown direction',
			from: '"Debit"',
			to: '"Af"',
		},
		{
			layout: 'ing-en',
			name: 'ing-en-9-synthetic.csv',
			change: 'a date in another format',
			from: '"20261014"',
			to: '"14-10-2026"',
		},
		{
			layout: 'rabobank-en',
			name: 'rabobank-en-synthetic.csv',
			change: 'a balance that does not follow the amounts',
			from: '"+1500,00"',
			to: '"+1500,01"',
		},
		{
			layout: 'rabobank-creditcard',
			name: 'rabobank-creditcard-synthetic.csv',
			change: 'a currency that is not a code',
			from: '"EUR","9999"',
			to: '"Euro","9999"',
		},
		{
			layout: 'bunq-en-7',
			name: 'bunq-en-7-synthetic.csv',
			change: 'a misgrouped thousands separator',
			from: '"2.500,00"',
			to: '"25.00,00"',
		},
		{
			layout: 'knab-nl-no-preamble',
			name: 'knab-no-preamble-synthetic.csv',
			change: 'an unknown direction',
			from: '"D";"7,80"',
			to: '"X";"7,80"',
		},
	])('refuses a $layout file with $change as layout_not_recognized', ({layout, name, from, to}) => {
		const text = fixture(name);
		expect(text).toContain(from);

		expect(refusal(text.replace(from, to))).toEqual({code: 'layout_not_recognized', layout});
	});

	it('refuses a file whose rows name two accounts in the column that names one as several_accounts', () => {
		const text = fixture('ing-at-synthetic.csv');
		const lines = text.split('\n');
		lines[2] = lines[2].replace('00012345678', '00087654321');

		expect(refusal(lines.join('\n'))).toEqual({code: 'several_accounts', layout: null});
		lines[2] = lines[2].replace('00087654321', '');
		expect(summary(lines.join('\n'))).toHaveLength(1);
	});

	it('leaves a file without a header whose one-account column differs from row to row to the other readers', () => {
		const text = fixture('easybank-at-creditcard-synthetic.csv');
		let row = 0;
		const references = text.replace(/^99900012345;/gm, () => `REF${++row};`);

		expect(refusal(references)).toEqual({code: 'layout_unknown', layout: null});
	});

	it.each([
		{
			change: 'a balance that does not follow the amounts',
			from: 'EUR,50.00,EUR,2500.00',
			to: 'EUR,51.00,EUR,2500.00',
		},
		{change: 'a date in another format', from: '02-03-2026,NL33', to: '2026-03-02,NL33'},
		{change: 'an account IBAN that fails its checksum', from: 'NL33ASNB0700000001', to: 'NL34ASNB0700000001'},
		{change: 'the account of another bank', from: /NL33ASNB0700000001/g, to: OTHER_BANK_IBAN},
	])(
		'leaves an ASN Bank file with $change unclaimed, since the export has no header, as a table of no known layout',
		({from, to}) => {
			const text = fixture('asn-synthetic.csv');
			expect(text).toMatch(from);

			expect(refusal(text.replace(from, to))).toEqual({code: 'layout_unknown', layout: null});
		},
	);

	it.each([
		{
			change: 'a BIC beside an IBAN that fails its checksum',
			from: 'INGBNL2A NL91ABNA0417164300',
			to: 'INGBNL2A NL91ABNA0417164301',
		},
		{change: 'the account of another bank', from: /NL42TRIO0390000101/g, to: OTHER_BANK_IBAN},
	])('leaves a Triodos Bank file with $change unclaimed, as a table of no known layout', ({from, to}) => {
		const text = fixture('triodos-synthetic.csv');
		expect(text).toMatch(from);

		expect(refusal(text.replace(from, to))).toEqual({code: 'layout_unknown', layout: null});
	});

	it('leaves a file with a known header and a quoted field left open to the other readers', () => {
		const text = `${fixture('knab-synthetic.csv')}\n"Example Shop`;

		expect(refusal(text)).toEqual({code: 'unsupported_format', layout: null});
	});

	it.each([
		{
			name: 'any CSV with as many columns',
			text: `${Array.from({length: 19}, (_, index) => `c${index}`).join(',')}\n`,
		},
		{name: 'a file without rows', text: '\n\n'},
		{
			name: 'a table wider than any layout',
			text: Array.from({length: 2}, (_, row) =>
				Array.from({length: MAX_LAYOUT_COLUMNS + 1}, (_, column) => `${row}${column}`).join(','),
			).join('\n'),
		},
	])('leaves $name to no layout', ({text}) => {
		expect(refusal(text)).toEqual({code: 'unsupported_format', layout: null});
	});
});
