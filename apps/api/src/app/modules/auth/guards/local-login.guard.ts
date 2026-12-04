import {CanActivate, ExecutionContext, Injectable, UnauthorizedException} from '@nestjs/common';
import {AuthGuard} from '@nestjs/passport';
import {plainToClass} from 'class-transformer';
import {validate} from 'class-validator';
import {Request} from 'express';

import {AuthenticatedSession} from '@core/session/authenticated-session.interface';
import {SessionService} from '@core/session/session.service';
import {Account} from '@modules/account/account.entity';
import {TwoFactorService} from '@modules/account/two-factor.service';

import {INVALID_CREDENTIALS} from '../api/constants/api-messages.constants';
import {LogInDto} from '../api/dtos/login.dto';
import {AuthService} from '../services/auth.service';

@Injectable()
export class LocalLogInGuard extends AuthGuard('local') implements CanActivate {
	constructor(
		private readonly authService: AuthService,
		private readonly sessionService: SessionService,
		private readonly twoFactorService: TwoFactorService,
	) {
		super();
	}

	async canActivate(context: ExecutionContext) {
		const request = context.switchToHttp().getRequest<Request>();
		const credentials = plainToClass(LogInDto, request.body ?? {});
		// The strategy answers invalid input with 400 before anything looks the address up.
		const email = (await validate(credentials)).length === 0 ? credentials.email : undefined;
		const {account, generation} = await this.authService.checkCredentials(
			email,
			async () => {
				await super.canActivate(context);
				return request.user as Account;
			},
			new UnauthorizedException(INVALID_CREDENTIALS),
		);

		await super.logIn(request);
		// The strategy refuses a login without a valid code when two-factor authentication is on, so reaching here proves one.
		if (this.twoFactorService.isEnabled(account)) {
			(request.session as AuthenticatedSession).twoFactorPassed = true;
		}
		await this.sessionService.startSession(request, generation);
		return true;
	}
}
