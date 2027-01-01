import {Injectable, Logger} from '@nestjs/common';
import type {PersonalAccessToken} from '@wisp/contracts';

import {ConfigurationService} from '@core/config/config.service';
import {createWebUrl} from '@core/config/web-url';
import {emailOf} from '@core/demo/demo-locks';
import {EmailService} from '@core/email/email.service';
import {knownBrowserName} from '@core/session/user-agent';
import {formatDateTime} from '@core/time/format-date-time';

import {Account} from './account.entity';

export const EMAIL_CHANGED_SUBJECT = 'Your Wisp email was changed';
export const PASSWORD_CHANGED_SUBJECT = 'Your Wisp password was changed';
export const ACCESS_TOKEN_CREATED_SUBJECT = 'An access token was created for your Wisp account';
export const TWO_FACTOR_TURNED_ON_SUBJECT = 'Two-factor authentication was turned on for your Wisp account';
export const TWO_FACTOR_TURNED_OFF_SUBJECT = 'Two-factor authentication was turned off for your Wisp account';

type Recipient = Pick<Account, 'id' | 'email' | 'timeZone'>;

@Injectable()
export class SecurityEmailService {
	private readonly logger = new Logger(SecurityEmailService.name);

	constructor(
		private readonly emailService: EmailService,
		private readonly configurationService: ConfigurationService,
	) {}

	accessTokenCreated(
		account: Recipient,
		{name, expiresAt}: Pick<PersonalAccessToken, 'name' | 'expiresAt'>,
		userAgent: string | undefined,
	): Promise<void> {
		return this.send(account, userAgent, ACCESS_TOKEN_CREATED_SUBJECT, 'access-token-created', {
			tokenName: name,
			expiresOn: expiresAt && formatDateTime(new Date(expiresAt), account.timeZone),
			accessTokensUrl: createWebUrl('/settings/integrations', this.configurationService.get('WEB_BASE_URL')),
		});
	}

	emailChanged(previous: Recipient, newEmail: string, userAgent: string | undefined) {
		return this.send(previous, userAgent, EMAIL_CHANGED_SUBJECT, 'email-changed', {
			oldEmail: previous.email,
			newEmail,
		});
	}

	passwordChanged(account: Recipient, userAgent: string | undefined): Promise<void> {
		return this.send(account, userAgent, PASSWORD_CHANGED_SUBJECT, 'password-changed', {email: account.email});
	}

	twoFactorTurnedOn(account: Recipient, userAgent: string | undefined): Promise<void> {
		return this.send(account, userAgent, TWO_FACTOR_TURNED_ON_SUBJECT, 'two-factor-turned-on', {
			email: account.email,
		});
	}

	twoFactorTurnedOff(account: Recipient, userAgent: string | undefined): Promise<void> {
		return this.send(account, userAgent, TWO_FACTOR_TURNED_OFF_SUBJECT, 'two-factor-turned-off', {
			email: account.email,
		});
	}

	private async send(
		account: Recipient,
		userAgent: string | undefined,
		subject: string,
		template: string,
		details: object,
	): Promise<void> {
		try {
			const time = formatDateTime(new Date(), account.timeZone);
			const context = {...details, time, browser: knownBrowserName(userAgent)};
			await this.emailService.send({to: emailOf(account), subject, template, context}, account.id);
		} catch {
			this.logger.warn(`The ${template} notice could not be queued.`);
		}
	}
}
