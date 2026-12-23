import {statementFile} from '../../../../../../test/utils/import-files';
import {ParseRefusal} from '../parse-result';
import {parseAbnAmroTxt} from './abn-amro-txt';

const FILE = statementFile('nl/abn-amro/txt');

describe('parseAbnAmroTxt', () => {
	it('refuses a row whose balance before plus its amount is not its balance after', () => {
		const file = FILE.toString('latin1').replace('\t987,50\t', '\t987,51\t');

		expect(() => parseAbnAmroTxt(Buffer.from(file, 'latin1'))).toThrow(new ParseRefusal('parse_failed'));
	});

	it.each([
		{lines: 'grouped by account', order: ['EUR 1', 'EUR 2', 'USD 1', 'USD 2', 'other 1', 'other 2']},
		{lines: 'mixed', order: ['EUR 1', 'USD 1', 'other 1', 'EUR 2', 'other 2', 'USD 2']},
	])('follows the balance of each account and currency on its own when the lines are $lines', ({order}) => {
		const line = (account: string, currency: string, before: string, after: string, amount: string) =>
			[account, currency, '20260302', before, after, '20260302', amount, 'Example'].join('\t');
		const lines: Record<string, string> = {
			'EUR 1': line('417164300', 'EUR', '100,00', '90,00', '-10,00'),
			'EUR 2': line('417164300', 'EUR', '90,00', '95,00', '5,00'),
			'USD 1': line('417164300', 'USD', '7,00', '6,00', '-1,00'),
			'USD 2': line('417164300', 'USD', '6,00', '8,00', '2,00'),
			'other 1': line('123456789', 'EUR', '50,00', '20,00', '-30,00'),
			'other 2': line('123456789', 'EUR', '20,00', '21,00', '1,00'),
		};

		const statements = parseAbnAmroTxt(Buffer.from(order.map((name) => `${lines[name]}\r\n`).join(''), 'latin1'));

		expect(
			statements.map(({accountCurrency, rows}) => [accountCurrency, rows.map(({balanceAfter}) => balanceAfter)]),
		).toEqual([
			['EUR', ['90.00', '95.00']],
			['USD', ['6.00', '8.00']],
			['EUR', ['20.00', '21.00']],
		]);
	});

	it('marks a negative amount a debit and a zero amount a credit', () => {
		const file = FILE.toString('latin1').replace(
			'\t1000,00\t987,50\t20260301\t-12,50\t',
			'\t987,50\t987,50\t20260301\t0,00\t',
		);
		const [zero, debit] = parseAbnAmroTxt(Buffer.from(file, 'latin1'))[0].rows;

		expect(zero).toMatchObject({amount: '0.00', creditDebitIndicator: 'CRDT'});
		expect(debit).toMatchObject({amount: '-850.00', creditDebitIndicator: 'DBIT'});
	});
});
