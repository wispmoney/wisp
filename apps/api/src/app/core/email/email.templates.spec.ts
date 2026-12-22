import {ConfigurationService} from '@core/config/config.service';

import {EMAIL_SAMPLES} from '../../../../scripts/email-samples';
import {createMailerOptions} from './email.module';

const WEB_BASE_URL = 'https://app.example.test';
const mailerOptions = createMailerOptions({
	get: (key: string) => (key === 'WEB_BASE_URL' ? WEB_BASE_URL : undefined),
} as unknown as ConfigurationService);

const renderEmailTemplate = (template: string, context: object) =>
	new Promise<{html: string; text: string}>((resolvePromise, reject) => {
		const mail: {data: {template: string; context: object; html?: string; text?: string}} = {
			data: {template, context},
		};
		mailerOptions.template.adapter.compile(
			mail,
			(error?: Error) =>
				error ? reject(error) : resolvePromise({html: mail.data.html ?? '', text: mail.data.text ?? ''}),
			mailerOptions,
		);
	});

describe('Plain-text version of an email', () => {
	it.each(Object.entries(EMAIL_SAMPLES))(
		'%s has each link of the designed email once',
		async (template, {typical}) => {
			const {html, text} = await renderEmailTemplate(template, typical);

			const links = new Set(
				[...html.matchAll(/href="([^"]+)"/g)].map(([, link]) => link.replaceAll('&amp;', '&')),
			);
			const timesInText = [...links].map((link) => [link, text.split(link).length - 1]);
			expect(timesInText).toEqual([...links].map((link) => [link, 1]));
		},
	);

	it('reads as the designed email does, without its preview line and copy link', async () => {
		const {text} = await renderEmailTemplate('reset-password', {
			name: 'Example User',
			resetUrl: `${WEB_BASE_URL}/reset-password?email=example%40example.test&token=synthetic`,
			expiration: '1 hour',
		});

		expect(text).toBe(
			[
				'Reset your Wisp password',
				'You asked to reset your Wisp password. Use the button below to choose a new one.',
				`Reset password ( ${WEB_BASE_URL}/reset-password?email=example%40example.test&token=synthetic )`,
				'This link expires in 1 hour.',
				"If you didn't ask for this, you can ignore this email. Your password stays the same.",
				'Wisp sent this email about your account. Questions? Email support@wispmoney.com.',
				`Wisp's official addresses ( ${WEB_BASE_URL}/help#official-addresses )`,
			].join('\n\n'),
		);
	});
});

describe('Preview of an email in the inbox list', () => {
	it('shows only the preview line, however wide the list is', async () => {
		const {html} = await renderEmailTemplate('welcome', EMAIL_SAMPLES.welcome.typical);

		const bodyText = html
			.slice(html.indexOf('<body'))
			.replace(/<!--[\s\S]*?-->|<[^>]+>/g, '')
			.replace(/[ \t\n]+/g, ' ')
			.replace(/&nbsp;/g, '\u00a0')
			.trim();
		const widestPreview = bodyText.slice(0, 500);
		expect(widestPreview.replace(/[\u034f\u200c\u00a0]+/g, '').trim()).toBe(
			'Your Wisp code is 482913. It expires in 1 hour.',
		);
	});
});

describe('Security email queued without a time or browser', () => {
	it.each([
		['password-changed', {email: 'example@example.test'}, 'and your other devices were logged out.'],
		['two-factor-turned-off', {email: 'example@example.test'}, 'now asks only for the password.'],
		['email-changed', {oldEmail: 'old@example.test', newEmail: 'new@example.test'}, 'instead of old@example.test.'],
	])('%s says what happened and leaves both out', async (template, context, whatHappened) => {
		const {text} = await renderEmailTemplate(template, context);

		expect(text).toContain(`${whatHappened}\n\nIf this wasn't you`);
	});
});
