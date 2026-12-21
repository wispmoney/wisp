import {Body, Controller, Delete, Get, HttpCode, Param, Post, Req, Res, UseGuards} from '@nestjs/common';
import {Throttle, minutes} from '@nestjs/throttler';
import type {Account as AccountResponse, MessageResponse, PendingEmailChange, Session} from '@wisp/contracts';
import {Request, Response} from 'express';

import {ConfigurationService} from '@core/config/config.service';
import {
	CODE_RESEND_DAY_WINDOW,
	CODE_RESEND_MINUTE_WINDOW,
	SIGN_UP_DAY_WINDOW,
	SIGN_UP_HOUR_WINDOW,
} from '@core/rate-limit/rate-limit.module';
import {SessionService} from '@core/session/session.service';
import {Account} from '@modules/account/account.entity';
import {toAccountResponse} from '@modules/account/api/account-response';

import {CurrentAccount} from '../decorators/current-user.decorator';
import {Public} from '../decorators/public.decorator';
import {SkipEmailVerification} from '../decorators/skip-email-verification.decorator';
import {LocalLogInGuard} from '../guards/local-login.guard';
import {AuthService} from '../services/auth.service';
import {EmailVerifierService} from '../services/email-verifier.service';
import {PasswordResetService} from '../services/password-reset.service';
import {EmailChangeVerifyDto} from './dtos/email-change-verify.dto';
import {EmailChangeRequestDto} from './dtos/email-change.dto';
import {EmailVerifyDto} from './dtos/email-verify.dto';
import {LogInDto} from './dtos/login.dto';
import {bodyEmail} from './dtos/normalize-email';
import {PasswordChangeDto} from './dtos/password-change.dto';
import {PasswordResetRequestDto} from './dtos/password-reset-request.dto';
import {PasswordResetVerifyDto} from './dtos/password-reset-verify.dto';
import {SessionRevokeDto} from './dtos/session-revoke.dto';
import {SignUpResendDto} from './dtos/signup-resend.dto';
import {SignUpDto} from './dtos/signup.dto';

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
	@HttpCode(202)
	@Throttle({default: {limit: 6, ttl: minutes(1)}, [SIGN_UP_HOUR_WINDOW]: {}, [SIGN_UP_DAY_WINDOW]: {}})
	async signUp(@Body() dto: SignUpDto): Promise<MessageResponse> {
		return await this.authService.signUp(dto);
	}

	@Public()
	@Post('login')
	@HttpCode(200)
	@UseGuards(LocalLogInGuard)
	@Throttle({default: {limit: 6, ttl: minutes(1)}})
	logIn(@Body() _dto: LogInDto, @CurrentAccount() account: Account): AccountResponse {
		return toAccountResponse(account);
	}

	@Post('logout')
	@HttpCode(200)
	@SkipEmailVerification()
	@Throttle({default: {limit: 6, ttl: minutes(1)}})
	async logOut(@Req() request: Request, @Res({passthrough: true}) res: Response): Promise<MessageResponse> {
		res.clearCookie(this.configurationService.get('SESSION_COOKIE_NAME'), {
			path: this.configurationService.get('SESSION_COOKIE_PATH'),
		});
		return await this.authService.logOut(request);
	}

	@Public()
	@Post('signup/resend')
	@HttpCode(200)
	@Throttle({
		default: {limit: 6, ttl: minutes(1)},
		[CODE_RESEND_MINUTE_WINDOW]: {getTracker: bodyEmail},
		[CODE_RESEND_DAY_WINDOW]: {getTracker: bodyEmail},
	})
	async resendWelcomeEmail(@Body() dto: SignUpResendDto): Promise<MessageResponse> {
		return await this.emailVerifierService.resendWelcomeEmail(dto.email);
	}

	@Public()
	@Post('signup/verify')
	@HttpCode(200)
	@Throttle({default: {limit: 6, ttl: minutes(1)}})
	async verifyEmail(@Body() dto: EmailVerifyDto, @Req() request: Request): Promise<AccountResponse> {
		return toAccountResponse(await this.authService.confirmSignUp(dto, request));
	}

	@Post('change-email/request')
	@HttpCode(200)
	@Throttle({default: {limit: 6, ttl: minutes(1)}})
	async requestEmailChange(
		@CurrentAccount() account: Account,
		@Body() dto: EmailChangeRequestDto,
	): Promise<MessageResponse> {
		return await this.emailVerifierService.requestEmailChange(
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
	@HttpCode(200)
	@Throttle({default: {limit: 6, ttl: minutes(1)}})
	async verifyEmailChange(
		@CurrentAccount() account: Account,
		@Body() dto: EmailChangeVerifyDto,
	): Promise<MessageResponse> {
		return await this.emailVerifierService.verifyEmailChange(account, dto.token, dto.email);
	}

	@Post('change-password')
	@HttpCode(200)
	@Throttle({default: {limit: 6, ttl: minutes(1)}})
	async changePassword(
		@CurrentAccount() account: Account,
		@Body() dto: PasswordChangeDto,
		@Req() request: Request,
	): Promise<MessageResponse> {
		return await this.authService.changePassword(account, dto, request.session);
	}

	@Public()
	@Post('reset-password/request')
	@HttpCode(200)
	@Throttle({default: {limit: 6, ttl: minutes(1)}})
	async requestPasswordReset(@Body() dto: PasswordResetRequestDto): Promise<MessageResponse> {
		return this.passwordResetService.requestPasswordReset(dto.email);
	}

	@Public()
	@Post('reset-password/verify')
	@HttpCode(200)
	@Throttle({default: {limit: 5, ttl: minutes(1)}})
	async resetPassword(@Body() dto: PasswordResetVerifyDto): Promise<MessageResponse> {
		return this.passwordResetService.resetPassword(dto.newPassword, dto.token);
	}

	@Get('sessions')
	@HttpCode(200)
	async getSessions(@CurrentAccount() account: Account, @Req() request: Request): Promise<Session[]> {
		return await this.sessionService.getSessions(account.id, request.session.id);
	}

	@Delete('sessions/:sessionId')
	@HttpCode(200)
	async revokeSession(
		@CurrentAccount() account: Account,
		@Req() request: Request,
		@Param() dto: SessionRevokeDto,
	): Promise<MessageResponse> {
		return await this.sessionService.revokeSession(account.id, request.session.id, dto.sessionId);
	}

	@Delete('sessions')
	@HttpCode(200)
	@Throttle({default: {limit: 6, ttl: minutes(1)}})
	async revokeAllOtherSessions(
		@CurrentAccount() account: Account,
		@Req() request: Request,
	): Promise<MessageResponse> {
		return await this.sessionService.revokeAllOtherSessions(account.id, request.session);
	}
}
