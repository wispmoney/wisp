import {z} from 'zod';

import {type BankImportFormat, bankNameText} from './imports.js';
import {countryCode} from './request-fields.js';

/** A reader for a whole standard file format, as opposed to one bank's built-in CSV or XLSX layout. */
export type BankStandardFormat = Exclude<BankImportFormat, 'csv' | 'mixed'>;

/**
 * `verified`: a built-in reader reads a real export of the bank correctly, row for row (see "Verified bank" in
 * `GLOSSARY.md`). `unverified`: the bank's export menu is known, but its files go to the column mapper.
 */
export const BANK_STATUSES = ['verified', 'unverified'] as const;
export type BankStatus = (typeof BANK_STATUSES)[number];

/**
 * Where a bank's export steps are followed: on its website, in its app, or in `either` the same way. `unstated` when
 * the bank's sources don't say.
 */
export const BANK_EXPORT_PLACES = ['website', 'app', 'either', 'unstated'] as const;
export type BankExportPlace = (typeof BANK_EXPORT_PLACES)[number];

/**
 * How to download the file Wisp reads: short numbered steps in the bank's own menu labels for each place that offers
 * one, and the file to pick.
 */
export type BankExportSteps = Partial<Record<BankExportPlace, readonly string[]>> & {
	/** The bank's website, when Wisp knows its address. */
	address?: string;
	file: string;
};

export type Bank = {
	/** Stable: stored with imports, so never renamed or reused. */
	id: string;
	name: string;
	/** ISO 3166-1 alpha-2; `null` for a bank that serves customers across countries from one app. */
	country: string | null;
	/**
	 * For a bank with no `country`: its home country, whose catalog of connectable banks the picker reads its logo
	 * from. A bank with a `country` uses that.
	 */
	logoCountry?: string;
	status: BankStatus;
	/** The ids of the built-in layouts that read this bank's files; empty for an unverified bank. */
	layouts: readonly string[];
	/** The standard formats verified on this bank's files; empty for an unverified bank. */
	formats: readonly BankStandardFormat[];
	exportSteps: BankExportSteps;
};

/**
 * The banks Wisp knows, verified first, then the researched unverified ones. Menu labels are quoted in the bank's
 * language with an English gloss. Each entry's sources are in `docs/bank-sources.md` of this package.
 */
