import {Body, Controller, Delete, Get, Headers, HttpCode, Param, Post, Req, Res, UseGuards} from '@nestjs/common';
import {Throttle, minutes} from '@nestjs/throttler';
import {
	type Account as AccountResponse,
	type EmailChangeRequest,
	type EmailChangeVerifyRequest,
	type EmailVerifyRequest,
	type PasswordChangeRequest,
	type PasswordResetRequest,
	type PasswordResetVerifyRequest,
	type PendingEmailChange,
	type Session,
	type SessionRevokeParams,
	type SignUpRequest,
	type SignUpResendRequest,
	emailChangeRequestSchema,
	emailChangeVerifyRequestSchema,
	emailVerifyRequestSchema,
	passwordChangeRequestSchema,
	passwordResetRequestSchema,
	passwordResetVerifyRequestSchema,
	sessionRevokeParamsSchema,
	signUpRequestSchema,
	signUpResendRequestSchema,
} from '@wisp/contracts';
import {Request, Response} from 'express';

import {ConfigurationService} from '@core/config/config.service';
import {
	CODE_RESEND_DAY_WINDOW,
	CODE_RESEND_MINUTE_WINDOW,
	EMAIL_CHANGE_ACCOUNT_WINDOW,
	EMAIL_CHANGE_RECIPIENT_WINDOW,
	RESET_RECIPIENT_DAY_WINDOW,
	RESET_RECIPIENT_MINUTE_WINDOW,
	SIGN_UP_DAY_WINDOW,
	SIGN_UP_HOUR_WINDOW,
	SIGN_UP_RECIPIENT_WINDOW,
} from '@core/rate-limit/rate-limit.module';
import {SessionService} from '@core/session/session.service';
import {ZodValidationPipe} from '@core/validation/zod-validation.pipe';
import {Account} from '@modules/account/account.entity';
import {toAccountResponse} from '@modules/account/api/account-response';

import {CurrentAccount} from '../decorators/current-user.decorator';
import {Public} from '../decorators/public.decorator';
import {SkipEmailVerification} from '../decorators/skip-email-verification.decorator';
import {LocalLogInGuard} from '../guards/local-login.guard';
import {AuthService} from '../services/auth.service';
import {EmailVerifierService} from '../services/email-verifier.service';
import {PasswordResetService} from '../services/password-reset.service';
import {bodyEmail} from './body-email';

@Controller('auth')
export class AuthController {
	constructor(
		private readonly emailVerifierService: EmailVerifierService,
		private readonly authService: AuthService,
		private readonly sessionService: SessionService,
		private readonly passwordResetService: PasswordResetService,
		private readonly configurationService: ConfigurationService,
	) {}

	@Public()
	@Post('signup')
	@HttpCode(204)
	@Throttle({
		default: {limit: 6, ttl: minutes(1)},
		[SIGN_UP_HOUR_WINDOW]: {},
		[SIGN_UP_DAY_WINDOW]: {},
		[SIGN_UP_RECIPIENT_WINDOW]: {getTracker: bodyEmail()},
	})
	async signUp(@Body(new ZodValidationPipe(signUpRequestSchema)) dto: SignUpRequest): Promise<void> {
		await this.authService.signUp(dto);
	}

	@Public()
	@Post('login')
	@HttpCode(200)
	@UseGuards(LocalLogInGuard)
	@Throttle({default: {limit: 20, ttl: minutes(1)}})
	logIn(@CurrentAccount() account: Account): AccountResponse {
		return toAccountResponse(account);
	}

	@Post('logout')
	@HttpCode(204)
	@SkipEmailVerification()
	async logOut(@Req() request: Request, @Res({passthrough: true}) res: Response): Promise<void> {
		res.clearCookie(this.configurationService.get('SESSION_COOKIE_NAME'), {
			path: this.configurationService.get('SESSION_COOKIE_PATH'),
		});
		await this.authService.logOut(request);
	}

	@Public()
	@Post('signup/resend')
	@HttpCode(204)
	@Throttle({
		default: {limit: 6, ttl: minutes(1)},
		[CODE_RESEND_MINUTE_WINDOW]: {getTracker: bodyEmail()},
		[CODE_RESEND_DAY_WINDOW]: {getTracker: bodyEmail()},
	})
	async resendWelcomeEmail(
		@Body(new ZodValidationPipe(signUpResendRequestSchema)) dto: SignUpResendRequest,
	): Promise<void> {
		await this.emailVerifierService.resendWelcomeEmail(dto.email);
	}

