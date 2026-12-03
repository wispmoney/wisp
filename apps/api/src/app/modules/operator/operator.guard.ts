import {CanActivate, ExecutionContext, ForbiddenException, Injectable} from '@nestjs/common';
import type {CodedErrorResponse, OperatorErrorCode} from '@wisp/contracts';
import {Request} from 'express';

import {AuthenticatedSession} from '@core/session/authenticated-session.interface';
import {Account} from '@modules/account/account.entity';
import {TwoFactorService} from '@modules/account/two-factor.service';

export const NOT_OPERATOR = 'Only the operator can open this page.';
export const OPERATOR_TWO_FACTOR_OFF =
	'Turn on two-factor authentication in Settings › Security to open the stats page.';
export const OPERATOR_TWO_FACTOR_SESSION = 'Log in again with your authenticator code to open the stats page.';

const refuse = (code: OperatorErrorCode, message: string) =>
	new ForbiddenException({
		statusCode: 403,
		error: 'Forbidden',
		message,
		code,
	} satisfies CodedErrorResponse<OperatorErrorCode>);

/**
 * Operator routes need the role and a session that passed two-factor authentication (`twoFactorPassed`). Runs after `AuthGuard`,
 * whose token rules already refuse these routes to personal access tokens.
 */
@Injectable()
export class OperatorGuard implements CanActivate {
	constructor(private readonly twoFactorService: TwoFactorService) {}

	canActivate(context: ExecutionContext): boolean {
		const request = context.switchToHttp().getRequest<Request>();
		const account = request.user as Account;
		if (!account.isOperator) throw refuse('not_operator', NOT_OPERATOR);
		if (!this.twoFactorService.isEnabled(account)) throw refuse('operator_two_factor_off', OPERATOR_TWO_FACTOR_OFF);
		if (!(request.session as AuthenticatedSession | undefined)?.twoFactorPassed) {
			throw refuse('operator_two_factor_session', OPERATOR_TWO_FACTOR_SESSION);
		}
		return true;
	}
}