export const BANK_LIST: readonly Bank[] = [
	{
		id: 'ing-nl',
		name: 'ING',
		country: 'NL',
		status: 'verified',
		layouts: ['ing-nl', 'ing-nl-11', 'ing-en-11', 'ing-en'],
		formats: ['mt940', 'camt053'],
		exportSteps: {
			website: [
				'Log in to Mijn ING on a computer.',
				'Click "Service", then "Overzichten en downloads" (overviews and downloads), then "Af- en bijschrijvingen downloaden" (download debits and credits).',
				'Select the account and the period.',
				'Choose a CSV "Bestandsformaat" (file format), not PDF, and click "Downloaden" (download).',
			],
			app: [
				'In the ING app: open the payment account, tap "Instellingen" (the gear), then "Afschriften downloaden" (download statements).',
			],
			address: 'https://www.ing.nl/',
			file: 'CSV',
		},
	},
	{
		id: 'rabobank',
		name: 'Rabobank',
		country: 'NL',
		status: 'verified',
		layouts: ['rabobank-nl', 'rabobank-en', 'rabobank-creditcard'],
		formats: [],
		exportSteps: {
			website: [
				'Log in to Rabo Online Bankieren.',
				'Open "Maak een transactieoverzicht op maat" (make a custom transaction overview); in English, "Settings" > "Payment accounts" > "Download transactions".',
				'Choose the account, the "Downloadformaat" (download format) and a "Specifieke datumreeks" (specific date range), then download.',
				'For a Rabobank credit card, download its CSV the same way on a computer, up to 15 months back.',
			],
			address: 'https://www.rabobank.nl/',
			file: 'CSV',
		},
	},
	{
		id: 'bunq',
		name: 'bunq',
		country: 'NL',
		status: 'verified',
		layouts: ['bunq-nl', 'bunq-en', 'bunq-en-7', 'bunq-en-7-semicolon'],
		formats: [],
		exportSteps: {
			app: [
				'In the bunq app, tap your profile (top left).',
				'Select "Accounting", then "Export Statement".',
				'Choose the account, the period and CSV.',
				'Tap "Export Statement".',
			],
			website: ['On web.bunq.com: open the account, click the settings icon, then "Export statement".'],
			address: 'https://web.bunq.com/',
			file: 'CSV',
		},
	},
	{
		id: 'knab',
		name: 'Knab',
		country: 'NL',
		status: 'verified',
		layouts: ['knab-nl', 'knab-nl-no-preamble'],
		formats: [],
		exportSteps: {
			unstated: [
				'Log in to the "Persoonlijke Bankomgeving" (personal banking environment).',
				'Click "Betalen" (pay), then "Bij- en afschrijvingen" (debits and credits), then "Zoeken en downloaden" (search and download).',
				'Select the period and click "Downloaden" (download).',
			],
			address: 'https://www.knab.nl/',
			file: 'CSV',
		},
	},
	{
		id: 'asn-bank',
		name: 'ASN Bank (also SNS and RegioBank)',
		country: 'NL',
		status: 'verified',
		layouts: ['asn-nl'],
		formats: [],
		exportSteps: {
			either: [
				'Log in to ASN Online Bankieren or the app.',
				'Open the "Rekeningoverzicht" (account overview) and click "Bij- en afschrijvingen downloaden" (download debits and credits).',
				'Choose the period and the "Bestandsformaat" (file format), then click "Downloaden" (download).',
			],
			address: 'https://www.asnbank.nl/',
			file: 'CSV',
		},
	},
	{
		id: 'triodos-nl',
		name: 'Triodos Bank',
		country: 'NL',
		status: 'verified',
		layouts: ['triodos-nl'],
		formats: [],
		exportSteps: {
			website: [
				'Log in to Internet Bankieren and click "Zelf regelen" (self-service).',
				'Click "Downloads", then "Transacties exporteren" (export transactions).',
				'Select the account, the period and the file type.',
				'Click "Export aanvragen" (request export).',
				'Under "Overzicht van aangevraagde downloads van de afgelopen 2 weken" (downloads requested in the last 2 weeks), click "Download".',
			],
			address: 'https://www.triodos.nl/',
			file: 'CSV',
		},
	},
	{
		id: 'abn-amro',
		name: 'ABN AMRO',
		country: 'NL',
		status: 'verified',
		layouts: [],
		formats: ['abnAmroTxt', 'camt053'],
		exportSteps: {
			website: [
				'In "Internet Bankieren", open "Bij- en afschrijvingen downloaden" (download debits and credits).',
				'Choose the "Rekeninghouder" (account holder) and the "Bestandsformaat" (file format): camt.053 or txt.',
				'Choose a start and end date (up to 18 months back).',
				'Click the download symbol to the left of the account, and save the file.',
			],
			app: [
				'In the ABN AMRO app: "Profiel" > "Rekeningen en betalen" > "Afschriften en jaaroverzicht", then "Soort overzicht" (kind of overview): "Bij- en afschrijvingen".',
			],
			address: 'https://www.abnamro.nl/',
			file: 'CAMT.053 or TXT (not XLS)',
		},
	},
	{
		id: 'handelsbanken-nl',
		name: 'Handelsbanken',
		country: 'NL',
		status: 'verified',
		layouts: [],
		formats: ['mt940', 'camt053'],
		exportSteps: {
			website: [
				'In Handelsbanken internet banking, export your transactions (up to 12 months back) in the file type below.',
			],
			file: 'MT940 or CAMT.053',
		},
	},
	{
		id: 'revolut',
		name: 'Revolut',
		country: null,
		logoCountry: 'LT',
		status: 'verified',
		layouts: [],
		formats: ['revolutCsv', 'revolutXlsx'],
		exportSteps: {
			app: [
				'In the Revolut app, tap "Home" and choose the currency account.',
				'Tap "More (…)", then "Statement".',
				'Choose the timeframe and Excel, then tap "Generate".',
			],
			file: 'Excel',
		},
	},
	{
		id: 'banque-populaire',
		name: 'Banque Populaire',
		country: 'FR',
		status: 'verified',
		layouts: [],
		formats: ['ofx'],
		exportSteps: {
			unstated: [
				'On the account summary, click "Gérer" (manage), then in the account\'s menu "Télécharger les opérations" (download transactions).',
				'Choose the format, the period and the field separator ";".',
				'If "Gérer" is missing: click your name (top right) > "Autres réglages" (other settings), turn on "Fonctionnalités avancées" (advanced features), then start again.',
			],
			file: 'Money (.ofx)',
		},
	},
	{
		id: 'caisse-epargne',
		name: "Caisse d'Épargne",
		country: 'FR',
		status: 'verified',
		layouts: [],
		formats: ['ofx'],
		exportSteps: {
			unstated: [
				'On the account summary, click "Gérer" (manage), then in the account\'s menu "Télécharger les opérations" (download transactions).',
				'Choose the format, the period and the field separator ";".',
				'If "Gérer" is missing: click your name (top right) > "Autres réglages" (other settings), turn on "Fonctionnalités avancées" (advanced features), then start again.',
			],
			file: 'Money (.ofx)',
		},
	},
	{
		id: 'credit-agricole-fr',
		name: 'Crédit Agricole',
		country: 'FR',
		status: 'verified',
		layouts: [],
		formats: ['ofx'],
		exportSteps: {
			unstated: ["In your Crédit Agricole customer area, download your account's transactions as OFX."],
			file: 'OFX',
		},
	},
	{
		id: 'la-banque-postale',
		name: 'La Banque Postale',
		country: 'FR',
		status: 'verified',
		layouts: ['la-banque-postale-fr'],
		formats: ['ofx'],
		exportSteps: {
			website: [
				'In the Espace Client Internet, click "Télécharger le détail" (download the details) in the navigation bar.',
				'Click "Confirmer" (confirm) and check the account shown.',
				'Choose "format OFX", or "tableur CSV" (spreadsheet CSV).',
				'Click "Confirmer" again to download.',
			],
			file: 'format OFX or tableur CSV',
		},
	},
	{
		id: 'lcl',
		name: 'LCL',
		country: 'FR',
		status: 'verified',
		layouts: [],
		formats: ['ofx'],
		exportSteps: {
			unstated: [
				'Open the "Comptes" (accounts) tab, then "Synthèse" (summary).',
				'Select the "date de début" (start date) and "date de fin" (end date).',
				'Select OFX as the "format de fichier" (file format).',
				'Click "Valider" (confirm) to download.',
			],
			file: 'OFX',
		},
	},
	{
		id: 'cic',
		name: 'CIC',
		country: 'FR',
		status: 'verified',
		layouts: [],
		formats: ['ofx'],
		exportSteps: {
			unstated: ["In your CIC customer area, download your account's transactions as OFX."],
			file: 'OFX',
		},
	},
	{
		id: 'gls-bank',
		name: 'GLS Bank',
		country: 'DE',
		status: 'verified',
		layouts: ['atruvia'],
		formats: ['camt053'],
		exportSteps: {
			website: [
				'Log in to GLS Onlinebanking.',
				'Click "Banking&Verträge" (banking and contracts), then "Start".',
				'Select the account and open "Umsätze" (transactions).',
				'Click the arrow icon ("Pfeil").',
				'Choose the file type and the period, up to 24 months back. A TAN may be needed for more than 90 days.',
			],
			file: 'CSV, or CAMT once GLS Bank turns it on for your account when you ask in the "Postfach" (mailbox)',
		},
	},
	{
		id: 'sparkasse',
		name: 'Sparkasse',
		country: 'DE',
		status: 'verified',
		layouts: ['sparkasse-camt-v2', 'sparkasse-mt940', 'sparkasse-creditcard'],
		formats: [],
		exportSteps: {
			website: [
				'Log in to online banking with your "Anmeldename" (login name) and PIN.',
				'In the "Finanzstatus" (financial status), choose the account\'s "Umsatzabfrage" (transaction search).',
				'Choose the period and export the transactions in the file type below.',
			],
			file: 'CSV-CAMT V2 (or CSV-MT940)',
		},
	},
	{
		id: 'volksbanken-raiffeisenbanken',
		name: 'Volksbanken Raiffeisenbanken',
		country: 'DE',
		status: 'verified',
		layouts: ['atruvia'],
		formats: [],
		exportSteps: {
			website: [
				'Log in to OnlineBanking with your VR-NetKey and PIN.',
				"Open the account's transactions.",
				'Click the three grey dots, choose "Export", then CSV.',
			],
			file: 'CSV',
		},
	},
	{
		id: 'ing-de',
		name: 'ING',
		country: 'DE',
		status: 'verified',
		layouts: ['ing-de', 'ing-de-saldo'],
		formats: [],
		exportSteps: {
			unstated: [
				'Open the "Umsatzanzeige" (transaction view) of the account and set the filters you want, up to 390 days back.',
				'Scroll to the bottom and click "Exportieren" (export).',
			],
			file: 'CSV',
		},
	},
	{
		id: 'deutsche-bank',
		name: 'Deutsche Bank',
		country: 'DE',
		status: 'verified',
		layouts: ['deutsche-bank-19', 'deutsche-bank-6', 'deutsche-bank-planer'],
		formats: [],
		exportSteps: {
			unstated: [
				'Open "Finanzübersicht" (financial overview), then "Produkte" (products), then the account.',
				'At the bottom of the "Umsatzliste" (transaction list), click "Herunterladen" (download) and choose "CSV-Datei" (CSV file).',
			],
			file: 'CSV-Datei (not the Excel document)',
		},
	},
	{
		id: 'postbank',
		name: 'Postbank',
		country: 'DE',
		status: 'verified',
		layouts: ['postbank'],
		formats: [],
		exportSteps: {
			website: [
				'Log in to online banking with your access data and BestSign.',
				'Select the account in the "Finanzübersicht" (financial overview).',
				'Click "Filtern" (filter), set "Von" and "Bis" (from and to), then click "Anwenden" (apply).',
				'Download the filtered transactions as CSV.',
			],
			file: 'CSV',
		},
	},
	{
		id: 'commerzbank',
		name: 'Commerzbank',
		country: 'DE',
		status: 'verified',
		layouts: ['commerzbank-8', 'commerzbank-9'],
		formats: [],
		exportSteps: {
			website: [
				"Log in to online banking in a browser (the app cannot export) and open the account's transaction overview.",
				'Click "PDF/CSV" above the list on the right, then "Umsätze exportieren" (export transactions). Optionally tick entries or set filters.',
				'Choose "CSV" and click "Exportieren" (export).',
			],
			file: 'CSV',
		},
	},
	{
		id: 'dkb',
		name: 'DKB',
		country: 'DE',
		status: 'verified',
		layouts: ['dkb'],
		formats: [],
		exportSteps: {
			unstated: [
				'Open the "Umsatzübersicht" (transaction overview) and set the filters you want: the export holds the filtered list.',
				'Click "Exportieren" (export) and choose CSV.',
			],
			file: 'CSV',
		},
	},
	{
		id: 'n26',
		name: 'N26',
		country: null,
		logoCountry: 'DE',
		status: 'verified',
		layouts: ['n26-de', 'n26-en'],
		formats: [],
		exportSteps: {
			website: [
				'On the N26 website (the app offers only PDF statements), go to the Home tab, select the account or Space and open "Downloads".',
				'Under "Account Activity", enter the start and end dates.',
				'Choose "CSV", then click "Download".',
			],
			file: 'CSV',
		},
	},
	{
		id: 'comdirect',
		name: 'comdirect',
		country: 'DE',
		status: 'verified',
		layouts: ['comdirect'],
		formats: [],
		exportSteps: {
			unstated: [
				'Open "Konto & Karte", then "Umsätze" (transactions), up to about 540 days back.',
				'Apply the filter you want, then click "Export als csv" (export as CSV) at the bottom.',
			],
			file: 'CSV',
		},
	},
	{
		id: 'targobank',
		name: 'Targobank',
		country: 'DE',
		status: 'verified',
		layouts: ['targobank'],
		formats: [],
		exportSteps: {
			unstated: [
				'Click "Konten" (accounts), then "Übersicht" (overview), then "Download der Umsätze" (download transactions).',
			],
			file: 'CSV (an Excel file is not read)',
		},
	},
	{
		id: 'sparda-bank',
		name: 'Sparda-Bank',
		country: 'DE',
		status: 'verified',
		layouts: ['sparda-bank'],
		formats: [],
		exportSteps: {
			website: [
				"In online banking, open the account's transaction list and download it as CSV. Downloads may reach back only 30 days.",
			],
			file: 'CSV',
		},
	},
	{
		id: 'vivid-money',
		name: 'Vivid Money',
		country: null,
		logoCountry: 'DE',
		status: 'verified',
		layouts: ['vivid'],
		formats: [],
		exportSteps: {
			app: ['In the Vivid app, open the "Transactions" tab and tap the export button at the top right.'],
			file: 'CSV',
		},
	},
	{
		id: 'intesa-sanpaolo',
		name: 'Intesa Sanpaolo',
		country: 'IT',
		status: 'verified',
		layouts: ['intesa-sanpaolo-it'],
		formats: [],
		exportSteps: {
			either: [
				'Log in to internet banking or the app and open the account movements ("movimenti").',
				'Filter the movements if you want only some of them.',
				'Click "Scarica PDF / Excel" (download PDF or Excel) and choose Excel.',
			],
			file: 'Excel',
		},
	},
	{
		id: 'unicredit-it',
		name: 'UniCredit',
		country: 'IT',
		status: 'verified',
		layouts: ['unicredit-it', 'unicredit-it-two-line-header', 'unicredit-it-balances'],
		formats: [],
		exportSteps: {
			website: [
				'On the UniCredit website, click "Accesso area clienti" (customer area login).',
				'Enter your enrolment code and PIN, and approve in the app if asked.',
				'Click "I miei conti" (my accounts) in the left sidebar and select the account.',
				'Click "Scarica" (download) beside the latest movements.',
				'Choose "EXPORT CSV". The app cannot export the list.',
			],
			file: 'CSV',
		},
	},
	{
		id: 'finecobank',
		name: 'FinecoBank',
		country: 'IT',
		status: 'verified',
		layouts: ['fineco-it', 'fineco-it-value-date', 'fineco-it-xlsx'],
		formats: [],
		exportSteps: {
			website: [
				"Log in to Fineco on the web and open your current account's movements.",
				'Use the filter to choose the period, up to 4 years back.',
				"Download the movements as a file. Fineco's help does not describe the download.",
			],
			file: 'CSV or Excel (.xlsx)',
		},
	},
	{
		id: 'credit-agricole-it',
		name: 'Crédit Agricole Italia',
		country: 'IT',
		status: 'verified',
		layouts: ['credit-agricole-it'],
		formats: [],
		exportSteps: {
			website: [
				'Log in to online banking and open the account movements.',
				"Choose the period and download the movements as a file. The bank's help does not describe the download.",
			],
			file: 'CSV',
		},
	},
	{
		id: 'popolare-sondrio',
		name: 'Banca Popolare di Sondrio',
		country: 'IT',
		status: 'verified',
		layouts: ['popolare-sondrio-it'],
		formats: [],
		exportSteps: {
			unstated: [
				"Banca Popolare di Sondrio's online services moved to BPER's digital services in April 2026: log in there.",
				'Open the account movements and choose the period.',
				"Download the movements as a file. Neither bank's help describes the download.",
			],
			file: 'CSV',
		},
	},
	{
		id: 'raiffeisen-at',
		name: 'Raiffeisen',
		country: 'AT',
		status: 'verified',
		layouts: ['raiffeisen-at-elba'],
		formats: [],
		exportSteps: {
			unstated: [
				'In Mein ELBA, open "Kontostand & Umsätze" (balance and transactions), then "Umsätze" (transactions).',
				'Use "Umsätze suchen und Umsatzübersicht exportieren" (search transactions and export the overview) to filter the period.',
				'Download the list as CSV.',
			],
			file: 'CSV',
		},
	},
	{
		id: 'ing-at',
		name: 'ING',
		country: 'AT',
		status: 'verified',
		layouts: ['ing-at'],
		formats: [],
		exportSteps: {
			website: [
				"Log in to ING online banking on the web and open the account's transactions.",
				"Choose the period and download the transactions as CSV. ING's help does not describe the download.",
			],
			file: 'CSV',
		},
	},
	{
		id: 'oberbank',
		name: 'Oberbank',
		country: 'AT',
		status: 'verified',
		layouts: ['oberbank-at'],
		formats: [],
		exportSteps: {
			unstated: [
				"Log in to the Oberbank customer portal and open the account's transactions.",
				"Export them as CSV. Oberbank's help describes the export for business customers only.",
			],
			file: 'CSV',
		},
	},
	{
		id: 'easybank',
		name: 'easybank',
		country: 'AT',
		status: 'verified',
		layouts: ['easybank-at', 'easybank-at-creditcard'],
		formats: [],
		exportSteps: {
			unstated: [
				'In easy eBanking, go to "Finanzübersicht" (financial overview).',
				'Open "Umsatzanzeige" (transaction view) and search or filter the period.',
				'Export as CSV. The file holds every transaction the search finds, not only those on screen.',
				"You can also import an easybank credit card's CSV file; easybank's help does not describe its download.",
			],
			file: 'CSV',
		},
	},
	{
		id: 'kbc',
		name: 'KBC',
		country: 'BE',
		status: 'verified',
		layouts: ['kbc-be', 'kbc-be-creditcard'],
		formats: [],
		exportSteps: {
			unstated: [
				'In KBC Touch, go to "Betalen" (payments), then "Zoeken en Rapporten" (search and reports).',
				"Search the account's transactions for the period you want.",
				'Click "Downloaden" (download) and choose CSV, not PDF.',
				"You can also import a KBC credit card's CSV file; KBC's pages do not describe its download.",
			],
			file: 'CSV',
		},
	},
	{
		id: 'belfius',
		name: 'Belfius',
		country: 'BE',
		status: 'verified',
		layouts: ['belfius-be'],
		formats: [],
		exportSteps: {
			unstated: [
				'In Belfius Direct Net, choose the account and, if you like, search criteria to narrow the dates.',
				'Click "Exporteren" (export) below the transaction table.',
				'Choose CSV, then click "Exporteren" again.',
			],
			file: 'CSV',
		},
	},
	{
		id: 'ing-be',
		name: 'ING',
		country: 'BE',
		status: 'verified',
		layouts: ['ing-be'],
		formats: [],
		exportSteps: {
			website: [
				"Log in to ING Home'Bank on a computer and open the account's transactions.",
				"Choose the period and download the transactions as CSV. ING Belgium's help does not describe the download.",
			],
			file: 'CSV',
		},
	},
	{
		id: 'bnp-paribas-fortis',
		name: 'BNP Paribas Fortis',
		country: 'BE',
		status: 'verified',
		layouts: ['bnp-paribas-fortis-be', 'bnp-paribas-fortis-be-fr'],
		formats: [],
		exportSteps: {
			website: [
				"Log in to BNP Paribas Fortis online banking on a computer and open the account's transactions.",
				"Download the transactions as CSV. BNP Paribas Fortis's help describes downloads for business customers only.",
			],
			file: 'CSV',
		},
	},
	{
		id: 'mbank',
		name: 'mBank',
		country: 'PL',
		status: 'verified',
		layouts: ['mbank-pl'],
		formats: [],
		exportSteps: {
			unstated: [
				'Open the account\'s transaction history ("Historia operacji").',
				'Select the transactions you want, or leave all selected.',
				'Click "Eksportuj listę" (export list) and choose CSV.',
			],
			file: 'CSV',
		},
	},
	{
		id: 'aib',
		name: 'AIB',
		country: 'IE',
		status: 'verified',
		layouts: ['aib-ie'],
		formats: [],
		exportSteps: {
			website: [
				'Log in to AIB Internet Banking.',
				'Open the historical transactions search and choose the period, up to two years back.',
				'Click "Export" on the results page and save the CSV file.',
			],
			file: 'CSV',
		},
	},
	{
		id: 'nordea-se',
		name: 'Nordea',
		country: 'SE',
		status: 'verified',
		layouts: ['nordea-se'],
		formats: [],
		exportSteps: {
			website: [
				'Log in to the netbank ("nätbanken") on the web; the app cannot export.',
				'Open the account and choose the period ("datumperiod").',
				'Click "CSV (Excel)".',
			],
			file: 'CSV',
		},
	},
	{
		id: 'handelsbanken-se',
		name: 'Handelsbanken',
		country: 'SE',
		status: 'verified',
		layouts: ['handelsbanken-se'],
		formats: [],
		exportSteps: {
			website: [
				"In Handelsbanken's internet bank on a computer, open the account's transactions and choose the period.",
				"Export them as Excel (.xlsx). Handelsbanken's help does not describe the export.",
			],
			file: 'Excel (.xlsx)',
		},
	},
	{
		id: 'boursobank',
		name: 'BoursoBank',
		country: 'FR',
		status: 'unverified',
		layouts: [],
		formats: [],
		exportSteps: {
			unstated: [
				'Click the account.',
				'Choose the period and click "Rechercher" (search).',
				'Below the results, click "Exporter en Format CSV" (export in CSV format).',
			],
			file: 'CSV',
		},
	},
	{
		id: 'societe-generale',
		name: 'Société Générale',
		country: 'FR',
		status: 'unverified',
		layouts: [],
		formats: [],
		exportSteps: {
			unstated: [
				'Log in to your Espace Client.',
				'Open "Téléchargement" (download) and choose "Relevé de compte CSV" (account statement, CSV).',
			],
			file: 'CSV',
		},
	},
	{
		id: 'santander-es',
		name: 'Santander',
		country: 'ES',
		status: 'unverified',
		layouts: [],
		formats: [],
		exportSteps: {
			website: [
				'Enter "Acceso clientes" (customer login) with your ID document and access key.',
				'Select the account.',
				'Filter with the magnifier ("lupa") for the period you want, up to two years back.',
				'Click the vertical-arrow icon and download as Excel.',
			],
			app: [
				'In the app: "Posición Global" (global position) > the account > "Filtros" (filters) > "Descargar" (download).',
			],
			file: 'Excel (.xls or .xlsx)',
		},
	},
	{
		id: 'abanca',
		name: 'Abanca',
		country: 'ES',
		status: 'unverified',
		layouts: [],
		formats: [],
		exportSteps: {
			website: [
				'On a computer, log in to your "banca electrónica" (online banking). The mobile app exports Excel instead.',
				'Open "Cuentas" (accounts).',
				'Choose the period, and "Microsoft Money OFX" as the format, then download.',
			],
			file: 'Microsoft Money OFX',
		},
	},
	{
		id: 'ing-slaski',
		name: 'ING Bank Śląski',
		country: 'PL',
		status: 'unverified',
		layouts: [],
		formats: [],
		exportSteps: {
			unstated: [
				"Open the account's transaction list.",
				'Click the download icon at the top right of the list and choose CSV, up to 12 months back.',
			],
			file: 'CSV',
		},
	},
	{
		id: 'pekao',
		name: 'Pekao',
		country: 'PL',
		status: 'unverified',
		layouts: [],
		formats: [],
		exportSteps: {
			unstated: [
				'Open the "LISTA OPERACJI" (operations list) of the account or credit card.',
				'Use the download-and-save option for the history and choose CSV. One file holds at most 1,500 transactions.',
			],
			file: 'CSV',
		},
	},
	{
		id: 'pko-bp',
		name: 'PKO Bank Polski',
		country: 'PL',
		status: 'unverified',
		layouts: [],
		formats: [],
		exportSteps: {
			unstated: [
				"In iPKO, open the account's transaction history and choose the period, up to 12 months.",
				"Download it as CSV. PKO's pages for private customers do not describe the download.",
			],
			file: 'CSV',
		},
	},
	{
		id: 'santander-pl',
		name: 'Santander Bank Polska',
		country: 'PL',
		status: 'unverified',
		layouts: [],
		formats: [],
		exportSteps: {
			website: [
				"In Santander internet banking, open the account's transactions.",
				"Export them as CSV, up to three months at a time. Santander's pages do not describe the export.",
			],
			file: 'CSV',
		},
	},
	{
		id: 'bank-of-ireland',
		name: 'Bank of Ireland',
		country: 'IE',
		status: 'unverified',
		layouts: [],
		formats: [],
		exportSteps: {
			website: [
				'Open "365 online" on the web (the mobile apps cannot export) and choose the account.',
				'Click "Export your transaction history", up to 12 months back.',
				'Complete the on-screen prompts. Credit card transactions cannot be exported.',
			],
			file: 'CSV',
		},
	},
];

