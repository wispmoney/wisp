import {sourceRecord} from '../utils/import-files';
import {rewriteImportFile} from './rewrite-import-file';
import {rewriteRules} from './rules';

const CARD = 'Karte 4417.0923 am 14.03.2025 BLZ 50010517 Saldo 1.234,56 Konto 3704004405320130';
const ORIGINAL = `Datum;Text;Betrag\n05.03.2026;${CARD};-12,50\n`;

const rewriteWith = (replacement: {match: string; with: string[]}) =>
	rewriteImportFile(
		Buffer.from(ORIGINAL),
		'csv',
		rewriteRules.parse({
			language: 'de',
			keep: ['Datum', 'Text', 'Betrag', 'Karte', 'am', 'BLZ', 'Saldo', 'Konto', '50010517', '10020030'],
			replace: [{...replacement, each: 'text'}],
			columns: {
				delimiter: ';',
				firstRow: 1,
				dateFormat: 'DD.MM.YYYY',
				bookingDate: 0,
				amount: 2,
				decimal: ',',
				currency: 'EUR',
				description: [1],
			},
		}),
	);

describe('the published rules of a rewritten file', () => {
	it.each([
		['a number written another way', {match: 'Karte 4417 0923', with: ['Karte ####']}],
		['a number with an escaped separator', {match: '4417\\.0923', with: ['####']}],
		['a number with a pattern for its separator', {match: '4417[ .]?0923', with: ['####']}],
		['a number beside other digits', {match: '^Girokarte', with: ['44170923 14']}],
		['a number after zeros', {match: '^Girokarte', with: ['0044170923']}],
		['the start of a longer number', {match: '^Konto 37040044', with: ['Konto ########']}],
		['a date', {match: 'am 14\\.03\\.2025', with: ['am 1. März']}],
		['a number in a text that is never used', {match: '^Girokarte', with: ['44170923']}],
	])('may not hold %s of the original, and the refusal does not repeat it', (_, replacement) => {
		expect(() => rewriteWith(replacement)).toThrow(
			/^rewrite\.json publishes a number of the original, 8 digits, in replace rule 1$/,
		);
	});

	it('may not hold an amount of the original', () => {
		expect(() => rewriteWith({match: 'Saldo 1234,56', with: ['Saldo #,##']})).toThrow(
			'rewrite.json publishes a number of the original, 6 digits, in replace rule 1',
		);
	});

	it('may not hold a number that an MT940 file of the original writes on two lines', () => {
		const original = [
			':20:STARTUMS',
			':25:50010517/7740912',
			':28C:1/1',
			':60F:C260304EUR100,00',
			':61:2603050305D12,50NMSCNONREF',
			':86:166?00LASTSCHRIFT?20Karte 4417',
			'0923',
			':62F:C260305EUR87,50',
			'-',
			'',
		].join('\r\n');
		const rules = rewriteRules.parse({
			language: 'de',
			keep: ['STARTUMS', 'LASTSCHRIFT', 'Karte', 'NMSC', 'NONREF', '50010517'],
			replace: [{match: 'Karte 44170923', with: ['Karte ########'], each: 'text'}],
			rowOrder: 'oldest-first',
		});

		expect(() => rewriteImportFile(Buffer.from(original), 'mt940', rules)).toThrow(
			'rewrite.json publishes a number of the original, 8 digits, in replace rule 1',
		);
	});

	it('may hold an amount whose digits are part of a longer number of the original', () => {
		expect(() => rewriteWith({match: '^Girokarte', with: ['400,44']})).not.toThrow();
	});

	it('may describe a number by its shape and hold a number the bank uses', () => {
		const {bytes} = rewriteWith({match: '4417\\.\\d{4} am \\S+ BLZ 50010517', with: ['######## BLZ 50010517']});

		expect(bytes.toString()).toMatch(/;Karte \d{8} BLZ 50010517 /);
	});
});

describe('the source record of an import file', () => {
	const PUBLIC_SOURCES = [{link: 'https://example.com/export.csv', commit: null, path: null}];
	const HASH = 'a'.repeat(64);
	const isAccepted = (
		origin: 'hand-made' | 'rewritten',
		originalSha256: string | null,
		publicSources: typeof PUBLIC_SOURCES | null,
	) => {
		const {success, error} = sourceRecord.safeParse({
			bank: null,
			format: 'csv',
			exportYear: null,
			origin,
			read: 'saved-mapping',
			publicSources,
			licence: null,
			originalSha256,
			repair: null,
			note: null,
		});
		if (!success) expect(error.issues).toEqual([expect.objectContaining({path: ['publicSources']})]);
		return success;
	};

	it('names a public source when the file is rewritten or the record holds a hash', () => {
		expect(isAccepted('rewritten', HASH, PUBLIC_SOURCES)).toBe(true);
		expect(isAccepted('hand-made', null, null)).toBe(true);
		expect(isAccepted('rewritten', HASH, null)).toBe(false);
		expect(isAccepted('rewritten', HASH, [])).toBe(false);
		expect(isAccepted('hand-made', HASH, null)).toBe(false);
	});
});