	@Public()
	@Post('signup/verify')
	@HttpCode(200)
	@Throttle({default: {limit: 6, ttl: minutes(1)}})
	async verifyEmail(
		@Body(new ZodValidationPipe(emailVerifyRequestSchema)) dto: EmailVerifyRequest,
		@Req() request: Request,
	): Promise<AccountResponse> {
		return toAccountResponse(await this.authService.confirmSignUp(dto, request));
	}

	@Post('change-email/request')
	@HttpCode(204)
	@Throttle({
		default: {limit: 6, ttl: minutes(1)},
		[EMAIL_CHANGE_ACCOUNT_WINDOW]: {},
		[EMAIL_CHANGE_RECIPIENT_WINDOW]: {getTracker: bodyEmail('newEmail')},
	})
	async requestEmailChange(
		@CurrentAccount() account: Account,
		@Body(new ZodValidationPipe(emailChangeRequestSchema)) dto: EmailChangeRequest,
	): Promise<void> {
		await this.emailVerifierService.requestEmailChange(
			account,
			dto.newEmail,
			dto.currentPassword,
			dto.twoFactorCode,
		);
	}

	@Get('change-email')
	findPendingEmailChange(@CurrentAccount() account: Account): Promise<PendingEmailChange> {
		return this.emailVerifierService.findPendingEmailChange(account.id);
	}

	@Delete('change-email')
	@HttpCode(204)
	@Throttle({default: {limit: 6, ttl: minutes(1)}})
	async cancelEmailChange(@CurrentAccount() account: Account): Promise<void> {
		await this.emailVerifierService.cancelEmailChange(account.id);
	}

	@Post('change-email/verify')
	@HttpCode(204)
	@Throttle({default: {limit: 6, ttl: minutes(1)}})
	async verifyEmailChange(
		@CurrentAccount() account: Account,
		@Body(new ZodValidationPipe(emailChangeVerifyRequestSchema)) dto: EmailChangeVerifyRequest,
		@Headers('user-agent') userAgent: string | undefined,
	): Promise<void> {
		await this.emailVerifierService.verifyEmailChange(account, dto.token, dto.email, userAgent);
	}

	@Post('change-password')
	@HttpCode(204)
	@Throttle({default: {limit: 6, ttl: minutes(1)}})
	async changePassword(
		@CurrentAccount() account: Account,
		@Body(new ZodValidationPipe(passwordChangeRequestSchema)) dto: PasswordChangeRequest,
		@Req() request: Request,
		@Headers('user-agent') userAgent: string | undefined,
	): Promise<void> {
		await this.authService.changePassword(account, dto, request.session, userAgent);
	}

	@Public()
	@Post('reset-password/request')
	@HttpCode(204)
	@Throttle({
		default: {limit: 6, ttl: minutes(1)},
		[RESET_RECIPIENT_MINUTE_WINDOW]: {getTracker: bodyEmail()},
		[RESET_RECIPIENT_DAY_WINDOW]: {getTracker: bodyEmail()},
	})
	async requestPasswordReset(
		@Body(new ZodValidationPipe(passwordResetRequestSchema)) dto: PasswordResetRequest,
	): Promise<void> {
		await this.passwordResetService.requestPasswordReset(dto.email);
	}

	@Public()
	@Post('reset-password/verify')
	@HttpCode(204)
	@Throttle({default: {limit: 5, ttl: minutes(1)}})
	async resetPassword(
		@Body(new ZodValidationPipe(passwordResetVerifyRequestSchema)) dto: PasswordResetVerifyRequest,
		@Headers('user-agent') userAgent: string | undefined,
	): Promise<void> {
		await this.passwordResetService.resetPassword(dto.newPassword, dto.token, userAgent);
	}

	@Get('sessions')
	@HttpCode(200)
	async getSessions(@CurrentAccount() account: Account, @Req() request: Request): Promise<Session[]> {
		return await this.sessionService.getSessions(account.id, request.session.id);
	}

	@Delete('sessions/:sessionId')
	@HttpCode(204)
	async revokeSession(
		@CurrentAccount() account: Account,
		@Req() request: Request,
		@Param(new ZodValidationPipe(sessionRevokeParamsSchema)) {sessionId}: SessionRevokeParams,
	): Promise<void> {
		await this.sessionService.revokeSession(account.id, request.session.id, sessionId);
	}

	@Delete('sessions')
	@HttpCode(204)
	@Throttle({default: {limit: 6, ttl: minutes(1)}})
	async revokeAllOtherSessions(@CurrentAccount() account: Account, @Req() request: Request): Promise<void> {
		await this.sessionService.revokeAllOtherSessions(account.id, request.session);
	}
}
