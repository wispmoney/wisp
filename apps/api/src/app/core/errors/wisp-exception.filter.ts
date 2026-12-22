import {ArgumentsHost, Catch, ExceptionFilter, HttpException} from '@nestjs/common';
import {BaseExceptionFilter, HttpAdapterHost} from '@nestjs/core';
import {Request, Response} from 'express';

import {ErrorTrackingService} from '@core/error-tracking/error-tracking.service';

import {WispError} from './wisp.error';

// NestJS: runs only one exception filter per exception.
@Catch()
export class WispExceptionFilter implements ExceptionFilter {
	constructor(
		protected readonly adapterHost: HttpAdapterHost,
		private readonly errorTracking: ErrorTrackingService,
	) {}

	catch(exception: unknown, host: ArgumentsHost) {
		this.report(exception, host);
		if (exception instanceof WispError) {
			const body = exception.body();
			const response = host.switchToHttp().getResponse<Response>();
			if (body.retryAfterSeconds !== undefined && !response.headersSent)
				response.setHeader('Retry-After', String(body.retryAfterSeconds));
			return this.reply(host, body, exception.status);
		}
		return new BaseExceptionFilter(this.adapterHost.httpAdapter).catch(exception, host);
	}

	protected reply(host: ArgumentsHost, body: object, status: number) {
		const adapter = this.adapterHost.httpAdapter;
		const response = host.switchToHttp().getResponse<Response>();
		if (adapter.isHeadersSent(response)) adapter.end(response);
		else adapter.reply(response, body, status);
	}

	protected report(exception: unknown, host: ArgumentsHost) {
		if (statusOf(exception) >= 500) {
			this.errorTracking.reportRequestError(exception, host.switchToHttp().getRequest<Request>());
		}
	}
}

function statusOf(exception: unknown): number {
	if (exception instanceof HttpException) return exception.getStatus();
	if (exception instanceof Error && 'status' in exception && Number.isInteger(exception.status)) {
		return Number(exception.status);
	}
	return 500;
}
