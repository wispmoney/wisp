import type {BankTransactionCategory} from '../categories.js';
import type {TagColor} from '../tags.js';
import type {BankTransactionType} from '../transactions.js';

export type ExampleAccountKey = 'EVERYDAY' | 'SAVINGS' | 'CREDIT_CARD' | 'TRAVEL_CARD';

/** `opening` in cents: what the account held before the example account's first day. */
export const ACCOUNTS: readonly {
	key: ExampleAccountKey;
	name: string;
	cashAccountType: 'CACC' | 'SVGS' | 'CARD';
	opening: number;
}[] = [
	{key: 'EVERYDAY', name: 'Everyday', cashAccountType: 'CACC', opening: 2_418_36},
	{key: 'SAVINGS', name: 'Savings', cashAccountType: 'SVGS', opening: 4_000_00},
	{key: 'CREDIT_CARD', name: 'Credit card', cashAccountType: 'CARD', opening: -386_20},
	{key: 'TRAVEL_CARD', name: 'Travel card', cashAccountType: 'CARD', opening: 84_50},
];

export const TAGS = [
	{name: 'Copenhagen weekend', color: 'teal'},
	{name: 'London weekend', color: 'pink'},
	{name: 'Gifts', color: 'amber'},
	{name: 'Friends', color: 'violet'},
	{name: 'Work', color: 'blue'},
] as const satisfies readonly {name: string; color: TagColor}[];
export type ExampleTag = (typeof TAGS)[number]['name'];

/** The merchants with a website of their own, whose logo Wisp can show. Every other merchant is invented. */
export const BRANDS: Readonly<Record<string, string>> = {
	'Booking.com': 'booking.com',
	IKEA: 'ikea.com',
	Lidl: 'lidl.com',
	Netflix: 'netflix.com',
	Spotify: 'spotify.com',
	Uber: 'uber.com',
	Zara: 'zara.com',
};

/** Amounts in cents, positive for money in. */
type Payment = {
	name: string;
	category: BankTransactionCategory;
	account: ExampleAccountKey;
	type: BankTransactionType;
	amount: number;
	/** In minor units of the currency the merchant charged. */
	original?: {amount: number; currency: 'DKK' | 'GBP'};
	note?: string;
	tags?: readonly ExampleTag[];
	/** Categories offered for a transaction without one. */
	suggestions?: readonly BankTransactionCategory[];
};

const card = (
	account: ExampleAccountKey,
	name: string,
	category: BankTransactionCategory,
	amount: number,
	more: Pick<Payment, 'note' | 'tags' | 'suggestions'> = {},
): Payment => ({name, category, account, type: 'CARD_PAYMENT', amount: -amount, ...more});

/** The day of the month and what each calendar month pays, in January's to December's order when it varies. */
export type MonthlyPayment = Omit<Payment, 'amount'> & {
	day: number;
	amount: number | readonly number[];
	/** The months it is paid in, 1 to 12; every month when left out. */
	months?: readonly number[];
};

const bill = (day: number, name: string, category: BankTransactionCategory, amount: MonthlyPayment['amount']) => ({
	day,
	name,
	category,
	amount,
	account: 'EVERYDAY' as const,
	type: 'DIRECT_DEBIT' as const,
});

export const MONTHLY: readonly MonthlyPayment[] = [
	{...bill(2, 'Linden Court Homes', 'HOUSING_AND_UTILITIES', -1_100_00), type: 'TRANSFER'},
	bill(3, 'Brightline Internet', 'HOUSING_AND_UTILITIES', -39_50),
	{...bill(6, 'Spotify', 'ENTERTAINMENT', -10_99), account: 'CREDIT_CARD', type: 'CARD_PAYMENT'},
	bill(8, 'Tempo Gym', 'HEALTH', -24_99),
	bill(
		12,
		'Greenfield Energy',
		'HOUSING_AND_UTILITIES',
		[-151_20, -126_40, -104_10, -121_30, -96_20, -78_40, -91_70, -74_30, -88_90, -107_60, -129_80, -108_50],
	),
	bill(15, 'Kestrel Insurance', 'INSURANCE', -42_80),
	{...bill(18, 'Clearbrook Water', 'HOUSING_AND_UTILITIES', -46_20), months: [2, 5, 8, 11]},
	bill(24, 'Clean Rivers Fund', 'GIFTS_AND_DONATIONS', -10_00),
];

