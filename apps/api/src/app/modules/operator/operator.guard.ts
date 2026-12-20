import {CanActivate, ExecutionContext, Injectable} from '@nestjs/common';
import {OPERATOR_ERROR_MESSAGES, type OperatorErrorCode} from '@wisp/contracts';
import {Request} from 'express';

import {WispError} from '@core/errors/wisp-error';
import {AuthenticatedSession} from '@core/session/authenticated-session.interface';
import {Account} from '@modules/account/account.entity';
import {TwoFactorService} from '@modules/account/two-factor.service';

const refuse = (code: OperatorErrorCode) => new WispError(403, code, OPERATOR_ERROR_MESSAGES[code]);

@Injectable()
export class OperatorGuard implements CanActivate {
	constructor(private readonly twoFactorService: TwoFactorService) {}

	canActivate(context: ExecutionContext): boolean {
		const request = context.switchToHttp().getRequest<Request>();
		const account = request.user as Account;
		if (!account.isOperator) throw refuse('not_operator');
		if (!this.twoFactorService.isEnabled(account)) throw refuse('operator_two_factor_off');
		if (!(request.session as AuthenticatedSession | undefined)?.twoFactorPassed) {
			throw refuse('operator_two_factor_session');
		}
		return true;
	}
}
