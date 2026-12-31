import {
	FILE_ANCHOR_MAX_DAYS,
	StatedBalanceRow,
	findFileAnchor,
	newerBalanceAnchor,
	newestFileAnchor,
} from './file-account-balance';

const row = (bookingDate: string, amount: string, balanceAfter: string): StatedBalanceRow => ({
	bookingDate,
	amount,
	balanceAfter,
});

describe('findFileAnchor', () => {
	it("takes a single row's balance after as its day's closing balance", () => {
		expect(findFileAnchor([row('2026-03-02', '-12.50000000', '987.50000000')])).toEqual({
			date: '2026-03-02',
			amount: '987.50000000',
		});
	});

	it('takes the end of a chain of rows on one day, in any order, from the newest day', () => {
		expect(
			findFileAnchor([
				row('2026-03-01', '5.00', '1000.00'),
				row('2026-03-02', '2500.00', '2637.50'),
				row('2026-03-02', '-12.50', '987.50'),
				row('2026-03-02', '-850.00', '137.50'),
			]),
		).toEqual({date: '2026-03-02', amount: '2637.50000000'});
	});

	it('keeps a repeated balance that a loop returns to, and exact cents', () => {
		expect(
			findFileAnchor([
				row('2026-03-02', '0.20', '100.30'),
				row('2026-03-02', '-0.20', '100.10'),
				row('2026-03-02', '-0.11', '99.99'),
			]),
		).toEqual({date: '2026-03-02', amount: '99.99000000'});
	});

	it("falls back a day when a day's bookings cancel out in a loop", () => {
		expect(
			findFileAnchor([
				row('2026-03-01', '-3.00', '-1.50'),
				row('2026-03-02', '-20.00', '-21.50'),
				row('2026-03-02', '20.00', '-1.50'),
			]),
		).toEqual({date: '2026-03-01', amount: '-1.50000000'});
	});

	it('falls back a day when a day holds two chains that do not join, as when it is partly imported', () => {
		expect(
			findFileAnchor([
				row('2026-03-01', '10.00', '510.00'),
				row('2026-03-03', '-10.00', '500.00'),
				row('2026-03-03', '-20.00', '440.00'),
			]),
		).toEqual({date: '2026-03-01', amount: '510.00000000'});
	});

	it(`has no anchor when none of the newest ${FILE_ANCHOR_MAX_DAYS} days with balances closes unambiguously`, () => {
		const ambiguousDays = Array.from({length: FILE_ANCHOR_MAX_DAYS}, (_, index) => {
			const date = `2026-04-${String(index + 1).padStart(2, '0')}`;
			return [row(date, '-1.00', '99.00'), row(date, '1.00', '100.00')];
		}).flat();

		expect(findFileAnchor([row('2026-03-31', '1.00', '100.00'), ...ambiguousDays])).toBeNull();
		expect(findFileAnchor(ambiguousDays.slice(2))).toBeNull();
		expect(findFileAnchor([row('2026-03-31', '1.00', '100.00'), ...ambiguousDays.slice(2)])).toEqual({
			date: '2026-03-31',
			amount: '100.00000000',
		});
		expect(findFileAnchor([])).toBeNull();
	});
});

describe('newestFileAnchor', () => {
	const [EARLIER, LATER] = ['2026-12-01T10:00:00.000Z', '2026-12-02T10:00:00.000Z'];
	const running = {date: '2026-11-30', amount: '890.00'};
	const complete = {date: '2026-11-30', amount: '870.00', isComplete: true};

	it.each([
		{first: 'payment', row: {...running, importedAt: EARLIER}, statement: {...complete, importedAt: LATER}},
		{first: 'statement', row: {...running, importedAt: LATER}, statement: {...complete, importedAt: EARLIER}},
	])(
		'takes the closing balance of a complete statement over the running one of a payment that day, with the $first imported first',
		({row, statement}) => {
			expect(newestFileAnchor(row, statement)).toEqual({...complete, importedAt: LATER});
		},
	);

	it.each([
		{name: 'goes on from it', addedSince: ['20.00'], amount: '890.00'},
		{name: 'does not follow from it', addedSince: ['5.00'], amount: '870.00'},
		{name: 'came with no new payment', addedSince: ['0'], amount: '870.00'},
	])(
		'takes $amount when a running balance imported after a complete statement of that day $name',
		({addedSince, amount}) => {
			const row = {...running, importedAt: LATER, addedSince};

			expect(newestFileAnchor(row, {...complete, importedAt: EARLIER})).toMatchObject({
				amount,
				importedAt: LATER,
			});
		},
	);

	it.each([
		{brings: 'brings another payment', bringsMore: true, amount: '870.00'},
		{brings: 'brings nothing new', bringsMore: false, amount: '890.00'},
	])('takes $amount when a statement of that day without an opening balance $brings', ({bringsMore, amount}) => {
		const statement = {...complete, isComplete: false, bringsMore, importedAt: LATER};

		expect(newestFileAnchor({...running, importedAt: EARLIER}, statement)).toMatchObject({amount});
	});

	it('takes the later day of two', () => {
		const row = {...running, importedAt: EARLIER};

		expect(newestFileAnchor({...row, date: '2026-12-01'}, complete)).toMatchObject({date: '2026-12-01'});
		expect(newestFileAnchor(row, {...complete, date: '2026-12-01'})).toMatchObject({date: '2026-12-01'});
	});
});

describe('newerBalanceAnchor', () => {
	const statement = {date: '2026-11-30', amount: '100.00'};
	const entered = (date: string) => ({date, amount: '80.00'});

	it.each([
		['a statement dated after the entered balance', entered('2026-11-29'), {...statement, source: 'file'}],
		[
			'an entered balance dated after the statement',
			entered('2026-12-05'),
			{...entered('2026-12-05'), source: 'stated'},
		],
		[
			'an entered balance on the statement’s day',
			entered('2026-11-30'),
			{...entered('2026-11-30'), source: 'stated'},
		],
		['the statement alone', null, {...statement, source: 'file'}],
	])('takes %s', (_case, stated, expected) => {
		expect(newerBalanceAnchor(statement, stated)).toEqual(expected);
	});

	it.each([
		{removedAt: '2026-12-01T10:00:00.000Z', source: 'file'},
		{removedAt: '2026-12-03T10:00:00.000Z', source: 'stated'},
		{removedAt: undefined, source: 'stated'},
	])('takes the $source balance of one day when the bank was removed at $removedAt', ({removedAt, source}) => {
		const imported = {...statement, importedAt: '2026-12-02T10:00:00.000Z'};

		expect(newerBalanceAnchor(imported, {...entered('2026-11-30'), removedAt})).toMatchObject({source});
	});

	it('takes the entered balance without a statement, and nothing without either', () => {
		expect(newerBalanceAnchor(null, entered('2026-12-05'))).toEqual({...entered('2026-12-05'), source: 'stated'});
		expect(newerBalanceAnchor(null, null)).toBeNull();
	});
});
