import {
	CanActivate,
	ExecutionContext,
	ForbiddenException,
	Injectable,
	UnauthorizedException,
	UnsupportedMediaTypeException,
} from '@nestjs/common';
import {Reflector} from '@nestjs/core';
import {EMAIL_NOT_VERIFIED_CODE} from '@wisp/contracts';
import {Request, Response} from 'express';

import {ConfigurationService} from '@core/config/config.service';
import {codedException} from '@core/errors/coded-exception';
import {isMcpOriginAllowed} from '@core/personal-access-token/mcp-origin.middleware';
import {PersonalAccessTokenService} from '@core/personal-access-token/personal-access-token.service';
import {isTokenRequest} from '@core/personal-access-token/token-request';
import {Account} from '@modules/account/account.entity';

import {EMAIL_NOT_VERIFIED} from '../api/constants/api-messages.constants';
import {MCP_TOKEN_ONLY_KEY} from '../decorators/mcp-token-only.decorator';
import {IS_PUBLIC_KEY} from '../decorators/public.decorator';
import {SKIP_EMAIL_VERIFICATION_KEY} from '../decorators/skip-email-verification.decorator';
import {TOKEN_READABLE_KEY} from '../decorators/token-readable.decorator';
import {isWebOriginRequest} from './web-origin';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

@Injectable()
export class AuthGuard implements CanActivate {
	constructor(
		private readonly reflector: Reflector,
		private readonly tokens: PersonalAccessTokenService,
		private readonly config: ConfigurationService,
	) {}

	async canActivate(context: ExecutionContext): Promise<boolean> {
		const request = context.switchToHttp().getRequest<Request>();
		const mcpTokenOnly = this.reflector.getAllAndOverride<boolean>(MCP_TOKEN_ONLY_KEY, [
			context.getHandler(),
			context.getClass(),
		]);
		if (isTokenRequest(request)) {
			const token = mcpTokenOnly
				? await this.authenticateMcp(context, request)
				: await this.authenticateReader(context, request);
			if (!token.account.isEmailVerified) throw codedException(403, EMAIL_NOT_VERIFIED_CODE, EMAIL_NOT_VERIFIED);
			request.user = token.account;
			await this.tokens.recordUse(token.id);
			return true;
		}
		if (mcpTokenOnly) throw new UnauthorizedException();
		const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
			context.getHandler(),
			context.getClass(),
		]);
		if (isPublic) {
			// Public changes (login, signup, verification, password reset) set or affect a session, so a page on
			// another origin must not be able to submit them: that would sign the victim in to another account.
			if (!SAFE_METHODS.has(request.method)) {
				this.assertWebOrigin(request);
				// HTML forms cannot send JSON, so only the app's own fetches reach these routes.
				if (!request.is('application/json')) throw new UnsupportedMediaTypeException();
			}
			return true;
		}

		const user = request.user as Account;

		if (!request.isAuthenticated()) {
			throw new UnauthorizedException();
		}

		const isSkipEmailVerification = this.reflector.getAllAndOverride<boolean>(SKIP_EMAIL_VERIFICATION_KEY, [
			context.getHandler(),
			context.getClass(),
		]);
		if (!isSkipEmailVerification && user && !user.isEmailVerified) {
			throw codedException(403, EMAIL_NOT_VERIFIED_CODE, EMAIL_NOT_VERIFIED);
		}

		// SameSite cookies still reach sibling hosts of the same site (other devices on one tailnet), so every
		// session-authenticated change must also come from the web app's origin.
		if (!SAFE_METHODS.has(request.method)) this.assertWebOrigin(request);

		return true;
	}

	private async authenticateMcp(context: ExecutionContext, request: Request) {
		if (!isMcpOriginAllowed(request, new URL(this.config.get('WEB_BASE_URL')).origin)) {
			throw new ForbiddenException();
		}
		try {
			return await this.tokens.authenticate(request.headers.authorization ?? '');
		} catch (error) {
			if (!(error instanceof UnauthorizedException)) throw error;
			context.switchToHttp().getResponse<Response>().setHeader('WWW-Authenticate', 'Bearer');
			throw new UnauthorizedException();
		}
	}

	private async authenticateReader(context: ExecutionContext, request: Request) {
		const token = await this.tokens.authenticate(request.headers.authorization ?? '');
		const readable = this.reflector.getAllAndOverride<boolean>(TOKEN_READABLE_KEY, [
			context.getHandler(),
			context.getClass(),
		]);
		if (request.method !== 'GET' || !readable) throw new ForbiddenException();
		return token;
	}

	private assertWebOrigin(request: Request): void {
		if (!isWebOriginRequest(request, new URL(this.config.get('WEB_BASE_URL')).origin)) {
			throw new ForbiddenException();
		}
	}
}
