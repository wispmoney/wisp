import {Injectable, Logger} from '@nestjs/common';

import {EmailService} from '@core/email/email.service';

import {Account} from './account.entity';

export const PASSWORD_CHANGED_SUBJECT = 'Your Wisp password was changed';
export const TWO_FACTOR_TURNED_OFF_SUBJECT = 'Two-factor authentication was turned off for your Wisp account';

/**
 * Notices to the account's address after a security change, always sent. Each is queued after the change is
 * committed, and a queue failure is logged without failing the change.
 */
@Injectable()
export class SecurityEmailService {
	private readonly logger = new Logger(SecurityEmailService.name);

	constructor(private readonly emailService: EmailService) {}

	passwordChanged(account: Pick<Account, 'id' | 'email'>): Promise<void> {
		return this.send(account, PASSWORD_CHANGED_SUBJECT, 'password-changed');
	}

	twoFactorTurnedOff(account: Pick<Account, 'id' | 'email'>): Promise<void> {
		return this.send(account, TWO_FACTOR_TURNED_OFF_SUBJECT, 'two-factor-turned-off');
	}

	private async send(account: Pick<Account, 'id' | 'email'>, subject: string, template: string): Promise<void> {
		try {
			await this.emailService.send(
				{to: account.email, subject, template, context: {email: account.email}},
				account.id,
			);
		} catch {
			this.logger.warn(`The ${template} notice could not be queued.`);
		}
	}
}
