import {OTHER_BANK_ID} from '@wisp/contracts';

import {addDataReminderEmail} from '../src/app/modules/add-data-reminder/add-data-reminder-email';
import {computerLinkEmail} from '../src/app/modules/computer-link/computer-link-email';

type EmailSample = {typical: object; long: object; bare?: object};

const APP = 'https://app.example.test';
const RESET_TOKEN = '3f2b8c1e-7a54-4d0b-9c66-1e8f0a5d2b47';
const REMINDER_TOKEN = 'x'.repeat(43);
const EMAIL = 'alex@example.test';
const LONG_EMAIL = 'maximiliana-alexandrina.featherstonehaugh.household.accounts@mail.department.example.test';
const LONG_NAME = 'Maximiliana Wolfeschlegelsteinhausenbergerdorff';
const LONG_BANK = 'Example Landesgenossenschaftszentralbank of Upper and Lower Exampleshire';

const linkWith = (path: string, params: Record<string, string>) => `${APP}${path}?${new URLSearchParams(params)}`;

const moment = {time: '12 January 2030 at 09:30 CET', browser: 'Firefox on Linux'};
const longMoment = {time: '12 September 2030 at 09:30 GMT+5:45', browser: 'Samsung Internet on Android 16.0.1'};

const accessToken = (tokenName: string, expiresOn: string | null) => ({
	tokenName,
	expiresOn,
	accessTokensUrl: `${APP}/settings/integrations`,
});

const consent = (bankName: string, consentEndsOn: string) => ({
	subject: `Your ${bankName} connection to Wisp ends soon`,
	bankName,
	consentEndsOn,
	bankConnectionsUrl: `${APP}/accounts`,
});

const syncBroken = (bankName: string, lastSyncDescription: string) => ({
	nextStep: 'Open your bank connections to see if you need to reconnect.',
	subject: `Can't sync ${bankName}`,
	bankName,
	reason: 'Recent syncs failed.',
	lastSyncDescription,
	bankConnectionsUrl: `${APP}/accounts`,
});

const inactive = (email: string, deleteOn: string, last: boolean) => ({
	subject: `Your Wisp account will be deleted on ${deleteOn}`,
	email,
	deleteOn,
	loginUrl: `${APP}/login`,
	last,
});

const reset = (name: string, email: string) => ({
	name,
	resetUrl: linkWith('/reset-password', {email, token: RESET_TOKEN}),
	expiration: '1 hour',
});

const newEmail = (name: string, email: string) => ({
	name,
	verificationUrl: linkWith('/verify-email-change', {email, token: RESET_TOKEN}),
	expiration: '1 hour',
});

const welcome = (name: string | null, email: string) => ({
	name,
	verificationUrl: linkWith('/verify-email', {email, code: '482913'}),
	code: '482913',
	expiration: '1 hour',
});

const importReminder = (account: string, day: number) => ({
	subject: 'Time to import your bank statement',
	account,
	day,
	importUrl: `${APP}/import`,
	turnOffUrl: `${APP}/reminder-off#${REMINDER_TOKEN}`,
});

export const EMAIL_SAMPLES: Record<string, EmailSample> = {
	'access-token-created': {
		typical: {...accessToken('Example laptop', '12 April 2030 at 10:30 CEST'), ...moment},
		long: {...accessToken('W'.repeat(100), null), ...longMoment},
	},
	'account-deleted': {typical: {}, long: {}},
	'bank-consent-expiring': {
		typical: consent('Example Bank', '12 January 2030 at 09:30 CET'),
		long: consent(LONG_BANK, '12 September 2030 at 09:30 GMT+5:45'),
	},
	'bank-sync-broken': {
		typical: syncBroken('Example Bank', 'The last successful sync was on 12 January 2030 at 09:30 CET.'),
		long: syncBroken(LONG_BANK, "It hasn't synced since you connected it."),
	},
	'data-export-ready': {
		typical: {downloadUrl: `${APP}/settings/data`},
		long: {downloadUrl: `${APP}/settings/data`},
	},
	'email-change-attempt': {typical: {email: EMAIL}, long: {email: LONG_EMAIL}},
	'email-changed': {
		typical: {oldEmail: EMAIL, newEmail: 'alex.new@example.test', ...moment},
		long: {oldEmail: LONG_EMAIL, newEmail: `new.${LONG_EMAIL}`, ...longMoment},
	},
	'add-data-reminder': {
		typical: addDataReminderEmail('rabobank', APP),
		long: addDataReminderEmail('volksbanken-raiffeisenbanken', APP),
		bare: addDataReminderEmail(null, APP),
	},
	'computer-link': {
		typical: computerLinkEmail('rabobank', APP),
		long: computerLinkEmail('volksbanken-raiffeisenbanken', APP),
		bare: computerLinkEmail(OTHER_BANK_ID, APP),
	},
	'import-reminder': {
		typical: importReminder('Example Savings', 18),
		long: importReminder(
			'Household savings at Exampleshire Landesgenossenschaftszentralbank for Maximiliana and Alexandrina',
			28,
		),
	},
	'inactive-account-warning': {
		typical: inactive(EMAIL, '12 January 2030', false),
		long: inactive(LONG_EMAIL, '12 September 2030', true),
	},
	'password-changed': {
		typical: {email: EMAIL, ...moment},
		long: {email: LONG_EMAIL, ...longMoment},
	},
	'reset-password': {typical: reset('Alex', EMAIL), long: reset(LONG_NAME, LONG_EMAIL)},
	'sign-up-attempt': {
		typical: {email: EMAIL, loginUrl: `${APP}/login`},
		long: {email: LONG_EMAIL, loginUrl: `${APP}/login`},
	},
	'two-factor-turned-off': {
		typical: {email: EMAIL, ...moment},
		long: {email: LONG_EMAIL, ...longMoment},
	},
	'two-factor-turned-on': {
		typical: {email: EMAIL, ...moment},
		long: {email: LONG_EMAIL, ...longMoment},
	},
	'verify-new-email': {typical: newEmail('Alex', EMAIL), long: newEmail(LONG_NAME, LONG_EMAIL)},
	welcome: {typical: welcome('Alex', EMAIL), long: welcome(LONG_NAME, LONG_EMAIL)},
};
