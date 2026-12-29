import {Injectable} from '@nestjs/common';
import type {LogInRequest} from '@wisp/contracts';
import {randomBytes} from 'node:crypto';

import {authError} from '@core/errors/wisp.error';
import {Account} from '@modules/account/account.entity';
import {AccountService} from '@modules/account/account.service';
import {TwoFactorService} from '@modules/account/two-factor.service';

@Injectable()
export class LogInCheckService {
	private readonly dummyPasswordHash: Promise<string>;

	constructor(
		private readonly accountService: AccountService,
		private readonly twoFactorService: TwoFactorService,
	) {
		this.dummyPasswordHash = accountService.hashPassword(randomBytes(32).toString('base64url'));
	}

	async check({email, password, twoFactorCode}: LogInRequest): Promise<Account> {
		const account = await this.accountService.findByEmail(email);
		const hash = account?.password ?? (await this.dummyPasswordHash);
		const isPasswordValid = await this.accountService.isPasswordValid(hash, password);
		if (!account || !isPasswordValid) {
			throw authError(401, 'invalid_credentials');
		}
		await this.twoFactorService.checkCode(account, twoFactorCode);
		return account;
	}
}
