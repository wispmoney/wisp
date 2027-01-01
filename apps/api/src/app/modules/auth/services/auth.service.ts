import {Injectable, Logger} from '@nestjs/common';
import type {EmailVerifyRequest, LogInRequest, PasswordChangeRequest, SignUpRequest} from '@wisp/contracts';
import {Request} from 'express';

import {settleAll} from '@core/async/settle-all';
import {safeErrorName} from '@core/errors/safe-error-name';
import {authError} from '@core/errors/wisp.error';
import {AuthenticatedSession} from '@core/session/authenticated-session.interface';
import {SessionService} from '@core/session/session.service';
import {APP_TIME_ZONE, supportedTimeZone} from '@core/time/app-time-zone';
import {Account} from '@modules/account/account.entity';
import {AccountService, isUniqueViolation} from '@modules/account/account.service';
import {SecurityEmailService} from '@modules/account/security-email.service';
import {TwoFactorService} from '@modules/account/two-factor.service';
import {PushNotificationService} from '@modules/notifications/push-notification.service';

import {SignUpLimitsService} from '../sign-up/sign-up-limits.service';
import {sourceTag} from '../sign-up/source-tag';
import {AfterAnswerService} from './after-answer.service';
import {EmailLimitsService} from './email-limits.service';
import {EmailVerifierService} from './email-verifier.service';
import {LogInCheckService} from './log-in-check.service';
import {LogInTriesService} from './log-in-tries.service';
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
		private readonly emailLimits: EmailLimitsService,
		private readonly logInCheck: LogInCheckService,
		private readonly logInTries: LogInTriesService,
		private readonly afterAnswer: AfterAnswerService,
	) {}

	async signUp({email, password, timeZone, ref, referrer}: SignUpRequest): Promise<void> {
		this.signUpLimitsService.ensureNotDisposable(email);
		await this.signUpLimitsService.ensureNotPaused();
		const giveBackPlace = await this.emailLimits.takeSignUp(email);

		const hash = await this.accountService.hashPassword(password);
		let existing = await this.accountService.findByEmail(email);
		if (!existing) {
			await this.takeDailySlotOr(giveBackPlace);
			try {
				const account = await this.accountService.save({
					email,
					password: hash,
					timeZone: supportedTimeZone(timeZone) ?? APP_TIME_ZONE,
					...sourceTag(ref, referrer),
				});
				this.afterAnswer.run('the sign-up email', () => this.emailVerifierService.sendWelcomeEmail(account));
				return;
			} catch (error) {
				if (!isUniqueViolation(error)) throw error;
				await this.signUpLimitsService.returnDailySlot();
				existing = await this.accountService.findByEmail(email);
				if (!existing) throw error;
			}
		}

		// apps/api/docs/sign-up.md, "Sign-up": the code goes first, and what differs by address comes after the reply.
		if (!existing.isEmailVerified) await this.emailVerifierService.discardSignUpCode(existing.id);
		if (await this.accountService.replaceUnconfirmedPassword(existing.id, hash)) {
			this.afterAnswer.run('a repeat sign-up', async () => {
				await settleAll([
					this.sessionService.revokeAllCredentials(existing.id, null),
					this.passwordResetService.revokeForAccount(existing.id),
				]);
				await this.emailVerifierService.sendWelcomeEmail(existing);
			});
		} else {
			this.afterAnswer.run('the notice about a sign-up', () =>
				this.emailVerifierService.sendAddressInUseNotice(existing, 'sign-up'),
			);
		}
	}

	private async takeDailySlotOr(giveBackPlace: () => Promise<void>): Promise<void> {
		try {
			await this.signUpLimitsService.takeDailySlot();
		} catch (error) {
			await giveBackPlace().catch((failure: unknown) =>
				this.logger.warn(`Failed to give back the place of a refused sign-up: ${safeErrorName(failure)}`),
			);
			throw error;
		}
	}

	async confirmSignUp({code, email, password}: EmailVerifyRequest, request: Request) {
		const {account, generation} = await this.emailVerifierService.verifySignup(code, email, password);
		await this.logIn(account, request, generation);
		return account;
	}

	async logInWithPassword(credentials: LogInRequest, request: Request): Promise<Account> {
		const {account, generation} = await this.logInTries.spendOneOn(credentials.email, () =>
			this.checkCredentials(credentials),
		);
		await this.logIn(account, request, generation, {twoFactorPassed: this.twoFactorService.isEnabled(account)});
		return account;
	}

	private async checkCredentials(credentials: LogInRequest): Promise<{account: Account; generation: number}> {
		const found = await this.accountService.findByEmail(credentials.email);
		const generation = await this.sessionService.readGeneration(found?.id);
		const account = await this.logInCheck.check(credentials);
		// apps/api/docs/auth-and-sessions.md, "Bearer tokens and sessions": a check whose address moved to another account between its reads is refused.
		if (account.id !== found?.id) throw authError(401, 'invalid_credentials');
		return {account, generation};
	}

	async logOut(request: Request): Promise<void> {
		try {
			await this.pushNotificationService.removeForSession((request.user as Account).id, request.session.id);
		} catch {
			this.logger.warn('Failed to remove push subscriptions during logout.');
		}
		// Passport: removes the user, then regenerates the session, which deletes the old one from the store.
		await new Promise<void>((resolve, reject) => {
			request.logOut({keepSessionInfo: false}, (error?: Error) => (error ? reject(error) : resolve()));
		});
	}

	async startDemoSession(demo: Account, request: Request): Promise<void> {
		if (request.isAuthenticated()) await this.logOut(request);
		await this.logIn(demo, request, await this.sessionService.readGeneration(demo.id));
		// Browsers: a cookie without an expiry ends with the browser.
		request.session.cookie.expires = null;
	}

	private async logIn(
		account: Account,
		request: Request,
		generation: number,
		{twoFactorPassed = false} = {},
	): Promise<void> {
		await new Promise<void>((resolve, reject) => {
			request.logIn(account, (error?: Error) => (error ? reject(error) : resolve()));
		});
		if (twoFactorPassed) (request.session as AuthenticatedSession).twoFactorPassed = true;
		await this.sessionService.startSession(request, generation);
	}

	async changePassword(
		account: Account,
		dto: PasswordChangeRequest,
		currentSession: Request['session'],
		userAgent: string | undefined,
	): Promise<void> {
		await this.twoFactorService.confirmIdentity(account, dto.currentPassword, dto.twoFactorCode);

		const hash = await this.accountService.hashPassword(dto.newPassword);
		await this.accountService.updateFields(account.id, {password: hash, passwordChangedAt: new Date()});
		await settleAll([
			this.sessionService.revokeAllCredentials(account.id, currentSession),
			this.passwordResetService.revokeForAccount(account.id),
			this.securityEmailService.passwordChanged(account, userAgent),
		]);
	}
}
