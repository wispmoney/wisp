import {statementFile} from '../../../../../test/utils/import-files';
import {parseAbnAmroTxt} from './abn-amro-txt';
import {ParseRefusal} from './parse-result';

const FILE = statementFile('nl/abn-amro/txt');

describe('parseAbnAmroTxt', () => {
	it('refuses a row whose balance before plus its amount is not its balance after', () => {
		const file = FILE.toString('latin1').replace('\t987,50\t', '\t987,51\t');

		expect(() => parseAbnAmroTxt(Buffer.from(file, 'latin1'))).toThrow(new ParseRefusal('parse_failed'));
	});

	it('marks a negative amount a debit and a zero amount a credit', () => {
		const file = FILE.toString('latin1').replace('\t987,50\t20260301\t-12,50\t', '\t1000,00\t20260301\t0,00\t');
		const [zero, debit] = parseAbnAmroTxt(Buffer.from(file, 'latin1'))[0].rows;

		expect(zero).toMatchObject({amount: '0.00', creditDebitIndicator: 'CRDT'});
		expect(debit).toMatchObject({amount: '-850.00', creditDebitIndicator: 'DBIT'});
	});
});