/** Paid each month on what the monthly savings have added up to by then. */
export const INTEREST = {
	day: 28,
	yearlyPercent: 0.3,
	payment: {name: 'Tidewell Bank Interest', category: 'INCOME', account: 'SAVINGS', type: 'INTEREST'},
} as const;

export const SALARY = {
	day: 1,
	before: 3_090_00,
	after: 3_230_00,
	raiseMonths: [4, 5],
	payment: {name: 'Halden & Moor', category: 'INCOME', account: 'EVERYDAY', type: 'SALARY'},
} as const;

export const RISEN_BILL = {
	day: 1,
	before: -13_99,
	after: -15_99,
	payment: {name: 'Netflix', category: 'ENTERTAINMENT', account: 'CREDIT_CARD', type: 'CARD_PAYMENT'},
} as const;

export const LATE_BILL = {
	dueDaysAgo: 2,
	payment: {
		name: 'Luma Mobile',
		category: 'HOUSING_AND_UTILITIES',
		account: 'EVERYDAY',
		type: 'DIRECT_DEBIT',
		amount: -18_50,
	},
} as const;

/**
 * Moves between two of the accounts: both sides carry the same text, as one bank writes them. Savings and the Travel card
 * get theirs on the 1st, so every account has a transaction on the example account's first day.
 */
export const MOVED_EACH_MONTH = [
	{day: 1, amount: 500_00, from: 'EVERYDAY', to: 'SAVINGS', text: 'Monthly savings'},
	{day: 1, amount: 12_00, from: 'EVERYDAY', to: 'TRAVEL_CARD', text: 'Travel card top-up'},
] as const;
export const CARD_PAID_EACH_MONTH = {day: 5, from: 'EVERYDAY', to: 'CREDIT_CARD', text: 'Credit card payment'} as const;

/**
 * Something bought again and again on one weekday (0 is Sunday), in the listed weeks of a repeating cycle counted back
 * from the last day. The name and the amount change from one time to the next.
 */
export type Habit = {
	names: readonly string[];
	category: BankTransactionCategory;
	account: ExampleAccountKey;
	weekday: number;
	cycle: number;
	weeks: readonly number[];
	/** In cents: a list of prices, or the range an amount falls in, rounded to `step`. */
	price: readonly number[] | {from: number; to: number; step: number};
	/** Whether it follows the seasons (`SEASONS`). */
	seasonal?: boolean;
	original?: 'DKK' | 'GBP';
};

const COFFEE = ['Little Owl Coffee', 'Paper Crane Espresso', 'Little Owl Coffee', 'Harbour Lane Coffee'];
const RESTAURANTS = [
	'Trattoria Lucia',
	'Ramen Kaze',
	'The Copper Pan',
	'Pizzeria Nonna Bella',
	'Saffron Table',
	'Olive & Thyme',
	'Noodle Lantern',
];

