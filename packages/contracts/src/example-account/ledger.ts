import type {BankTransactionCategory} from '../categories.js';
import type {TagColor} from '../tags.js';
import type {BankTransactionType} from '../transactions.js';

export type ExampleAccountKey = 'EVERYDAY' | 'SAVINGS' | 'CREDIT_CARD' | 'TRAVEL_CARD';

export const ACCOUNTS: readonly {
	key: ExampleAccountKey;
	name: string;
	cashAccountType: 'CACC' | 'SVGS' | 'CARD';
	openingCents: number;
}[] = [
	{key: 'EVERYDAY', name: 'Everyday', cashAccountType: 'CACC', openingCents: 2_418_36},
	{key: 'SAVINGS', name: 'Savings', cashAccountType: 'SVGS', openingCents: 4_000_00},
	{key: 'CREDIT_CARD', name: 'Credit card', cashAccountType: 'CARD', openingCents: -386_20},
	{key: 'TRAVEL_CARD', name: 'Travel card', cashAccountType: 'CARD', openingCents: 84_50},
];

export const TAGS = [
	{name: 'Copenhagen weekend', color: 'teal'},
	{name: 'London weekend', color: 'pink'},
	{name: 'Gifts', color: 'amber'},
	{name: 'Friends', color: 'violet'},
	{name: 'Work', color: 'blue'},
] as const satisfies readonly {name: string; color: TagColor}[];
export type ExampleTag = (typeof TAGS)[number]['name'];

export const BRANDS: Readonly<Record<string, string>> = {
	ALDI: 'aldi.com',
	Amazon: 'amazon.com',
	'Basic-Fit': 'basic-fit.com',
	Bolt: 'bolt.eu',
	'Booking.com': 'booking.com',
	Carrefour: 'carrefour.com',
	Decathlon: 'decathlon.com',
	'Disney+': 'disneyplus.com',
	FlixBus: 'flixbus.com',
	'H&M': 'hm.com',
	IKEA: 'ikea.com',
	Lidl: 'lidl.com',
	"McDonald's": 'mcdonalds.com',
	MediaMarkt: 'mediamarkt.de',
	Netflix: 'netflix.com',
	Spotify: 'spotify.com',
	Starbucks: 'starbucks.com',
	Uber: 'uber.com',
	Zara: 'zara.com',
};

type Payment = {
	name: string;
	category: BankTransactionCategory;
	account: ExampleAccountKey;
	type: BankTransactionType;
	cents: number;
	original?: {minorUnits: number; currency: 'DKK' | 'GBP'};
	note?: string;
	tags?: readonly ExampleTag[];
	suggestions?: readonly BankTransactionCategory[];
};

const card = (
	account: ExampleAccountKey,
	name: string,
	category: BankTransactionCategory,
	cents: number,
	more: Pick<Payment, 'note' | 'tags' | 'suggestions'> = {},
): Payment => ({name, category, account, type: 'CARD_PAYMENT', cents: -cents, ...more});

type JanuaryToDecember = readonly [
	number,
	number,
	number,
	number,
	number,
	number,
	number,
	number,
	number,
	number,
	number,
	number,
];

export type MonthlyPayment = Omit<Payment, 'cents'> & {
	day: number;
	cents: number | JanuaryToDecember;
	months?: readonly number[];
};

const bill = (day: number, name: string, category: BankTransactionCategory, cents: MonthlyPayment['cents']) => ({
	day,
	name,
	category,
	cents,
	account: 'EVERYDAY' as const,
	type: 'DIRECT_DEBIT' as const,
});

export const MONTHLY: readonly MonthlyPayment[] = [
	{...bill(2, 'Linden Court Homes', 'HOUSING_AND_UTILITIES', -1_100_00), type: 'TRANSFER'},
	bill(3, 'Brightline Internet', 'HOUSING_AND_UTILITIES', -39_50),
	bill(8, 'Basic-Fit', 'HEALTH', -24_99),
	{...bill(10, 'Disney+', 'ENTERTAINMENT', -6_99), account: 'CREDIT_CARD', type: 'CARD_PAYMENT'},
	bill(
		12,
		'Greenfield Energy',
		'HOUSING_AND_UTILITIES',
		[-151_20, -126_40, -104_10, -121_30, -96_20, -78_40, -91_70, -74_30, -88_90, -107_60, -129_80, -108_50],
	),
	bill(15, 'Kestrel Insurance', 'INSURANCE', -42_80),
	{...bill(18, 'Clearbrook Water', 'HOUSING_AND_UTILITIES', -46_20), months: [2, 5, 8, 11]},
	{...bill(20, 'Spotify', 'ENTERTAINMENT', -10_99), account: 'CREDIT_CARD', type: 'CARD_PAYMENT'},
	bill(24, 'Clean Rivers Fund', 'GIFTS_AND_DONATIONS', -10_00),
];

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
		cents: -18_50,
	},
} as const;

