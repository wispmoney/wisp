import {InjectQueue} from '@nestjs/bullmq';
import {Injectable} from '@nestjs/common';
import {InjectRepository} from '@nestjs/typeorm';
import {ADD_DATA_REMINDER_DAYS} from '@wisp/contracts';
import {Queue} from 'bullmq';
import {In, IsNull, MoreThan, Not, Repository} from 'typeorm';

import {ConfigurationService} from '@core/config/config.service';
import {KEEP_UPDATED_AT} from '@core/database/keep-updated-at';
import {EmailService} from '@core/email/email.service';
import {Clock} from '@core/time/clock';
import {Account} from '@modules/account/account.entity';
import {BankConnection} from '@modules/banking/bank-connection.entity';
import {BANK_CONNECTION_STATUSES} from '@modules/banking/banking-sync.constants';

import {addDataReminderEmail} from './add-data-reminder-email';
import {ADD_DATA_REMINDER_QUEUE, SEND_ADD_DATA_REMINDER_JOB} from './add-data-reminder-queue.constants';

export type AddDataReminderJob = {accountId: Account['id']; at: string};

const DELAY_MS = ADD_DATA_REMINDER_DAYS * 24 * 60 * 60 * 1000;
const WITHOUT_DATA = [
	BANK_CONNECTION_STATUSES.PENDING_AUTHORIZATION,
	BANK_CONNECTION_STATUSES.CANCELLED,
	BANK_CONNECTION_STATUSES.FAILED,
];

@Injectable()
export class AddDataReminderService {
	constructor(
		@InjectRepository(Account) private readonly accounts: Repository<Account>,
		@InjectRepository(BankConnection) private readonly connections: Repository<BankConnection>,
		@InjectQueue(ADD_DATA_REMINDER_QUEUE) private readonly queue: Queue<AddDataReminderJob>,
		private readonly emailService: EmailService,
		private readonly configurationService: ConfigurationService,
		private readonly clock: Clock,
	) {}

	async ask(accountId: Account['id']): Promise<Account> {
		const at = new Date(this.clock.now().getTime() + DELAY_MS);
		const unasked = {id: accountId, addDataReminderAt: IsNull()};
		const {affected} = await this.accounts.update(unasked, {...KEEP_UPDATED_AT, addDataReminderAt: at});
		if (affected) await this.schedule(accountId, at);
		return this.accounts.findOneByOrFail({id: accountId});
	}

	async takeBack(accountId: Account['id']): Promise<Account> {
		const unsent = {id: accountId, addDataReminderAt: MoreThan(this.clock.now())};
		await this.accounts.update(unsent, {...KEEP_UPDATED_AT, addDataReminderAt: null});
		return this.accounts.findOneByOrFail({id: accountId});
	}

	async send({accountId, at}: AddDataReminderJob): Promise<void> {
		const account = await this.accounts.findOneBy({id: accountId, addDataReminderAt: new Date(at)});
		if (!account || (await this.hasData(accountId))) return;
		const context = addDataReminderEmail(account.statementBankId, this.configurationService.get('WEB_BASE_URL'));
		await this.emailService.send(
			{to: account.email, subject: context.subject, template: 'add-data-reminder', context},
			accountId,
			`add-data-reminder:${accountId}:${Date.parse(at)}`,
		);
	}

	private hasData(accountId: Account['id']): Promise<boolean> {
		return this.connections.existsBy({accountId, status: Not(In(WITHOUT_DATA))});
	}

	private async schedule(accountId: Account['id'], at: Date): Promise<void> {
		try {
			await this.queue.add(
				SEND_ADD_DATA_REMINDER_JOB,
				{accountId, at: at.toISOString()},
				{delay: DELAY_MS, removeOnComplete: true},
			);
		} catch (error) {
			await this.accounts.update(
				{id: accountId, addDataReminderAt: at},
				{...KEEP_UPDATED_AT, addDataReminderAt: null},
			);
			throw error;
		}
	}
}