export const HABITS: readonly Habit[] = [
	{
		names: ['Lidl'],
		category: 'GROCERIES',
		account: 'EVERYDAY',
		weekday: 6,
		cycle: 1,
		weeks: [0],
		price: {from: 46_00, to: 78_00, step: 1},
		seasonal: true,
	},
	{
		names: ['Morning Crumb Bakery'],
		category: 'GROCERIES',
		account: 'EVERYDAY',
		weekday: 0,
		cycle: 1,
		weeks: [0],
		price: {from: 3_20, to: 9_10, step: 5},
	},
	{
		names: ['Morning Crumb Bakery'],
		category: 'GROCERIES',
		account: 'EVERYDAY',
		weekday: 3,
		cycle: 2,
		weeks: [1],
		price: {from: 2_90, to: 6_40, step: 5},
	},
	{
		names: ['Corner Greens', 'Corner Greens', 'Harvest & Vine'],
		category: 'GROCERIES',
		account: 'EVERYDAY',
		weekday: 1,
		cycle: 1,
		weeks: [0],
		price: {from: 6_10, to: 18_90, step: 1},
	},
	{
		names: ['Corner Greens', 'Old Mill Cheese'],
		category: 'GROCERIES',
		account: 'EVERYDAY',
		weekday: 4,
		cycle: 3,
		weeks: [0, 1],
		price: {from: 5_40, to: 17_20, step: 1},
	},
	{
		names: ['Pantry Express'],
		category: 'GROCERIES',
		account: 'CREDIT_CARD',
		weekday: 2,
		cycle: 9,
		weeks: [3, 7],
		price: {from: 31_00, to: 54_00, step: 1},
	},
	{
		names: COFFEE,
		category: 'EATING_OUT',
		account: 'EVERYDAY',
		weekday: 2,
		cycle: 1,
		weeks: [0],
		price: [3_45, 3_80, 4_20, 4_95, 5_70],
	},
	{
		names: COFFEE,
		category: 'EATING_OUT',
		account: 'EVERYDAY',
		weekday: 5,
		cycle: 2,
		weeks: [0],
		price: [3_80, 4_20, 6_40, 7_90],
	},
	{
		names: ['Basil & Rye', 'Soup Union', 'Basil & Rye'],
		category: 'EATING_OUT',
		account: 'EVERYDAY',
		weekday: 3,
		cycle: 1,
		weeks: [0],
		price: {from: 6_20, to: 10_40, step: 10},
	},
	{
		names: RESTAURANTS,
		category: 'EATING_OUT',
		account: 'CREDIT_CARD',
		weekday: 5,
		cycle: 5,
		weeks: [0, 1, 3],
		price: {from: 24_00, to: 58_00, step: 50},
		seasonal: true,
	},
	{
		names: RESTAURANTS,
		category: 'EATING_OUT',
		account: 'EVERYDAY',
		weekday: 0,
		cycle: 7,
		weeks: [2, 6],
		price: {from: 18_50, to: 36_00, step: 50},
		seasonal: true,
	},
	{
		names: ['City Transit'],
		category: 'TRANSPORTATION',
		account: 'EVERYDAY',
		weekday: 1,
		cycle: 1,
		weeks: [0],
		price: [2_35, 2_90, 3_15, 3_60, 4_70],
	},
	{
		names: ['City Transit'],
		category: 'TRANSPORTATION',
		account: 'EVERYDAY',
		weekday: 4,
		cycle: 1,
		weeks: [0],
		price: [2_35, 2_90, 3_15, 3_60, 4_70],
	},
	{
		names: ['Uber'],
		category: 'TRANSPORTATION',
		account: 'CREDIT_CARD',
		weekday: 6,
		cycle: 11,
		weeks: [1, 4, 5, 9],
		price: {from: 9_40, to: 22_80, step: 1},
	},
	{
		names: ['Regional Rail'],
		category: 'TRANSPORTATION',
		account: 'EVERYDAY',
		weekday: 0,
		cycle: 9,
		weeks: [1, 3],
		price: {from: 24_00, to: 52_00, step: 10},
		seasonal: true,
	},
	{
		names: ['Page & Spine Books', 'Trailhead Sports', 'Page & Spine Books', 'Northlight Home'],
		category: 'SHOPPING',
		account: 'CREDIT_CARD',
		weekday: 6,
		cycle: 7,
		weeks: [0, 3, 4],
		price: {from: 12_50, to: 49_00, step: 5},
		seasonal: true,
	},
	{
		names: ['Zara', 'Northlight Home', 'Zara', 'Parcel Pigeon'],
		category: 'SHOPPING',
		account: 'CREDIT_CARD',
		weekday: 4,
		cycle: 8,
		weeks: [1, 6],
		price: {from: 19_95, to: 69_95, step: 100},
		seasonal: true,
	},
	{
		names: ['Marlowe & Finch Prints'],
		category: 'SHOPPING',
		account: 'TRAVEL_CARD',
		weekday: 2,
		cycle: 10,
		weeks: [2],
		price: {from: 9_50, to: 24_00, step: 50},
		original: 'GBP',
	},
	{
		names: [
			'Orpheum Cinema',
			'Lantern Hall',
			'Museum of Small Things',
			'Orpheum Cinema',
			'The Velvet Stage',
			'Botanic Garden',
		],
		category: 'ENTERTAINMENT',
		account: 'CREDIT_CARD',
		weekday: 6,
		cycle: 9,
		weeks: [0, 2, 7],
		price: {from: 11_50, to: 27_00, step: 50},
		seasonal: true,
	},
	{
		names: ['Rosewater Drugstore'],
		category: 'PERSONAL_CARE',
		account: 'EVERYDAY',
		weekday: 1,
		cycle: 11,
		weeks: [0, 3, 8],
		price: {from: 7_90, to: 24_50, step: 5},
	},
	{
		names: ['Studio Nine Hair'],
		category: 'PERSONAL_CARE',
		account: 'EVERYDAY',
		weekday: 5,
		cycle: 17,
		weeks: [3, 12],
		price: [38_00, 42_00],
	},
	{
		names: ['Willow Pharmacy'],
		category: 'HEALTH',
		account: 'EVERYDAY',
		weekday: 3,
		cycle: 19,
		weeks: [2, 7, 16],
		price: {from: 6_80, to: 19_40, step: 5},
	},
	{
		names: ['Petal & Stem'],
		category: 'SHOPPING',
		account: 'EVERYDAY',
		weekday: 5,
		cycle: 14,
		weeks: [1, 6],
		price: {from: 14_00, to: 26_00, step: 50},
	},
];

