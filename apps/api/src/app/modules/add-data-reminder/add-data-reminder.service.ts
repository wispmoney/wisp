import {InjectQueue} from '@nestjs/bullmq';
import {Injectable} from '@nestjs/common';
import {InjectRepository} from '@nestjs/typeorm';
import {ADD_DATA_REMINDER_DAYS, holdsBankData} from '@wisp/contracts';
import {Queue} from 'bullmq';
import {IsNull, MoreThan, Repository} from 'typeorm';

import {ConfigurationService} from '@core/config/config.service';
import {KEEP_UPDATED_AT} from '@core/database/keep-updated-at';
import {emailOf} from '@core/demo/demo-locks';
import {EmailService} from '@core/email/email.service';
import {addAccountJob} from '@core/queue/add-account-job';
import {Clock} from '@core/time/clock';
import {Account} from '@modules/account/account.entity';
import {BankAccount} from '@modules/banking/bank-account.entity';
import {BankConnection} from '@modules/banking/bank-connection.entity';

import {addDataReminderEmail} from './add-data-reminder-email';
import {ADD_DATA_REMINDER_QUEUE, SEND_ADD_DATA_REMINDER_JOB} from './add-data-reminder-queue.constants';

export type AddDataReminderJob = {accountId: Account['id']; at: string};

const DELAY_MS = ADD_DATA_REMINDER_DAYS * 24 * 60 * 60 * 1000;

@Injectable()
export class AddDataReminderService {
	constructor(
		@InjectRepository(Account) private readonly accounts: Repository<Account>,
		@InjectRepository(BankConnection) private readonly connections: Repository<BankConnection>,
		@InjectRepository(BankAccount) private readonly bankAccounts: Repository<BankAccount>,
		@InjectQueue(ADD_DATA_REMINDER_QUEUE) private readonly queue: Queue<AddDataReminderJob>,
		private readonly emailService: EmailService,
		private readonly configurationService: ConfigurationService,
		private readonly clock: Clock,
	) {}

	async ask(accountId: Account['id']): Promise<Account> {
		const account = await this.accounts.findOneByOrFail({id: accountId});
		if (account.addDataReminderAt) return account;
		const at = new Date(this.clock.now().getTime() + DELAY_MS);
		await addAccountJob(this.accounts.manager, accountId, () =>
			this.queue.add(SEND_ADD_DATA_REMINDER_JOB, {accountId, at: at.toISOString()}, {delay: DELAY_MS}),
		);
		const unasked = {id: accountId, addDataReminderAt: IsNull()};
		await this.accounts.update(unasked, {...KEEP_UPDATED_AT, addDataReminderAt: at});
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
		await this.emailService.deliverNow(
			{
				to: emailOf(account),
				subject: context.subject,
				template: 'add-data-reminder',
				context,
			},
			accountId,
		);
	}

	private async hasData(accountId: Account['id']): Promise<boolean> {
		const [connections, bankAccounts] = await Promise.all([
			this.connections.findBy({accountId}),
			this.bankAccounts.find({where: {bankConnection: {accountId}}, relations: {bankConnection: true}}),
		]);
		return connections.some(({id, provider, status}) =>
			holdsBankData({
				provider,
				status,
				bankAccounts: bankAccounts.filter(({bankConnection}) => bankConnection.id === id),
			}),
		);
	}
}
