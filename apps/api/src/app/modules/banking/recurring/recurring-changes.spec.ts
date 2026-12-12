import {priceChangeIn} from './recurring-changes';
import type {PriceRun} from './recurring-series-detection';

const run = (from: string, firstAmount: string, amount = firstAmount): PriceRun => ({
	from,
	to: from,
	firstAmount,
	amount,
	count: 1,
});
const inJune = (date: string) => date.startsWith('2026-06');

describe('priceChangeIn', () => {
	it('adds up the changes of a month with several, from the price before them', () => {
		expect(
			priceChangeIn(
				[
					run('2026-04-03', '7.50'),
					run('2026-06-05', '9.00'),
					run('2026-06-19', '8.25'),
					run('2026-07-03', '12.00'),
				],
				inJune,
			),
		).toEqual({priceChange: {amount: '0.75', since: '2026-06-19'}, amount: '8.25'});
	});

	it('finds none in a month that ends at the price it began with, or that holds the first payment', () => {
		const back = [run('2026-04-03', '7.50'), run('2026-06-05', '9.00'), run('2026-06-19', '7.50')];
		expect(priceChangeIn(back, inJune)).toBeNull();
		expect(priceChangeIn([run('2026-06-05', '9.00'), run('2026-07-03', '12.00')], inJune)).toBeNull();
	});
});
