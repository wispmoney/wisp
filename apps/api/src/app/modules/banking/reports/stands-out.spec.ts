import {calendarGrid} from './calendar';
import {type CategoryDaySpending, findCategoriesStandingOut} from './stands-out';

const WEEKS = ['2026-08-31', '2026-09-07', '2026-09-14', '2026-09-21', '2026-09-28', '2026-10-05'];
const THIS_WEEK = '2026-10-12';

const spent = (periodStart: string, day: number, category: CategoryDaySpending['category'], cents: number) => ({
	periodStart,
	day,
	category,
	bankAccountId: 'account',
	recurring: false,
	cents: BigInt(cents),
});

describe('categories standing out', () => {
	it('names a week’s category below its usual from the fifth day its payer covers, two thirds of the way in', () => {
		const spending = [
			...WEEKS.flatMap((week) => [spent(week, 1, 'GROCERIES', 4000), spent(week, 2, 'SHOPPING', 1000)]),
			spent(THIS_WEEK, 2, 'SHOPPING', 1000),
		];
		const through = (day: string, accountCoveredThrough = day) =>
			findCategoriesStandingOut({
				grid: calendarGrid('week'),
				start: THIS_WEEK,
				through: day,
				usualStarts: WEEKS,
				accounts: new Map([['account', [{from: WEEKS[0], to: accountCoveredThrough}]]]),
				spending,
				spentBefore: new Set(['GROCERIES', 'SHOPPING']),
			});

		expect(through('2026-10-15')).toEqual([]);
		expect(through('2026-10-18', '2026-10-15')).toEqual([]);
		expect(through('2026-10-16')).toEqual([
			{
				kind: 'CATEGORY_BELOW',
				category: 'GROCERIES',
				spending: '0.00',
				usual: '40.00',
				through: '2026-10-16',
				isNew: false,
			},
		]);
	});
});
