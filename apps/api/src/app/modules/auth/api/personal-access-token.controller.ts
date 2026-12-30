import {Body, Controller, Delete, Get, Headers, HttpCode, Param, Post} from '@nestjs/common';
import {Throttle, minutes} from '@nestjs/throttler';
import {
	type CreatedPersonalAccessToken,
	type PersonalAccessToken,
	personalAccessTokenCreateRequestSchema,
} from '@wisp/contracts';
import type {z} from 'zod';

import {PersonalAccessTokenService} from '@core/personal-access-token/personal-access-token.service';
import {UuidPipe} from '@core/validation/uuid.pipe';
import {ZodValidationPipe} from '@core/validation/zod-validation.pipe';
import {Account} from '@modules/account/account.entity';
import {SecurityEmailService} from '@modules/account/security-email.service';
import {TwoFactorService} from '@modules/account/two-factor.service';

import {CurrentAccount} from '../decorators/current-user.decorator';

@Controller('personal-access-tokens')
export class PersonalAccessTokenController {
	constructor(
		private readonly tokens: PersonalAccessTokenService,
		private readonly twoFactorService: TwoFactorService,
		private readonly securityEmailService: SecurityEmailService,
	) {}

	@Get()
	list(@CurrentAccount() account: Account): Promise<PersonalAccessToken[]> {
		return this.tokens.list(account.id);
	}

	@Post()
	@Throttle({default: {limit: 6, ttl: minutes(1)}})
	async create(
		@CurrentAccount() account: Account,
		@Body(new ZodValidationPipe(personalAccessTokenCreateRequestSchema))
		dto: z.output<typeof personalAccessTokenCreateRequestSchema>,
		@Headers('user-agent') userAgent: string | undefined,
	): Promise<CreatedPersonalAccessToken> {
		await this.twoFactorService.confirmIdentity(account, dto.password, dto.twoFactorCode);
		const created = await this.tokens.create(account.id, dto.name, dto.expiresInDays);
		await this.securityEmailService.accessTokenCreated(account, created, userAgent);
		return created;
	}

	@Delete(':id')
	@HttpCode(204)
	async revoke(@CurrentAccount() account: Account, @Param('id', new UuidPipe('4')) id: string): Promise<void> {
		await this.tokens.revoke(account.id, id);
	}
}
