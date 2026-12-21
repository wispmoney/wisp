import {Injectable, UnauthorizedException} from '@nestjs/common';
import {PassportStrategy} from '@nestjs/passport';
import {logInRequestSchema} from '@wisp/contracts';
import {Request} from 'express';
import {randomBytes} from 'node:crypto';
import {Strategy} from 'passport-local';

import {ZodValidationPipe} from '@core/validation/zod-validation.pipe';
import {Account} from '@modules/account/account.entity';
import {AccountService} from '@modules/account/account.service';
import {TwoFactorService} from '@modules/account/two-factor.service';

import {INVALID_CREDENTIALS} from '../api/constants/api-messages.constants';

const LOG_IN = new ZodValidationPipe(logInRequestSchema);

@Injectable()
export class LocalStrategy extends PassportStrategy(Strategy) {
	private readonly dummyPasswordHash: Promise<string>;

	constructor(
		private readonly accountService: AccountService,
		private readonly twoFactorService: TwoFactorService,
	) {
		super({usernameField: 'email', passReqToCallback: true});
		this.dummyPasswordHash = accountService.hashPassword(randomBytes(32).toString('base64url'));
	}

	async validate(request: Request, email: Account['email'], password: Account['password']) {
		const {twoFactorCode} = request.body as {twoFactorCode?: unknown};
		const credentials = LOG_IN.transform({email, password, twoFactorCode});

		const account = await this.accountService.findByEmail(credentials.email);
		const hash = account?.password ?? (await this.dummyPasswordHash);
		const isPasswordValid = await this.accountService.isPasswordValid(hash, credentials.password);
		if (!account || !isPasswordValid) {
			throw new UnauthorizedException(INVALID_CREDENTIALS);
		}
		await this.twoFactorService.checkCode(account, credentials.twoFactorCode);
		return account;
	}
}
