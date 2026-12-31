import {ISendMailOptions, MailerService} from '@nestjs-modules/mailer';
import {Injectable} from '@nestjs/common';
import {randomUUID} from 'node:crypto';

import {ConfigurationService} from '@core/config/config.service';
import {DemoLocks} from '@core/demo/demo-locks';

export type EmailOptions = Omit<ISendMailOptions, 'to'> & {to: string};
export type AccountEmail = EmailOptions & {accountId: string};
export type OperatorEmail = {subject: string; text: string; accountId?: undefined};

const NO_AUTOMATIC_REPLY_HEADERS = {
	'Auto-Submitted': 'auto-generated',
	'X-Auto-Response-Suppress': 'OOF, AutoReply',
};

@Injectable()
export class EmailDeliveryService {
	constructor(
		private readonly mailer: MailerService,
		private readonly demoLocks: DemoLocks,
		private readonly configurationService: ConfigurationService,
	) {}

	async toAccount({accountId, ...options}: AccountEmail): Promise<void> {
		await this.demoLocks.ensureRealAccount(accountId);
		await this.deliver(options);
	}

	async toOperator({subject, text}: OperatorEmail): Promise<void> {
		const to = this.configurationService.get('OPERATOR_ALERT_EMAIL');
		if (to) await this.deliver({to, subject, text});
	}

	private async deliver(options: EmailOptions): Promise<void> {
		await this.mailer.sendMail({
			...options,
			// Email clients: Gmail groups emails with the same subject into one conversation unless their References differ.
			references: `<${randomUUID()}@wispmoney.com>`,
			headers: NO_AUTOMATIC_REPLY_HEADERS,
		});
	}
}