/** How much of a habit's usual price each month pays, January to December. */
export const SEASONS: readonly number[] = [1, 0.99, 1, 1, 1.02, 1.1, 1.1, 1.15, 0.74, 0.71, 0.71, 1.06];

/** Payments that keep their distance from the last day, in days. */
export const RECENT: readonly (Payment & {daysAgo: number})[] = [
	{
		daysAgo: 0,
		...card('EVERYDAY', 'Little Owl Coffee', 'EATING_OUT', 8_40, {tags: ['Friends'], note: 'Two flat whites'}),
	},
	{daysAgo: 0, ...card('EVERYDAY', 'Corner Greens', 'GROCERIES', 13_65)},
	{daysAgo: 1, ...card('EVERYDAY', 'City Transit', 'TRANSPORTATION', 3_15)},
	{
		daysAgo: 1,
		...card('CREDIT_CARD', 'Olive & Thyme', 'EATING_OUT', 31_50, {tags: ['Friends'], note: 'Noor paid last time'}),
	},
	{
		daysAgo: 3,
		...card('EVERYDAY', 'QR Payment 8841', 'NEEDS_REVIEW', 12_50, {suggestions: ['EATING_OUT', 'GROCERIES']}),
	},
	{daysAgo: 6, ...card('CREDIT_CARD', 'Soundhaus', 'SHOPPING', 149_00, {note: 'Headphones, two-year warranty'})},
	{
		daysAgo: 9,
		name: 'Studio Marlow',
		category: 'INCOME',
		account: 'EVERYDAY',
		type: 'TRANSFER',
		amount: 285_00,
		note: 'Poster series',
	},
	{
		daysAgo: 11,
		name: 'Zara',
		category: 'REFUND',
		account: 'CREDIT_CARD',
		type: 'REFUND',
		amount: 45_95,
		note: 'Jacket was too small',
	},
	{
		daysAgo: 12,
		...card('CREDIT_CARD', 'Regional Rail', 'TRANSPORTATION', 27_60, {
			tags: ['Work'],
			note: 'Client visit, claim back',
		}),
	},
	{
		daysAgo: 13,
		...card('CREDIT_CARD', 'MKTPLC 2207', 'NEEDS_REVIEW', 24_90, {suggestions: ['SHOPPING', 'SERVICES']}),
	},
	{daysAgo: 18, ...card('CREDIT_CARD', 'Zara', 'SHOPPING', 45_95)},
	{
		daysAgo: 26,
		...card('EVERYDAY', 'J Point Services', 'NEEDS_REVIEW', 8_00, {suggestions: ['TRANSPORTATION', 'SERVICES']}),
	},
	{daysAgo: 34, ...card('CREDIT_CARD', 'Orpheum Cinema', 'ENTERTAINMENT', 25_00, {tags: ['Friends']})},
	{daysAgo: 41, name: 'Blue Heron Media', category: 'INCOME', account: 'EVERYDAY', type: 'TRANSFER', amount: 340_00},
	{daysAgo: 47, ...card('CREDIT_CARD', 'IKEA', 'HOME_IMPROVEMENT', 189_00, {note: 'Bookcase for the hallway'})},
	{daysAgo: 58, ...card('CREDIT_CARD', 'Basil & Rye', 'EATING_OUT', 21_80, {tags: ['Work']})},
	{daysAgo: 72, ...card('CREDIT_CARD', 'Ramen Kaze', 'EATING_OUT', 34_00, {tags: ['Friends']})},
	{daysAgo: 83, name: 'Studio Marlow', category: 'INCOME', account: 'EVERYDAY', type: 'TRANSFER', amount: 220_00},
	{daysAgo: 96, ...card('EVERYDAY', 'Spoke & Wheel', 'TRANSPORTATION', 74_50, {note: 'New brakes and a chain'})},
	{daysAgo: 116, name: 'Blue Heron Media', category: 'INCOME', account: 'EVERYDAY', type: 'TRANSFER', amount: 358_00},
	{daysAgo: 124, ...card('EVERYDAY', 'Lantern Hall', 'ENTERTAINMENT', 24_00, {tags: ['Friends']})},
	{daysAgo: 139, ...card('EVERYDAY', 'Elm Street Dental', 'HEALTH', 112_00, {note: 'Check-up and one filling'})},
	{daysAgo: 163, name: 'Studio Marlow', category: 'INCOME', account: 'EVERYDAY', type: 'TRANSFER', amount: 205_00},
	{daysAgo: 171, ...card('CREDIT_CARD', 'Harbour Lane Coffee', 'EATING_OUT', 16_40, {tags: ['Work']})},
	{daysAgo: 182, ...card('CREDIT_CARD', 'Pizzeria Nonna Bella', 'EATING_OUT', 29_50, {tags: ['Friends']})},
	{daysAgo: 194, ...card('CREDIT_CARD', 'IKEA', 'HOME_IMPROVEMENT', 64_95)},
	{daysAgo: 227, name: 'Blue Heron Media', category: 'INCOME', account: 'EVERYDAY', type: 'TRANSFER', amount: 310_00},
	{daysAgo: 248, ...card('CREDIT_CARD', 'Trailhead Sports', 'SHOPPING', 134_00, {note: 'Rain jacket'})},
	{daysAgo: 290, name: 'Studio Marlow', category: 'INCOME', account: 'EVERYDAY', type: 'TRANSFER', amount: 265_00},
	{
		daysAgo: 312,
		...card('CREDIT_CARD', 'Northlight Home', 'HOME_IMPROVEMENT', 118_00, {note: 'Desk lamp and shelf'}),
	},
	{daysAgo: 338, name: 'Blue Heron Media', category: 'INCOME', account: 'EVERYDAY', type: 'TRANSFER', amount: 240_00},
];

