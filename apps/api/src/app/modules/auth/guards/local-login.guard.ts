import {CanActivate, ExecutionContext, Injectable} from '@nestjs/common';
import {AuthGuard} from '@nestjs/passport';
import {logInRequestSchema} from '@wisp/contracts';
import {Request} from 'express';

import {authError} from '@core/errors/wisp.error';
import {AuthenticatedSession} from '@core/session/authenticated-session.interface';
import {SessionService} from '@core/session/session.service';
import {Account} from '@modules/account/account.entity';
import {TwoFactorService} from '@modules/account/two-factor.service';

import {AuthService} from '../services/auth.service';
import {LogInTriesService} from '../services/log-in-tries.service';

@Injectable()
export class LocalLogInGuard extends AuthGuard('local') implements CanActivate {
	constructor(
		private readonly authService: AuthService,
		private readonly sessionService: SessionService,
		private readonly twoFactorService: TwoFactorService,
		private readonly logInTries: LogInTriesService,
	) {
		super();
	}

	override async canActivate(context: ExecutionContext) {
		const request = context.switchToHttp().getRequest<Request>();
		const credentials = logInRequestSchema.safeParse(request.body ?? {});
		const email = credentials.success ? credentials.data.email : undefined;
		const checkCredentials = () =>
			this.authService.checkCredentials(
				email,
				async () => {
					await super.canActivate(context);
					return request.user as Account;
				},
				authError(401, 'invalid_credentials'),
			);
		const {account, generation} =
			email === undefined ? await checkCredentials() : await this.logInTries.spendOneOn(email, checkCredentials);

		await super.logIn(request);
		if (this.twoFactorService.isEnabled(account)) {
			(request.session as AuthenticatedSession).twoFactorPassed = true;
		}
		await this.sessionService.startSession(request, generation);
		return true;
	}
}
