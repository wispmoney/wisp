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
import {ensureOpenToDemo} from '@core/demo/demo-locks';
import {authError} from '@core/errors/wisp.error';
import {accessTokenError} from '@core/personal-access-token/access-token.error';
import {isMcpOriginAllowed} from '@core/personal-access-token/mcp-origin.middleware';
import {PersonalAccessTokenService} from '@core/personal-access-token/personal-access-token.service';
import {isTokenRequest} from '@core/personal-access-token/token-request';
import {AuthenticatedSession} from '@core/session/authenticated-session.interface';
import {Account} from '@modules/account/account.entity';

import {MAIL_PROVIDER_POST_KEY} from '../decorators/mail-provider-post.decorator';
import {MCP_TOKEN_ONLY_KEY} from '../decorators/mcp-token-only.decorator';
import {IS_PUBLIC_KEY} from '../decorators/public.decorator';
import {SKIP_EMAIL_VERIFICATION_KEY} from '../decorators/skip-email-verification.decorator';
import {TOKEN_READABLE_KEY} from '../decorators/token-readable.decorator';
import {isWebOriginRequest} from './web-origin';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

const emailNotVerified = () => authError(403, EMAIL_NOT_VERIFIED_CODE);
const tokenRefused = () => accessTokenError(401, 'access_token_refused');

// Passport: a user that deserializes to `false` is removed from the session, which keeps an empty `passport`.
function isLoginOfDeletedAccount({session}: Request): boolean {
	const {passport}: AuthenticatedSession = session;
	return passport !== undefined && !passport.user;
}

@Injectable()
export class AuthGuard implements CanActivate {
	constructor(
		private readonly reflector: Reflector,
		private readonly tokens: PersonalAccessTokenService,
		private readonly config: ConfigurationService,
	) {}

	async canActivate(context: ExecutionContext): Promise<boolean> {
		const request = context.switchToHttp().getRequest<Request>();
		const mcpTokenOnly = this.flag(context, MCP_TOKEN_ONLY_KEY);
		if (isTokenRequest(request)) {
			const token = mcpTokenOnly
				? await this.authenticateMcp(context, request)
				: await this.authenticateReader(context, request);
			if (!token.account.isEmailVerified) throw emailNotVerified();
			request.user = token.account;
			await this.tokens.recordUse(token.id);
			return true;
		}
		if (mcpTokenOnly) throw tokenRefused();
		const isPublic = this.flag(context, IS_PUBLIC_KEY);
		if (isPublic) {
			// apps/api/docs/auth-and-sessions.md, "Origin checks": a mail provider's post carries neither the web origin nor JSON.
			if (!SAFE_METHODS.has(request.method) && !this.flag(context, MAIL_PROVIDER_POST_KEY)) {
				this.assertWebOrigin(request);
				// apps/api/docs/auth-and-sessions.md, "Origin checks": public writes need a JSON body, which forms can't send.
				if (!request.is('application/json')) throw new UnsupportedMediaTypeException();
			}
			return true;
		}

		const user = request.user as Account;

		if (!request.isAuthenticated()) {
			throw isLoginOfDeletedAccount(request) ? authError(401, 'session_expired') : new UnauthorizedException();
		}

		const isSkipEmailVerification = this.flag(context, SKIP_EMAIL_VERIFICATION_KEY);
		if (!isSkipEmailVerification && user && !user.isEmailVerified) {
			throw emailNotVerified();
		}

		// apps/api/docs/auth-and-sessions.md, "Origin checks": session writes need the web origin.
		if (!SAFE_METHODS.has(request.method)) this.assertWebOrigin(request);
		ensureOpenToDemo(user, request);

		return true;
	}

	private async authenticateMcp(context: ExecutionContext, request: Request) {
		if (!isMcpOriginAllowed(request, new URL(this.config.get('WEB_BASE_URL')).origin)) {
			throw new ForbiddenException();
		}
		const token = await this.tokens.authenticate(request.headers.authorization ?? '');
		if (token) return token;
		context.switchToHttp().getResponse<Response>().setHeader('WWW-Authenticate', 'Bearer');
		throw tokenRefused();
	}

	private async authenticateReader(context: ExecutionContext, request: Request) {
		const token = await this.tokens.authenticate(request.headers.authorization ?? '');
		if (!token) throw tokenRefused();
		const readable = this.flag(context, TOKEN_READABLE_KEY);
		if (request.method !== 'GET' || !readable) throw accessTokenError(403, 'access_token_not_allowed');
		return token;
	}

	private flag(context: ExecutionContext, key: string): boolean | undefined {
		return this.reflector.getAllAndOverride<boolean>(key, [context.getHandler(), context.getClass()]);
	}

	private assertWebOrigin(request: Request): void {
		if (!isWebOriginRequest(request, new URL(this.config.get('WEB_BASE_URL')).origin)) {
			throw new ForbiddenException();
		}
	}
}
