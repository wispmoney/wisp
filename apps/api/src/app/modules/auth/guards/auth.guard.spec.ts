import {UnauthorizedException} from '@nestjs/common';
import {Reflector} from '@nestjs/core';
import {ExecutionContextHost} from '@nestjs/core/helpers/execution-context-host';
import type {Request} from 'express';

import {ConfigurationService} from '@core/config/config.service';
import {PersonalAccessTokenService} from '@core/personal-access-token/personal-access-token.service';

import {McpTokenOnly} from '../decorators/mcp-token-only.decorator';
import {AuthGuard} from './auth.guard';

@McpTokenOnly()
class TokenOnlyController {
	handle() {}
}

describe('AuthGuard', () => {
	it('refuses a session request to an MCP-token-only route', async () => {
		const authenticate = jest.fn();
		const guard = new AuthGuard(
			new Reflector(),
			{authenticate} as unknown as PersonalAccessTokenService,
			{get: () => 'https://app.example.test'} as unknown as ConfigurationService,
		);
		const request = {
			method: 'POST',
			url: '/tools',
			originalUrl: '/tools',
			headers: {cookie: 'wisp.sid=example'},
			isAuthenticated: () => true,
		} as unknown as Request;
		const context = new ExecutionContextHost(
			[request, {}],
			TokenOnlyController,
			TokenOnlyController.prototype.handle,
		);

		await expect(guard.canActivate(context)).rejects.toThrow(UnauthorizedException);
		expect(authenticate).not.toHaveBeenCalled();
	});
});
