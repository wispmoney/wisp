import {Body, Controller, Delete, Get, HttpCode, Param, Post} from '@nestjs/common';
import {Throttle, minutes} from '@nestjs/throttler';
import type {CreatedPersonalAccessToken, PersonalAccessToken} from '@wisp/contracts';

import {PersonalAccessTokenService} from '@core/personal-access-token/personal-access-token.service';
import {UuidPipe} from '@core/validation/uuid.pipe';
import {Account} from '@modules/account/account.entity';
import {TwoFactorService} from '@modules/account/two-factor.service';

import {CurrentAccount} from '../decorators/current-user.decorator';
import {PersonalAccessTokenCreateDto} from './dtos/personal-access-token-create.dto';

@Controller('personal-access-tokens')
export class PersonalAccessTokenController {
	constructor(
		private readonly tokens: PersonalAccessTokenService,
		private readonly twoFactorService: TwoFactorService,
	) {}

	@Get()
	list(@CurrentAccount() account: Account): Promise<PersonalAccessToken[]> {
		return this.tokens.list(account.id);
	}

	@Post()
	@Throttle({default: {limit: 6, ttl: minutes(1)}})
	async create(
		@CurrentAccount() account: Account,
		@Body() dto: PersonalAccessTokenCreateDto,
	): Promise<CreatedPersonalAccessToken> {
		await this.twoFactorService.confirmIdentity(account, dto.password, dto.twoFactorCode);
		return this.tokens.create(account.id, dto.name, dto.expiresInDays);
	}

	@Delete(':id')
	@HttpCode(204)
	async revoke(@CurrentAccount() account: Account, @Param('id', new UuidPipe('4')) id: string): Promise<void> {
		await this.tokens.revoke(account.id, id);
	}
}
