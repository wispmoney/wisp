import {HttpException, HttpStatus, Injectable} from '@nestjs/common';
import {BANK_REQUEST_MAX_PER_DAY, CreateBankRequest} from '@wisp/contracts';
import {DataSource} from 'typeorm';

import {Account} from '@modules/account/account.entity';

import {BankRequest} from './bank-request.entity';
import {dailyLimitRetryAt} from './daily-limit';

@Injectable()
export class BankRequestService {
	constructor(private readonly dataSource: DataSource) {}

	async create(ownerId: Account['id'], request: CreateBankRequest): Promise<void> {
		await this.dataSource.transaction(async (manager) => {
			const retryAt = await dailyLimitRetryAt(manager, BankRequest, ownerId, BANK_REQUEST_MAX_PER_DAY);
			if (retryAt) {
				throw new HttpException(
					{
						statusCode: HttpStatus.TOO_MANY_REQUESTS,
						message: `You have sent ${BANK_REQUEST_MAX_PER_DAY} bank requests in the last 24 hours. Try again later.`,
						retryAt: retryAt.toISOString(),
					},
					HttpStatus.TOO_MANY_REQUESTS,
				);
			}
			await manager.getRepository(BankRequest).insert({
				accountId: ownerId,
				bankName: request.bankName,
				country: request.country,
				fileTypes: request.fileTypes,
			});
		});
	}
}
