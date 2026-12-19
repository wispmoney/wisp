import {BadRequestException, Injectable, Logger} from '@nestjs/common';
import {Request} from 'express';

import {SessionService} from '@core/session/session.service';
import {APP_TIME_ZONE, supportedTimeZone} from '@core/time/app-time-zone';
import {Account} from '@modules/account/account.entity';
import {AccountService, isUniqueViolation} from '@modules/account/account.service';
import {SecurityEmailService} from '@modules/account/security-email.service';
import {TwoFactorService} from '@modules/account/two-factor.service';
import {PushNotificationService} from '@modules/notifications/push-notification.service';

import {
	EMAIL_INVALID_TOKEN,
	EMAIL_VERIFICATION_SENT,
	LOGIN_SUCCESS,
	LOGOUT_SUCCESS,
	PASSWORD_CHANGE_SUCCESS,
} from '../api/constants/api-messages.constants';
import {EmailVerifyDto} from '../api/dtos/email-verify.dto';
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

	async signUp({email, password, timeZone, ref, referrer}: SignUpDto, ip: string | undefined) {
		await this.signUpLimitsService.countAttempt(ip);
		this.signUpLimitsService.ensureNotDisposable(email);

		const hash = await this.accountService.hashPassword(password);
		let existing = await this.accountService.findByEmail(email);
		if (!existing) {
			await this.signUpLimitsService.takeDailySlot();
			try {
				const account = await this.accountService.save({
					email,
					password: hash,
					timeZone: supportedTimeZone(timeZone) ?? APP_TIME_ZONE,
					...sourceTag(ref, referrer),
				});
				await this.emailVerifierService.sendWelcomeEmail(account);
				return {message: EMAIL_VERIFICATION_SENT};
			} catch (error) {
				if (!isUniqueViolation(error)) throw error;
				await this.signUpLimitsService.returnDailySlot();
				existing = await this.accountService.findByEmail(email);
				if (!existing) throw error;
			}
		} else {
			await this.signUpLimitsService.ensureNotPaused();
		}

		// apps/api/docs/sign-up.md, "Sign-up": the code goes first, and the ended sessions are deleted after the reply.
		if (!existing.isEmailVerified) await this.emailVerifierService.discardSignUpCode(existing.id);
		if (await this.accountService.replaceUnconfirmedPassword(existing.id, hash)) {
			await this.sessionService.endAllSessions(existing.id, null);
			void this.sessionService
				.revokeEndedCredentials(existing.id)
				.catch((error: unknown) => this.logger.error('Failed to end sessions after a repeat sign-up.', error));
			await this.passwordResetService.revokeForAccount(existing.id);
			await this.emailVerifierService.sendWelcomeEmail(existing);
		} else {
			await this.emailVerifierService.sendAddressInUseNotice(existing, 'sign-up');
		}
		return {message: EMAIL_VERIFICATION_SENT};
	}

	async confirmSignUp({code, email, password}: EmailVerifyDto, request: Request) {
		const {account, generation} = await this.checkCredentials(
			email,
			() => this.emailVerifierService.verifySignup(code, email, password),
			new BadRequestException(EMAIL_INVALID_TOKEN),
		);
		await this.logIn(account, request, generation);
		return account;
	}

	async checkCredentials(
		email: Account['email'] | undefined,
		check: () => Promise<Account>,
		refusal: Error,
	): Promise<{account: Account; generation: number}> {
		const found = email === undefined ? null : await this.accountService.findByEmail(email);
		const generation = await this.sessionService.readGeneration(found?.id);
		const account = await check();
		// apps/api/docs/auth-and-sessions.md, "Bearer tokens and sessions": a check whose address moved to another account between its reads is refused.
		if (account.id !== found?.id) throw refusal;
		return {account, generation};
	}

	async logOut(request: Request) {
		try {
			await this.pushNotificationService.removeForSession((request.user as Account).id, request.session.id);
		} catch {
			this.logger.warn('Failed to remove push subscriptions during logout.');
		}
		// Passport: removes the user, then regenerates the session, which deletes the old one from the store.
		await new Promise<void>((resolve, reject) => {
			request.logOut({keepSessionInfo: false}, (error?: Error) => (error ? reject(error) : resolve()));
		});
		return {message: LOGOUT_SUCCESS};
	}

	private async logIn(account: Account, request: Request, generation: number) {
		await new Promise<void>((resolve, reject) => {
			request.logIn(account, (error?: Error) => (error ? reject(error) : resolve()));
		});
		await this.sessionService.startSession(request, generation);
		return {message: LOGIN_SUCCESS};
	}

	async changePassword(account: Account, dto: PasswordChangeDto, currentSession: Request['session']) {
		await this.twoFactorService.confirmIdentity(account, dto.currentPassword, dto.twoFactorCode);

		const hash = await this.accountService.hashPassword(dto.newPassword);
		await this.accountService.updateFields(account.id, {password: hash, passwordChangedAt: new Date()});
		await this.passwordResetService.revokeForAccount(account.id);
		await this.sessionService.revokeAllCredentials(account.id, currentSession);
		await this.securityEmailService.passwordChanged(account);
		return {message: PASSWORD_CHANGE_SUCCESS};
	}
}
