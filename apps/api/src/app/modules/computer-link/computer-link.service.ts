import {Injectable} from '@nestjs/common';

import {ConfigurationService} from '@core/config/config.service';
import {emailOf} from '@core/demo/demo-locks';
import {EmailService} from '@core/email/email.service';
import {Account} from '@modules/account/account.entity';

import {computerLinkEmail} from './computer-link-email';

@Injectable()
export class ComputerLinkService {
	constructor(
		private readonly emailService: EmailService,
		private readonly configurationService: ConfigurationService,
	) {}

	async send(account: Pick<Account, 'id' | 'email'>, bankId: string): Promise<void> {
		const context = computerLinkEmail(bankId, this.configurationService.get('WEB_BASE_URL'));
		await this.emailService.send(
			{to: emailOf(account), subject: context.subject, template: 'computer-link', context},
			account.id,
		);
	}
}
