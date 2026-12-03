import {CanActivate, ExecutionContext, Injectable} from '@nestjs/common';
import {AuthGuard} from '@nestjs/passport';
import {Request} from 'express';

import {AuthenticatedSession} from '@core/session/authenticated-session.interface';
import {SessionService} from '@core/session/session.service';
import {Account} from '@modules/account/account.entity';
import {TwoFactorService} from '@modules/account/two-factor.service';

@Injectable()
export class LocalLogInGuard extends AuthGuard('local') implements CanActivate {
	constructor(
		private readonly sessionService: SessionService,
		private readonly twoFactorService: TwoFactorService,
	) {
		super();
	}

	async canActivate(context: ExecutionContext) {
		const result = (await super.canActivate(context)) as boolean;
		const request = context.switchToHttp().getRequest<Request>();

		await super.logIn(request);
		// The strategy refuses a login without a valid code when two-factor authentication is on, so reaching here proves one.
		if (this.twoFactorService.isEnabled(request.user as Account)) {
			(request.session as AuthenticatedSession).twoFactorPassed = true;
		}
		await this.sessionService.initializeSessionMetadata(request);
		return result;
	}
}