export const MOVED_EACH_MONTH = [
	{day: 1, cents: 500_00, from: 'EVERYDAY', to: 'SAVINGS', text: 'Monthly savings'},
	{day: 1, cents: 12_00, from: 'EVERYDAY', to: 'TRAVEL_CARD', text: 'Travel card top-up'},
] as const;
export const CARD_PAID_EACH_MONTH = {day: 5, from: 'EVERYDAY', to: 'CREDIT_CARD', text: 'Credit card payment'} as const;

export const WEEKDAYS = ['SUNDAY', 'MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY'] as const;
type Weekday = (typeof WEEKDAYS)[number];

export type Habit = {
	names: readonly string[];
	category: BankTransactionCategory;
	account: ExampleAccountKey;
	weekday: Weekday;
	cycle: number;
	weeksBackInCycle: readonly number[];
	price: readonly number[] | {from: number; to: number; step: number};
	seasonal?: boolean;
	original?: 'DKK' | 'GBP';
};

const COFFEE = ['Little Owl Coffee', 'Starbucks', 'Little Owl Coffee', 'Harbour Lane Coffee'];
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
		weekday: 'SATURDAY',
		cycle: 1,
		weeksBackInCycle: [0],
		price: {from: 46_00, to: 78_00, step: 1},
		seasonal: true,
	},
	{
		names: ['Morning Crumb Bakery'],
		category: 'GROCERIES',
		account: 'EVERYDAY',
		weekday: 'SUNDAY',
		cycle: 1,
		weeksBackInCycle: [0],
		price: {from: 3_20, to: 9_10, step: 5},
	},
	{
		names: ['Morning Crumb Bakery'],
		category: 'GROCERIES',
		account: 'EVERYDAY',
		weekday: 'WEDNESDAY',
		cycle: 2,
		weeksBackInCycle: [1],
		price: {from: 2_90, to: 6_40, step: 5},
	},
	{
		names: ['Corner Greens', 'Corner Greens', 'ALDI'],
		category: 'GROCERIES',
		account: 'EVERYDAY',
		weekday: 'MONDAY',
		cycle: 1,
		weeksBackInCycle: [0],
		price: {from: 6_10, to: 18_90, step: 1},
	},
	{
		names: ['Corner Greens', 'Old Mill Cheese'],
		category: 'GROCERIES',
		account: 'EVERYDAY',
		weekday: 'THURSDAY',
		cycle: 3,
		weeksBackInCycle: [0, 1],
		price: {from: 5_40, to: 17_20, step: 1},
	},
	{
		names: ['Carrefour'],
		category: 'GROCERIES',
		account: 'CREDIT_CARD',
		weekday: 'TUESDAY',
		cycle: 9,
		weeksBackInCycle: [3, 7],
		price: {from: 31_00, to: 54_00, step: 1},
	},
	{
		names: COFFEE,
		category: 'EATING_OUT',
		account: 'EVERYDAY',
		weekday: 'TUESDAY',
		cycle: 1,
		weeksBackInCycle: [0],
		price: [3_45, 3_80, 4_20, 4_95, 5_70],
	},
	{
		names: COFFEE,
		category: 'EATING_OUT',
		account: 'EVERYDAY',
		weekday: 'FRIDAY',
		cycle: 2,
		weeksBackInCycle: [0],
		price: [3_80, 4_20, 6_40, 7_90],
	},
	{
		names: ['Basil & Rye', "McDonald's", 'Basil & Rye'],
		category: 'EATING_OUT',
		account: 'EVERYDAY',
		weekday: 'WEDNESDAY',
		cycle: 1,
		weeksBackInCycle: [0],
		price: {from: 6_20, to: 10_40, step: 10},
	},
	{
		names: RESTAURANTS,
		category: 'EATING_OUT',
		account: 'CREDIT_CARD',
		weekday: 'FRIDAY',
		cycle: 5,
		weeksBackInCycle: [0, 1, 3],
		price: {from: 24_00, to: 58_00, step: 50},
		seasonal: true,
	},
	{
		names: RESTAURANTS,
		category: 'EATING_OUT',
		account: 'EVERYDAY',
		weekday: 'SUNDAY',
		cycle: 7,
		weeksBackInCycle: [2, 6],
		price: {from: 18_50, to: 36_00, step: 50},
		seasonal: true,
	},
	{
		names: ['City Transit'],
		category: 'TRANSPORTATION',
		account: 'EVERYDAY',
		weekday: 'MONDAY',
		cycle: 1,
		weeksBackInCycle: [0],
		price: [2_35, 2_90, 3_15, 3_60, 4_70],
	},
	{
		names: ['City Transit'],
		category: 'TRANSPORTATION',
		account: 'EVERYDAY',
		weekday: 'THURSDAY',
		cycle: 1,
		weeksBackInCycle: [0],
		price: [2_35, 2_90, 3_15, 3_60, 4_70],
	},
	{
		names: ['Uber', 'Bolt', 'Uber'],
		category: 'TRANSPORTATION',
		account: 'CREDIT_CARD',
		weekday: 'SATURDAY',
		cycle: 11,
		weeksBackInCycle: [1, 4, 5, 9],
		price: {from: 9_40, to: 22_80, step: 1},
	},
	{
		names: ['FlixBus'],
		category: 'TRANSPORTATION',
		account: 'EVERYDAY',
		weekday: 'SUNDAY',
		cycle: 9,
		weeksBackInCycle: [1, 3],
		price: {from: 24_00, to: 52_00, step: 10},
		seasonal: true,
	},
	{
		names: ['Page & Spine Books', 'Decathlon', 'Page & Spine Books', 'Northlight Home'],
		category: 'SHOPPING',
		account: 'CREDIT_CARD',
		weekday: 'SATURDAY',
		cycle: 7,
		weeksBackInCycle: [0, 3, 4],
		price: {from: 12_50, to: 49_00, step: 5},
		seasonal: true,
	},
	{
		names: ['Zara', 'H&M', 'Zara', 'Amazon'],
		category: 'SHOPPING',
		account: 'CREDIT_CARD',
		weekday: 'THURSDAY',
		cycle: 8,
		weeksBackInCycle: [1, 6],
		price: {from: 19_95, to: 69_95, step: 100},
		seasonal: true,
	},
	{
		names: ['Marlowe & Finch Prints'],
		category: 'SHOPPING',
		account: 'TRAVEL_CARD',
		weekday: 'TUESDAY',
		cycle: 10,
		weeksBackInCycle: [2],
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
		weekday: 'SATURDAY',
		cycle: 9,
		weeksBackInCycle: [0, 2, 7],
		price: {from: 11_50, to: 27_00, step: 50},
		seasonal: true,
	},
	{
		names: ['Rosewater Drugstore'],
		category: 'PERSONAL_CARE',
		account: 'EVERYDAY',
		weekday: 'MONDAY',
		cycle: 11,
		weeksBackInCycle: [0, 3, 8],
		price: {from: 7_90, to: 24_50, step: 5},
	},
	{
		names: ['Studio Nine Hair'],
		category: 'PERSONAL_CARE',
		account: 'EVERYDAY',
		weekday: 'FRIDAY',
		cycle: 17,
		weeksBackInCycle: [3, 12],
		price: [38_00, 42_00],
	},
	{
		names: ['Willow Pharmacy'],
		category: 'HEALTH',
		account: 'EVERYDAY',
		weekday: 'WEDNESDAY',
		cycle: 19,
		weeksBackInCycle: [2, 7, 16],
		price: {from: 6_80, to: 19_40, step: 5},
	},
	{
		names: ['Petal & Stem'],
		category: 'SHOPPING',
		account: 'EVERYDAY',
		weekday: 'FRIDAY',
		cycle: 14,
		weeksBackInCycle: [1, 6],
		price: {from: 14_00, to: 26_00, step: 50},
	},
];

