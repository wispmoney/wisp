import {ArgumentsHost, Catch, HttpException} from '@nestjs/common';
import {EMAIL_NOT_VERIFIED_CODE} from '@wisp/contracts';
import {Request, Response} from 'express';
import {STATUS_CODES} from 'node:http';

import {ErrorReportingFilter} from '@core/error-tracking/error-reporting.filter';
import {codedErrorBody} from '@core/errors/coded-exception';
import {isMcpRequest} from '@core/personal-access-token/mcp-request';
import {EMAIL_NOT_VERIFIED} from '@modules/auth/api/constants/api-messages.constants';

// NestJS: body parser failures happen before a controller filter can run and may carry the raw request body.
@Catch()
export class McpExceptionFilter extends ErrorReportingFilter {
	override catch(exception: unknown, host: ArgumentsHost) {
		if (!isMcpRequest(host.switchToHttp().getRequest<Request>())) {
			return super.catch(exception, host);
		}
		this.report(exception, host);
		const adapter = this.adapterHost.httpAdapter;
		let status = 500;
		if (exception instanceof HttpException) status = exception.getStatus();
		else if (
			exception instanceof Error &&
			'status' in exception &&
			[400, 413, 415].includes(Number(exception.status))
		) {
			status = Number(exception.status);
		}
		const body = exception instanceof HttpException && status === 403 ? exception.getResponse() : undefined;
		const unverified = typeof body === 'object' && 'code' in body && body.code === EMAIL_NOT_VERIFIED_CODE;
		const reply = unverified
			? codedErrorBody(403, EMAIL_NOT_VERIFIED_CODE, EMAIL_NOT_VERIFIED)
			: {statusCode: status, message: STATUS_CODES[status] ?? 'Internal Server Error'};
		const response = host.switchToHttp().getResponse<Response>();
		if (adapter.isHeadersSent(response)) adapter.end(response);
		else adapter.reply(response, reply, status);
	}
}
