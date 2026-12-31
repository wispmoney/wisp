import {MailerModule, type MailerOptions} from '@nestjs-modules/mailer';
import {HandlebarsAdapter} from '@nestjs-modules/mailer/adapters/handlebars.adapter';
import {BullModule} from '@nestjs/bullmq';
import {Module} from '@nestjs/common';
import {type HtmlToTextOptions, convert} from 'html-to-text';
import {join} from 'path';

import {ConfigurationService} from '@core/config/config.service';
import {createWebUrl} from '@core/config/web-url';
import {DemoLocksModule} from '@core/demo/demo-locks.module';
import {EMAIL_QUEUE} from '@core/queue/queue.constants';

import {EMAIL_COLOURS} from './email-colours';
import {EmailDeliveryService} from './email-delivery.service';
import {EmailProcessor} from './email.processor';
import {EmailService} from './email.service';

const DEFAULT_EMAIL_FROM = '"Wisp" <no-reply@localhost>';
const EMAIL_HEADER_IMAGE_PATH = '/email-header.png';
const OFFICIAL_ADDRESSES_PATH = '/help#official-addresses';

// Email clients: a wide inbox list fills the preview with body text unless enough blanks follow the preview line.
const PREHEADER_PADDING = '\u034f\u200c\u00a0'.repeat(200);

const PLAIN_TEXT_OPTIONS: HtmlToTextOptions = {
	wordwrap: false,
	selectors: [
		// Mailpit: writes links in its derived text in this format.
		{selector: 'a', options: {linkBrackets: ['( ', ' )']}},
		{selector: 'h1', options: {uppercase: false}},
		{selector: 'h2', options: {uppercase: false}},
		{selector: 'table', format: 'block'},
		{selector: 'tr', format: 'block'},
		{selector: 'td', format: 'block'},
		{selector: '.email-preheader', format: 'skip'},
		{selector: '.email-copy-link', format: 'skip'},
		{selector: 'img', format: 'skip'},
	],
};

const TITLE_LETTER_WIDTH = 15;
const PAGE_SIDES = 40;

const keepTitleEndTogether = (html: string) => {
	const [end] = /[^\s<>]+\s+[^\s<>]+(?=<\/h1>)/.exec(html) ?? [];
	if (!end) return html;
	const widthItNeeds = end.length * TITLE_LETTER_WIDTH + PAGE_SIDES;
	const letsGo = `<style>@media (max-width: ${widthItNeeds}px) { .email-title-end { display: inline !important; } }</style>`;
	return html
		.replace(`${end}</h1>`, () => `<span class="email-title-end" style="display:inline-block;">${end}</span></h1>`)
		.replace('</head>', () => `${letsGo}</head>`);
};

// Handlebars: the mailer's adapter reads `template` and `context`, and fills `html` with the rendered template.
type TemplatedMail = {data: {template?: string; context?: object; html?: string; text?: string}};

class EmailTemplateAdapter extends HandlebarsAdapter {
	override compile(mail: TemplatedMail, callback: (error?: Error) => void, mailerOptions: MailerOptions) {
		super.compile(
			mail,
			(error?: Error) => {
				let failure = error;
				if (!failure && mail.data.html) {
					try {
						mail.data.text = convert(mail.data.html, PLAIN_TEXT_OPTIONS);
						mail.data.html = keepTitleEndTogether(mail.data.html);
					} catch (conversionError) {
						failure = conversionError as Error;
					}
				}
				callback(failure);
			},
			mailerOptions,
		);
	}
}

export const createMailerOptions = (config: ConfigurationService) => {
	const host = config.get('EMAIL_HOST');
	const username = config.get('EMAIL_USERNAME');
	const password = config.get('EMAIL_PASSWORD');
	const auth = username && password ? {user: username, pass: password} : undefined;
	const replyTo = config.get('EMAIL_REPLY_TO');
	const webBaseUrl = config.get('WEB_BASE_URL');

	return {
		transport: {
			host,
			port: config.get('EMAIL_PORT'),
			secure: config.get('EMAIL_SECURE'),
			requireTLS: config.get('EMAIL_REQUIRE_TLS'),
			...(auth ? {auth} : {}),
		},
		defaults: {from: config.get('EMAIL_FROM') ?? DEFAULT_EMAIL_FROM, ...(replyTo ? {replyTo} : {})},
		template: {
			dir: join(__dirname, 'templates'),
			// css-inline: drops the <style> block after inlining unless told to keep it.
			adapter: new EmailTemplateAdapter(undefined, {inlineCssOptions: {keepStyleTags: true}}),
			options: {strict: true},
		},
		options: {
			partials: {
				dir: join(__dirname, 'templates/partials'),
				options: {strict: true},
			},
			data: {
				...EMAIL_COLOURS,
				preheaderPadding: PREHEADER_PADDING,
				headerImageUrl: createWebUrl(EMAIL_HEADER_IMAGE_PATH, webBaseUrl),
				officialAddressesUrl: createWebUrl(OFFICIAL_ADDRESSES_PATH, webBaseUrl),
			},
		},
	};
};

@Module({
	imports: [
		MailerModule.forRootAsync({
			inject: [ConfigurationService],
			useFactory: createMailerOptions,
		}),
		BullModule.registerQueue({name: EMAIL_QUEUE}),
		DemoLocksModule,
	],
	providers: [EmailService, EmailDeliveryService, EmailProcessor],
	exports: [EmailService],
})
export class EmailModule {}
