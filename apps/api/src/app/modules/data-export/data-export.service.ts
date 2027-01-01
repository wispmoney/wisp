import {InjectQueue} from '@nestjs/bullmq';
import {Injectable, Logger, OnModuleInit} from '@nestjs/common';
import {InjectRepository} from '@nestjs/typeorm';
import {
	DATA_EXPORT_ERROR_MESSAGES,
	DATA_EXPORT_VALID_HOURS,
	type DataExport as DataExportResponse,
} from '@wisp/contracts';
import {Queue} from 'bullmq';
import {DataSource, Repository} from 'typeorm';

import {ConfigurationService} from '@core/config/config.service';
import {emailOf} from '@core/demo/demo-locks';
import {EmailService} from '@core/email/email.service';
import {WispError} from '@core/errors/wisp.error';
import {bootstrapJobScheduler} from '@core/queue/job-scheduler';
import {Clock} from '@core/time/clock';
import {Account} from '@modules/account/account.entity';
import {AccountService} from '@modules/account/account.service';
import {TwoFactorService} from '@modules/account/two-factor.service';

import {buildDataExport} from './data-export-contents';
import {
	BUILD_DATA_EXPORT_JOB,
	DATA_EXPORT_CLEANUP_SCHEDULER_ID,
	DATA_EXPORT_QUEUE,
	REMOVE_EXPIRED_DATA_EXPORTS_JOB,
} from './data-export-queue.constants';
import {DataExport} from './data-export.entity';
import {writeZip} from './zip-writer';

export const DATA_EXPORT_READY_SUBJECT = 'Your Wisp data is ready to download';
const dataExportError = WispError.family(DATA_EXPORT_ERROR_MESSAGES);
const VALID_MS = DATA_EXPORT_VALID_HOURS * 60 * 60 * 1000;
const BUILDING_FOR_AT_MOST_MS = 60 * 60 * 1000;

export type DataExportJobData = {exportId: string};

@Injectable()
export class DataExportService implements OnModuleInit {
	private readonly logger = new Logger(DataExportService.name);

	constructor(
		@InjectRepository(DataExport) private readonly repository: Repository<DataExport>,
		@InjectQueue(DATA_EXPORT_QUEUE) private readonly queue: Queue<DataExportJobData | Record<string, never>>,
		private readonly dataSource: DataSource,
		private readonly accountService: AccountService,
		private readonly twoFactorService: TwoFactorService,
		private readonly emailService: EmailService,
		private readonly configurationService: ConfigurationService,
		private readonly clock: Clock,
	) {}

	async onModuleInit(): Promise<void> {
		await bootstrapJobScheduler(
			this.queue,
			{
				schedulerId: DATA_EXPORT_CLEANUP_SCHEDULER_ID,
				jobName: REMOVE_EXPIRED_DATA_EXPORTS_JOB,
				pattern: '15 * * * *',
			},
			{enabled: true, configurationService: this.configurationService, logger: this.logger},
		);
	}

	async request(
		accountId: Account['id'],
		password: string,
		twoFactorCode: string | undefined,
	): Promise<DataExportResponse> {
		const account = await this.accountService.findById(accountId);
		await this.twoFactorService.confirmIdentity(account, password, twoFactorCode);
		const now = this.clock.now();
		const building = await this.repository.findOne({
			where: {accountId, status: 'building'},
			order: {createdAt: 'DESC'},
		});
		if (building && now.getTime() - building.createdAt.getTime() < BUILDING_FOR_AT_MOST_MS)
			return toResponse(building);

		const created = await this.dataSource.transaction(async (manager) => {
			await manager.delete(DataExport, {accountId});
			return manager.save(manager.create(DataExport, {accountId, status: 'building', expiresAt: null}));
		});
		await this.queue.add(
			BUILD_DATA_EXPORT_JOB,
			{exportId: created.id},
			{jobId: `data-export-${created.id}`, attempts: 3, backoff: {type: 'exponential', delay: 5_000}},
		);
		return toResponse(created);
	}

	async latest(accountId: Account['id']): Promise<DataExportResponse | null> {
		const latest = await this.repository.findOne({where: {accountId}, order: {createdAt: 'DESC'}});
		if (!latest || this.expired(latest)) return null;
		return toResponse(latest);
	}

	async file(accountId: Account['id'], exportId: DataExport['id']): Promise<{content: Buffer; createdAt: Date}> {
		const found = await this.repository
			.createQueryBuilder('export')
			.addSelect('export.content')
			.where('export.id = :exportId AND export.accountId = :accountId', {exportId, accountId})
			.andWhere(`export.status = 'ready'`)
			.getOne();
		if (!found?.content || this.expired(found)) throw dataExportError(404, 'data_export_not_found');
		return {content: found.content, createdAt: found.createdAt};
	}

	async build(exportId: DataExport['id']): Promise<void> {
		const pending = await this.repository.findOneBy({id: exportId, status: 'building'});
		if (!pending) return;
		const now = this.clock.now();
		const content = await writeZip(await buildDataExport(this.dataSource, pending.accountId, now));
		const result = await this.repository.update(
			{id: exportId, status: 'building'},
			{status: 'ready', content, expiresAt: new Date(now.getTime() + VALID_MS)},
		);
		if (!result.affected) return;
		const account = await this.accountService.findById(pending.accountId).catch(() => null);
		if (account) await this.sendReadyEmail(account);
	}

	async markFailed(exportId: DataExport['id']): Promise<void> {
		await this.repository.update({id: exportId, status: 'building'}, {status: 'failed'});
	}

	async removeExpired(): Promise<number> {
		const now = this.clock.now();
		const result = await this.repository
			.createQueryBuilder()
			.delete()
			.from(DataExport)
			.where(`"expiresAt" <= :now`, {now})
			.orWhere(`"status" <> 'ready' AND "createdAt" <= :stale`, {stale: new Date(now.getTime() - VALID_MS)})
			.execute();
		return result.affected ?? 0;
	}

	private expired(dataExport: DataExport): boolean {
		const now = this.clock.now().getTime();
		if (dataExport.expiresAt) return dataExport.expiresAt.getTime() <= now;
		return now - dataExport.createdAt.getTime() >= VALID_MS;
	}

	private async sendReadyEmail(account: Account): Promise<void> {
		try {
			await this.emailService.send(
				{
					to: emailOf(account),
					subject: DATA_EXPORT_READY_SUBJECT,
					template: 'data-export-ready',
					context: {
						downloadUrl: new URL('/settings/data', this.configurationService.get('WEB_BASE_URL')).href,
					},
				},
				account.id,
			);
		} catch {
			this.logger.warn('The data-export-ready email could not be queued.');
		}
	}
}

function toResponse({id, status, createdAt, expiresAt}: DataExport): DataExportResponse {
	return {id, status, createdAt: createdAt.toISOString(), expiresAt: expiresAt?.toISOString() ?? null};
}