/** How to download a file at a bank the list does not name. */
export const OTHER_BANK_EXPORT_STEPS: readonly string[] = [
	"Log in on your bank's website and open your account's transactions.",
	'Look for "Download" or "Export", usually above the list.',
	'Choose the longest period your bank allows.',
	"Choose CAMT.053, MT940 or OFX if you can. CSV and Excel work too. PDF doesn't.",
];

/** The pick for a bank the list does not name ("Another bank"); no bank in `BANK_LIST` takes this id. */
export const OTHER_BANK_ID = 'other';

/**
 * The bank a user picked before importing, sent as the optional multipart text field `bankId` of
 * `POST /bank-imports` and `POST /bank-imports/layout-proposals`: a `BANK_LIST` id or `OTHER_BANK_ID`. Any other value
 * is refused (400). The import records it, and a layout confirmed from the proposal keeps it.
 */
export type BankImportPickedBank = {bankId?: string};

/** A bank's name without what the list adds in brackets ("ASN Bank" for "ASN Bank (also SNS and RegioBank)"). */
export const bankShortName = ({name}: Pick<Bank, 'name'>) => name.replace(/\s*\(.*\)$/, '');

/** Whether `id` is a bank the user may pick: one in `BANK_LIST`, or `OTHER_BANK_ID`. */
export function isPickableBankId(id: string): boolean {
	return id === OTHER_BANK_ID || BANK_LIST.some((bank) => bank.id === id);
}