/** A trip or a day in the calendar. `days` counts from its first day; a negative one was paid ahead. */
export type Occasion = {
	month: number;
	/** The day of the month, or the first Friday from that day on. */
	from: number;
	onFriday?: boolean;
	tag?: ExampleTag;
	payments: readonly (Payment & {days: number})[];
	/** Moved from Everyday to the Travel card before leaving, in cents. */
	topUp?: {days: number; amount: number};
};

/** What one euro bought on the Travel card, so every amount in euros is stored and no exchange rate is looked up. */
const RATES = {DKK: 7.46, GBP: 0.86};

export function inEuros(amount: number, currency: keyof typeof RATES): number {
	return Math.round(amount / RATES[currency]);
}

const abroad =
	(currency: keyof typeof RATES) =>
	(days: number, name: string, category: BankTransactionCategory, amount: number, note?: string) => ({
		days,
		name,
		category,
		account: 'TRAVEL_CARD' as const,
		type: 'CARD_PAYMENT' as const,
		amount: -inEuros(amount, currency),
		original: {amount: -amount, currency},
		...(note && {note}),
	});
const kroner = abroad('DKK');
const pounds = abroad('GBP');

export const OCCASIONS: readonly Occasion[] = [
	{
		month: 3,
		from: 12,
		onFriday: true,
		tag: 'London weekend',
		topUp: {days: -2, amount: 180_00},
		payments: [
			{days: -9, ...card('CREDIT_CARD', 'Booking.com', 'TRAVEL', 148_00, {note: 'Two nights near the river'})},
			{days: -8, ...card('CREDIT_CARD', 'Channel Rail', 'TRAVEL', 94_00)},
			pounds(0, 'Tap & Ride London', 'TRANSPORTATION', 5_60),
			pounds(0, 'The Fox & Lantern', 'EATING_OUT', 27_40, 'Fish and chips, worth the queue'),
			pounds(1, 'Old Fig Bakery', 'EATING_OUT', 8_90),
			pounds(1, 'Gallery on the Quay', 'ENTERTAINMENT', 16_00),
			pounds(1, 'Tap & Ride London', 'TRANSPORTATION', 8_10),
			pounds(1, 'Cardamom House', 'EATING_OUT', 34_50),
			pounds(2, 'Marlowe & Finch Prints', 'SHOPPING', 22_00),
			pounds(2, 'Old Fig Bakery', 'EATING_OUT', 11_20),
			pounds(2, 'Tap & Ride London', 'TRANSPORTATION', 5_60),
		],
	},
	{
		month: 5,
		from: 21,
		payments: [
			{
				days: 0,
				name: 'Tax Office',
				category: 'INCOME',
				account: 'EVERYDAY',
				type: 'TRANSFER',
				amount: 412_00,
				note: 'Refund for last year',
			},
		],
	},
	{
		month: 6,
		from: 9,
		onFriday: true,
		tag: 'Copenhagen weekend',
		topUp: {days: -2, amount: 180_00},
		payments: [
			{days: -8, ...card('CREDIT_CARD', 'Booking.com', 'TRAVEL', 172_00)},
			{days: -7, ...card('CREDIT_CARD', 'Norvento Air', 'TRAVEL', 98_00, {note: 'Hand luggage only'})},
			kroner(0, 'Metro Kiosk Copenhagen', 'TRANSPORTATION', 90_00),
			kroner(0, 'Smørhuset', 'EATING_OUT', 245_00),
			kroner(1, 'Kanel & Kaffe', 'EATING_OUT', 88_00),
			kroner(1, 'Canal Boats Nyhavn', 'ENTERTAINMENT', 139_00, 'Sit on the left side'),
			kroner(1, 'Nordlys Design', 'SHOPPING', 249_00, 'Candle holders'),
			kroner(1, 'Havnens Bistro', 'EATING_OUT', 318_00),
			kroner(2, 'Kanel & Kaffe', 'EATING_OUT', 104_00),
			kroner(2, 'Cykler & Co', 'TRANSPORTATION', 150_00, 'Bikes for the day'),
		],
	},
	{
		month: 7,
		from: 11,
		payments: [
			{days: -8, ...card('CREDIT_CARD', 'Booking.com', 'TRAVEL', 246_00, {note: 'Six nights by the lake'})},
			{days: 0, ...card('CREDIT_CARD', 'Lakeland Railway', 'TRAVEL', 48_60)},
			{days: 1, ...card('CREDIT_CARD', 'Lakeside Terrace', 'EATING_OUT', 43_50)},
			{days: 2, ...card('EVERYDAY', 'Pedalo Hire', 'ENTERTAINMENT', 24_00)},
			{days: 3, ...card('CREDIT_CARD', 'Gelateria Sole', 'EATING_OUT', 9_60)},
			{days: 4, ...card('CREDIT_CARD', 'The Anchor Grill', 'EATING_OUT', 52_00)},
			{days: 6, ...card('CREDIT_CARD', 'Lakeland Railway', 'TRAVEL', 48_60)},
		],
	},
	{
		month: 8,
		from: 19,
		payments: [
			{days: 0, ...card('CREDIT_CARD', 'Open Air Sounds', 'ENTERTAINMENT', 98_00, {note: 'Festival day ticket'})},
			{days: 0, ...card('EVERYDAY', 'Street Kitchen', 'EATING_OUT', 24_50)},
		],
	},
	{
		month: 12,
		from: 9,
		tag: 'Gifts',
		payments: [
			{days: 0, ...card('CREDIT_CARD', 'Page & Spine Books', 'SHOPPING', 58_40, {note: 'For Mum and Eli'})},
			{days: 3, ...card('CREDIT_CARD', 'Wren Toys', 'SHOPPING', 44_95)},
			{days: 7, ...card('CREDIT_CARD', 'Northlight Home', 'SHOPPING', 74_00)},
		],
	},
];
