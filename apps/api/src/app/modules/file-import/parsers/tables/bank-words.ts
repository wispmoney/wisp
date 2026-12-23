type BankWords = {
	pending?: readonly string[];
	pendingEndings?: readonly string[];
	pendingTableTitle?: readonly string[];
	booked?: readonly string[];
	direction?: readonly string[];
	openingBalance?: readonly string[];
	closingBalance?: readonly string[];
	date?: readonly string[];
	dateEndings?: readonly string[];
};

const WORDS_BY_LANGUAGE: Record<string, BankWords> = {
	any: {
		direction: ['+', '-', 'd', 'c', 'dr', 'cr', 'db', 'dbit', 'crdt'],
	},
	da: {
		date: ['dato'],
		dateEndings: ['dato', 'sdag'],
	},
	de: {
		pending: ['vorgemerkt', 'umsatz vorgemerkt', 'offen', 'nicht gebucht', 'in bearbeitung'],
		booked: ['gebucht'],
		direction: ['s', 'h', 'soll', 'haben', 'eingang', 'ausgang'],
		openingBalance: ['anfangssaldo'],
		closingBalance: ['endsaldo'],
		date: ['datum', 'buchung', 'wertstellung', 'valuta'],
		dateEndings: ['datum', 'stag'],
	},
	en: {
		pending: ['pending'],
		booked: ['booked'],
		direction: ['debit', 'credit', 'in', 'out'],
		openingBalance: ['opening balance'],
		closingBalance: ['closing balance'],
		date: ['date', 'created', 'posted', 'completed', 'booking'],
		dateEndings: ['date'],
	},
	es: {
		pending: ['pendiente'],
		pendingTableTitle: ['movimientos pendientes'],
		direction: ['cargo', 'abono'],
		openingBalance: ['saldo inicial'],
		closingBalance: ['saldo final'],
		date: ['fecha', 'valor'],
	},
	et: {
		date: ['kuupäev'],
	},
	fi: {
		date: ['päivämäärä'],
		dateEndings: ['päivä'],
	},
	fr: {
		pending: ['en attente'],
		direction: ['débit', 'crédit'],
		openingBalance: ['solde initial'],
		closingBalance: ['solde final'],
		date: ['date', 'valeur'],
	},
	hu: {
		date: ['dátum', 'dátuma'],
	},
	it: {
		pending: ['in sospeso', 'autorizzato'],
		booked: ['contabilizzato'],
		direction: ['dare', 'avere', 'addebito', 'accredito'],
		openingBalance: ['saldo iniziale'],
		closingBalance: ['saldo finale'],
		date: ['data', 'valuta', 'operaz', 'operazione', 'registrazione', 'contabile'],
	},
	lv: {
		date: ['datums'],
	},
	nl: {
		booked: ['geboekt'],
		direction: ['af', 'bij', 'debet', 'in', 'uit'],
		openingBalance: ['beginsaldo'],
		closingBalance: ['eindsaldo'],
		date: ['datum', 'boeking', 'valuta'],
		dateEndings: ['datum'],
	},
	no: {
		date: ['dato', 'bokført'],
		dateEndings: ['dato'],
	},
	pl: {
		pendingEndings: ['transakcja nierozliczona'],
		direction: ['wn', 'ma', 'uznanie', 'obciążenie'],
		date: ['data'],
	},
	sv: {
		date: ['datum', 'bokfört'],
		dateEndings: ['datum', 'sdag'],
	},
	tr: {
		date: ['tarih'],
	},
};

function wordsFor(kind: keyof BankWords): ReadonlySet<string> {
	return new Set(Object.values(WORDS_BY_LANGUAGE).flatMap((words) => words[kind] ?? []));
}

export const PENDING_WORDS = wordsFor('pending');
export const PENDING_SUFFIXES = [...wordsFor('pendingEndings')];
export const PENDING_TABLE_TITLES = wordsFor('pendingTableTitle');
export const BALANCE_LINE_TEXTS = {opening: wordsFor('openingBalance'), closing: wordsFor('closingBalance')};
export const PLAIN_WORDS: ReadonlySet<string> = new Set([
	...wordsFor('direction'),
	...wordsFor('booked'),
	...PENDING_WORDS,
]);
export const DATE_WORDS = wordsFor('date');
export const DATE_WORD_ENDINGS = [...wordsFor('dateEndings')];
