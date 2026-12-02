import {ArgumentsHost, Catch, ExceptionFilter, HttpException} from '@nestjs/common';
import {BaseExceptionFilter, HttpAdapterHost} from '@nestjs/core';
import {Request, Response} from 'express';
import {STATUS_CODES} from 'node:http';

import {ErrorTrackingService} from '@core/error-tracking/error-tracking.service';
import {isMcpRequest} from '@core/personal-access-token/mcp-request';
import {EMAIL_NOT_VERIFIED} from '@modules/auth/api/constants/api-messages.constants';

/**
 * Every request's exception passes here, so the ones that fail it with a 5xx are reported to error tracking. MCP parser failures happen before a controller filter can run and may carry the raw request body.
 */
@Catch()
export class McpExceptionFilter implements ExceptionFilter {
	constructor(
		private readonly adapterHost: HttpAdapterHost,
		private readonly errorTracking: ErrorTrackingService,
	) {}

	catch(exception: unknown, host: ArgumentsHost) {
		const adapter = this.adapterHost.httpAdapter;
		const request = host.switchToHttp().getRequest<Request>();
		if (statusOf(exception) >= 500) this.errorTracking.reportRequestError(exception, request);
		if (!isMcpRequest(request)) {
			return new BaseExceptionFilter(adapter).catch(exception, host);
		}
		let status = 500;
		if (exception instanceof HttpException) status = exception.getStatus();
		else if (
			exception instanceof Error &&
			'status' in exception &&
			[400, 413, 415].includes(Number(exception.status))
		) {
			status = Number(exception.status);
		}
		let message = STATUS_CODES[status] ?? 'Internal Server Error';
		if (exception instanceof HttpException && status === 403) {
			const body = exception.getResponse();
			if (typeof body === 'object' && 'message' in body && body.message === EMAIL_NOT_VERIFIED)
				message = EMAIL_NOT_VERIFIED;
		}
		const response = host.switchToHttp().getResponse<Response>();
		if (adapter.isHeadersSent(response)) adapter.end(response);
		else adapter.reply(response, {statusCode: status, message}, status);
	}
}

/** The status a request failed with: an HTTP exception's, a body parser error's, or 500 for anything else. */
function statusOf(exception: unknown): number {
	if (exception instanceof HttpException) return exception.getStatus();
	if (exception instanceof Error && 'status' in exception && Number.isInteger(exception.status)) {
		return Number(exception.status);
	}
	return 500;
}
