import {ArgumentsHost, Catch, ExceptionFilter, HttpException} from '@nestjs/common';
import {BaseExceptionFilter, HttpAdapterHost} from '@nestjs/core';
import {Request} from 'express';

import {ErrorTrackingService} from './error-tracking.service';

/**
 * Reports every exception a request fails with as a 5xx to error tracking, then answers as Nest does. Nest runs one
 * filter per exception, so a filter that shapes some responses itself extends this one and calls `report`.
 */
@Catch()
export class ErrorReportingFilter implements ExceptionFilter {
	constructor(
		protected readonly adapterHost: HttpAdapterHost,
		private readonly errorTracking: ErrorTrackingService,
	) {}

	catch(exception: unknown, host: ArgumentsHost) {
		this.report(exception, host);
		return new BaseExceptionFilter(this.adapterHost.httpAdapter).catch(exception, host);
	}

	protected report(exception: unknown, host: ArgumentsHost) {
		if (statusOf(exception) >= 500) {
			this.errorTracking.reportRequestError(exception, host.switchToHttp().getRequest<Request>());
		}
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
