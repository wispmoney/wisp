import {Injectable, Logger} from '@nestjs/common';
import {Request} from 'express';

import {SessionService} from '@core/session/session.service';
import {APP_TIME_ZONE, supportedTimeZone} from '@core/time/app-time-zone';
import {Account} from '@modules/account/account.entity';
import {AccountService} from '@modules/account/account.service';
import {SecurityEmailService} from '@modules/account/security-email.service';
import {TwoFactorService} from '@modules/account/two-factor.service';
import {PushNotificationService} from '@modules/notifications/push-notification.service';

import {LOGIN_SUCCESS, LOGOUT_SUCCESS, PASSWORD_CHANGE_SUCCESS} from '../api/constants/api-messages.constants';
import {PasswordChangeDto} from '../api/dtos/password-change.dto';
import {SignUpDto} from '../api/dtos/signup.dto';
import {SignUpLimitsService} from '../sign-up/sign-up-limits.service';
import {sourceTag} from '../sign-up/source-tag';
import {EmailVerifierService} from './email-verifier.service';
import {PasswordResetService} from './password-reset.service';

@Injectable()
export class AuthService {
	private readonly logger = new Logger(AuthService.name);

	constructor(
		private readonly emailVerifierService: EmailVerifierService,
		private readonly accountService: AccountService,
		private readonly sessionService: SessionService,
		private readonly pushNotificationService: PushNotificationService,
		private readonly passwordResetService: PasswordResetService,
		private readonly twoFactorService: TwoFactorService,
		private readonly securityEmailService: SecurityEmailService,
		private readonly signUpLimitsService: SignUpLimitsService,
	) {}

	async signUp({email, password, timeZone, ref, referrer}: SignUpDto, request: Request) {
		await this.signUpLimitsService.countAttempt(request.ip);
		this.signUpLimitsService.ensureNotDisposable(email);
		await this.accountService.validateEmailIsUnique(email);
		await this.signUpLimitsService.takeDailySlot();

		const hash = await this.accountService.hashPassword(password);
		const account = await this.accountService.save({
			email,
			password: hash,
			timeZone: supportedTimeZone(timeZone) ?? APP_TIME_ZONE,
			...sourceTag(ref, referrer),
		});

		await this.emailVerifierService.sendWelcomeEmail(account);
		await this.logIn(account, request);
		return account;
	}

	async logOut(request: Request) {
		try {
			// This device stops getting alerts. Delivery also skips devices whose session ended, so a failure here is safe.
			await this.pushNotificationService.removeForSession((request.user as Account).id, request.session.id);
		} catch {
			this.logger.warn('Failed to remove push subscriptions during logout.');
		}
		// Passport removes the user, then regenerates the session, which deletes the old one from the store.
		await new Promise<void>((resolve, reject) => {
			request.logOut({keepSessionInfo: false}, (error?: Error) => (error ? reject(error) : resolve()));
		});
		return {message: LOGOUT_SUCCESS};
	}

	async logIn(account: Account, request: Request) {
		await new Promise<void>((resolve) => {
			request.logIn(account, () => {
				resolve();
			});
		});
		await this.sessionService.initializeSessionMetadata(request);
		return {message: LOGIN_SUCCESS};
	}

	async changePassword(account: Account, dto: PasswordChangeDto, currentSessionId: string) {
		await this.twoFactorService.confirmIdentity(account, dto.currentPassword, dto.twoFactorCode);

		const hash = await this.accountService.hashPassword(dto.newPassword);
		await this.accountService.updateFields(account.id, {password: hash});
		await this.passwordResetService.revokeForAccount(account.id);
		await this.sessionService.revokeAllCredentials(account.id, currentSessionId);
		await this.securityEmailService.passwordChanged(account);
		return {message: PASSWORD_CHANGE_SUCCESS};
	}
}