export const SEASONS: JanuaryToDecember = [1, 0.99, 1, 1, 1.02, 1.1, 1.1, 1.15, 0.74, 0.71, 0.71, 1.06];

export const PAID_DAYS_AGO: readonly (Payment & {daysAgo: number})[] = [
	{
		daysAgo: 0,
		...card('EVERYDAY', 'Little Owl Coffee', 'EATING_OUT', 8_40, {tags: ['Friends'], note: 'Two flat whites'}),
	},
	{daysAgo: 0, ...card('EVERYDAY', 'Lidl', 'GROCERIES', 34_72)},
	{daysAgo: 1, ...card('CREDIT_CARD', 'Uber', 'TRANSPORTATION', 11_40)},
	{
		daysAgo: 1,
		...card('CREDIT_CARD', 'Olive & Thyme', 'EATING_OUT', 64_50, {tags: ['Friends'], note: 'Noor paid last time'}),
	},
	{
		daysAgo: 3,
		...card('EVERYDAY', 'QR Payment 8841', 'NEEDS_REVIEW', 12_50, {suggestions: ['EATING_OUT', 'GROCERIES']}),
	},
	{
		daysAgo: 9,
		name: 'Studio Marlow',
		category: 'INCOME',
		account: 'EVERYDAY',
		type: 'TRANSFER',
		cents: 285_00,
		note: 'Poster series',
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
	{
		daysAgo: 19,
		name: 'Zara',
		category: 'REFUND',
		account: 'CREDIT_CARD',
		type: 'REFUND',
		cents: 45_95,
		note: 'Jacket was too small',
	},
	{daysAgo: 22, ...card('CREDIT_CARD', 'MediaMarkt', 'SHOPPING', 149_00, {note: 'Headphones, two-year warranty'})},
	{daysAgo: 25, ...card('CREDIT_CARD', 'Zara', 'SHOPPING', 45_95)},
	{
		daysAgo: 26,
		...card('EVERYDAY', 'J Point Services', 'NEEDS_REVIEW', 8_00, {suggestions: ['TRANSPORTATION', 'SERVICES']}),
	},
	{daysAgo: 34, ...card('CREDIT_CARD', 'Orpheum Cinema', 'ENTERTAINMENT', 25_00, {tags: ['Friends']})},
	{daysAgo: 41, name: 'Blue Heron Media', category: 'INCOME', account: 'EVERYDAY', type: 'TRANSFER', cents: 340_00},
	{daysAgo: 47, ...card('CREDIT_CARD', 'IKEA', 'HOME_IMPROVEMENT', 189_00, {note: 'Bookcase for the hallway'})},
	{daysAgo: 58, ...card('CREDIT_CARD', 'Basil & Rye', 'EATING_OUT', 21_80, {tags: ['Work']})},
	{daysAgo: 72, ...card('CREDIT_CARD', 'Ramen Kaze', 'EATING_OUT', 34_00, {tags: ['Friends']})},
	{daysAgo: 83, name: 'Studio Marlow', category: 'INCOME', account: 'EVERYDAY', type: 'TRANSFER', cents: 220_00},
	{daysAgo: 96, ...card('EVERYDAY', 'Spoke & Wheel', 'TRANSPORTATION', 74_50, {note: 'New brakes and a chain'})},
	{daysAgo: 116, name: 'Blue Heron Media', category: 'INCOME', account: 'EVERYDAY', type: 'TRANSFER', cents: 358_00},
	{daysAgo: 124, ...card('EVERYDAY', 'Lantern Hall', 'ENTERTAINMENT', 24_00, {tags: ['Friends']})},
	{daysAgo: 139, ...card('EVERYDAY', 'Elm Street Dental', 'HEALTH', 112_00, {note: 'Check-up and one filling'})},
	{daysAgo: 163, name: 'Studio Marlow', category: 'INCOME', account: 'EVERYDAY', type: 'TRANSFER', cents: 205_00},
	{daysAgo: 171, ...card('CREDIT_CARD', 'Harbour Lane Coffee', 'EATING_OUT', 16_40, {tags: ['Work']})},
	{daysAgo: 182, ...card('CREDIT_CARD', 'Pizzeria Nonna Bella', 'EATING_OUT', 29_50, {tags: ['Friends']})},
	{daysAgo: 194, ...card('CREDIT_CARD', 'IKEA', 'HOME_IMPROVEMENT', 64_95)},
	{daysAgo: 227, name: 'Blue Heron Media', category: 'INCOME', account: 'EVERYDAY', type: 'TRANSFER', cents: 310_00},
	{daysAgo: 248, ...card('CREDIT_CARD', 'Decathlon', 'SHOPPING', 134_00, {note: 'Rain jacket'})},
	{daysAgo: 290, name: 'Studio Marlow', category: 'INCOME', account: 'EVERYDAY', type: 'TRANSFER', cents: 265_00},
	{
		daysAgo: 312,
		...card('CREDIT_CARD', 'Northlight Home', 'HOME_IMPROVEMENT', 118_00, {note: 'Desk lamp and shelf'}),
	},
	{daysAgo: 338, name: 'Blue Heron Media', category: 'INCOME', account: 'EVERYDAY', type: 'TRANSFER', cents: 240_00},
];

export type Occasion = {
	month: number;
	starts: {day: number} | {firstFridayFrom: number};
	tag?: ExampleTag;
	payments: readonly (Payment & {daysFromStart: number})[];
	topUp?: {daysFromStart: number; cents: number};
};

const UNITS_PER_EURO = {DKK: 7.46, GBP: 0.86};

export function inEuros(minorUnits: number, currency: keyof typeof UNITS_PER_EURO): number {
	return Math.round(minorUnits / UNITS_PER_EURO[currency]);
}

const abroad =
	(currency: keyof typeof UNITS_PER_EURO) =>
	(daysFromStart: number, name: string, category: BankTransactionCategory, minorUnits: number, note?: string) => ({
		daysFromStart,
		name,
		category,
		account: 'TRAVEL_CARD' as const,
		type: 'CARD_PAYMENT' as const,
		cents: -inEuros(minorUnits, currency),
		original: {minorUnits: -minorUnits, currency},
		...(note && {note}),
	});
const kroner = abroad('DKK');
const pounds = abroad('GBP');

export const OCCASIONS: readonly Occasion[] = [
	{
		month: 3,
		starts: {firstFridayFrom: 12},
		tag: 'London weekend',
		topUp: {daysFromStart: -2, cents: 180_00},
		payments: [
			{
				daysFromStart: -9,
				...card('CREDIT_CARD', 'Booking.com', 'TRAVEL', 148_00, {note: 'Two nights near the river'}),
			},
			{daysFromStart: -8, ...card('CREDIT_CARD', 'Channel Rail', 'TRAVEL', 94_00)},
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
		starts: {day: 21},
		payments: [
			{
				daysFromStart: 0,
				name: 'Tax Office',
				category: 'INCOME',
				account: 'EVERYDAY',
				type: 'TRANSFER',
				cents: 412_00,
				note: 'Refund for last year',
			},
		],
	},
	{
		month: 6,
		starts: {firstFridayFrom: 9},
		tag: 'Copenhagen weekend',
		topUp: {daysFromStart: -2, cents: 180_00},
		payments: [
			{daysFromStart: -8, ...card('CREDIT_CARD', 'Booking.com', 'TRAVEL', 172_00)},
			{daysFromStart: -7, ...card('CREDIT_CARD', 'Norvento Air', 'TRAVEL', 98_00, {note: 'Hand luggage only'})},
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
		starts: {day: 11},
		payments: [
			{
				daysFromStart: -8,
				...card('CREDIT_CARD', 'Booking.com', 'TRAVEL', 246_00, {note: 'Six nights by the lake'}),
			},
			{daysFromStart: 0, ...card('CREDIT_CARD', 'Lakeland Railway', 'TRAVEL', 48_60)},
			{daysFromStart: 1, ...card('CREDIT_CARD', 'Lakeside Terrace', 'EATING_OUT', 43_50)},
			{daysFromStart: 2, ...card('EVERYDAY', 'Pedalo Hire', 'ENTERTAINMENT', 24_00)},
			{daysFromStart: 3, ...card('CREDIT_CARD', 'Gelateria Sole', 'EATING_OUT', 9_60)},
			{daysFromStart: 4, ...card('CREDIT_CARD', 'The Anchor Grill', 'EATING_OUT', 52_00)},
			{daysFromStart: 6, ...card('CREDIT_CARD', 'Lakeland Railway', 'TRAVEL', 48_60)},
		],
	},
	{
		month: 8,
		starts: {day: 19},
		payments: [
			{
				daysFromStart: 0,
				...card('CREDIT_CARD', 'Open Air Sounds', 'ENTERTAINMENT', 98_00, {note: 'Festival day ticket'}),
			},
			{daysFromStart: 0, ...card('EVERYDAY', 'Street Kitchen', 'EATING_OUT', 24_50)},
		],
	},
	{
		month: 12,
		starts: {day: 9},
		tag: 'Gifts',
		payments: [
			{
				daysFromStart: 0,
				...card('CREDIT_CARD', 'Page & Spine Books', 'SHOPPING', 58_40, {note: 'For Mum and Eli'}),
			},
			{daysFromStart: 3, ...card('CREDIT_CARD', 'Wren Toys', 'SHOPPING', 44_95)},
			{daysFromStart: 7, ...card('CREDIT_CARD', 'Northlight Home', 'SHOPPING', 74_00)},
		],
	},
];
