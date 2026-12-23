import {Injectable} from '@nestjs/common';
import {BANK_REQUEST_MAX_PER_DAY, CreateBankRequest} from '@wisp/contracts';
import {DataSource} from 'typeorm';

import {WispError} from '@core/errors/wisp.error';
import {Account} from '@modules/account/account.entity';

import {dailyLimitRetryAt} from '../daily-limit';
import {BankRequest} from './bank-request.entity';

@Injectable()
export class BankRequestService {
	constructor(private readonly dataSource: DataSource) {}

	async create(ownerId: Account['id'], request: CreateBankRequest): Promise<void> {
		await this.dataSource.transaction(async (manager) => {
			const retryAt = await dailyLimitRetryAt(manager, BankRequest, ownerId, BANK_REQUEST_MAX_PER_DAY);
			if (retryAt) throw WispError.tooManyRequests(Math.ceil((retryAt.getTime() - Date.now()) / 1000));
			await manager.getRepository(BankRequest).insert({
				accountId: ownerId,
				bankName: request.bankName,
				country: request.country,
				fileTypes: request.fileTypes,
			});
		});
	}
}