/** The kinds of file a bank may offer, as a "Tell us your bank" request names them. */
export const BANK_REQUEST_FILE_TYPES = ['csv', 'excel', 'camt', 'mt940', 'ofx', 'qif', 'pdf'] as const;
export type BankRequestFileType = (typeof BANK_REQUEST_FILE_TYPES)[number];
/** The kinds of file a stored request may name. `other` stands only in stored requests: a new one can't send it. */
export type StoredBankRequestFileType = BankRequestFileType | 'other';

/** Whether a request says PDF is the only file the bank offers. */
export function isPdfOnly(fileTypes: readonly StoredBankRequestFileType[]): boolean {
	return fileTypes.length === 1 && fileTypes[0] === 'pdf';
}

/** The longest bank name a request may carry. */
export const BANK_REQUEST_MAX_NAME_LENGTH = 60;
/** The requests one user may send in 24 hours; more are refused with 429. */
export const BANK_REQUEST_MAX_PER_DAY = 5;

/**
 * `POST /bank-imports/bank-requests` (204, no body): asks Wisp to read a bank's files. No file is sent and no reply
 * follows.
 */
export const createBankRequestSchema = z.object({
	/** 1 to `BANK_REQUEST_MAX_NAME_LENGTH` characters once control characters are spaces and spacing is cut and collapsed. */
	bankName: bankNameText(BANK_REQUEST_MAX_NAME_LENGTH),
	/** ISO 3166-1 alpha-2, upper case. */
	country: countryCode(),
	/** Each once; empty when the user named none. */
	fileTypes: z
		.array(z.enum(BANK_REQUEST_FILE_TYPES))
		.refine((types) => new Set(types).size === types.length, 'Must not repeat a file type.'),
});
export type CreateBankRequest = z.output<typeof createBankRequestSchema>;

/** Why `GET /bank-connections/aspsps/logos/:country/:name` answered 404: Wisp has no logo for that bank. */
export type BankLogoErrorCode = 'bank_logo_not_found';

export const BANK_LOGO_ERROR_MESSAGES: Record<BankLogoErrorCode, string> = {
	bank_logo_not_found: "Couldn't find this bank's logo.",
};
