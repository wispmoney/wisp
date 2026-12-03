import {Request} from 'express';

import {SessionService} from '@core/session/session.service';
import {AccountService} from '@modules/account/account.service';
import {SecurityEmailService} from '@modules/account/security-email.service';
import {TwoFactorService} from '@modules/account/two-factor.service';
import {PushNotificationService} from '@modules/notifications/push-notification.service';

import {SignUpLimitsService} from '../sign-up/sign-up-limits.service';
import {AuthService} from './auth.service';
import {EmailVerifierService} from './email-verifier.service';
import {PasswordResetService} from './password-reset.service';

type AuthServiceDependencies = {
	emailVerifierService: EmailVerifierService;
	accountService: AccountService;
	sessionService: SessionService;
	pushNotificationService: PushNotificationService;
	passwordResetService: PasswordResetService;
	twoFactorService: TwoFactorService;
	securityEmailService: SecurityEmailService;
	signUpLimitsService: SignUpLimitsService;
};

function buildAuthService(overrides: Partial<AuthServiceDependencies>) {
	const dependencies: AuthServiceDependencies = {
		emailVerifierService: {} as EmailVerifierService,
		accountService: {} as AccountService,
		sessionService: {} as SessionService,
		pushNotificationService: {} as PushNotificationService,
		passwordResetService: {} as PasswordResetService,
		twoFactorService: {} as TwoFactorService,
		securityEmailService: {} as SecurityEmailService,
		signUpLimitsService: {} as SignUpLimitsService,
		...overrides,
	};
	return new AuthService(
		dependencies.emailVerifierService,
		dependencies.accountService,
		dependencies.sessionService,
		dependencies.pushNotificationService,
		dependencies.passwordResetService,
		dependencies.twoFactorService,
		dependencies.securityEmailService,
		dependencies.signUpLimitsService,
	);
}

describe('AuthService.logOut', () => {
	function build() {
		const pushNotificationService = {removeForSession: jest.fn().mockResolvedValue(undefined)};
		const service = buildAuthService({
			pushNotificationService: pushNotificationService as unknown as PushNotificationService,
		});
		let finishLogOut: (error?: Error) => void = () => undefined;
		const request = {
			user: {id: 'account-id'},
			session: {id: 'session-id'},
			logOut: jest.fn((_options: unknown, callback: (error?: Error) => void) => {
				finishLogOut = callback;
			}),
		};
		return {service, request, finish: (error?: Error) => finishLogOut(error)};
	}

	it('answers once passport has ended the session', async () => {
		const {service, request, finish} = build();
		let settled = false;
		const logout = service.logOut(request as unknown as Request).then((result) => {
			settled = true;
			return result;
		});

		await new Promise((resolve) => setImmediate(resolve));
		expect(request.logOut).toHaveBeenCalledWith({keepSessionInfo: false}, expect.any(Function));
		expect(settled).toBe(false);

		finish();
		await expect(logout).resolves.toEqual({message: 'User logged out.'});
	});

	it('fails when the session store cannot end the session', async () => {
		const {service, request, finish} = build();
		const logout = service.logOut(request as unknown as Request);

		await new Promise((resolve) => setImmediate(resolve));
		finish(new Error('synthetic store failure'));

		await expect(logout).rejects.toThrow('synthetic store failure');
	});
});
