import {ArgumentsHost, Catch, HttpException, Logger} from '@nestjs/common';
import {Request} from 'express';
import {STATUS_CODES} from 'node:http';

import {WispExceptionFilter} from '@core/errors/wisp-exception.filter';
import {WispError} from '@core/errors/wisp.error';
import {isMcpRequest} from '@core/personal-access-token/mcp-request';

// NestJS: body parser failures happen before a controller filter can run and may carry the raw request body.
@Catch()
export class McpExceptionFilter extends WispExceptionFilter {
	private readonly logger = new Logger(McpExceptionFilter.name);

	override catch(exception: unknown, host: ArgumentsHost) {
		if (!isMcpRequest(host.switchToHttp().getRequest<Request>()) || exception instanceof WispError) {
			return super.catch(exception, host);
		}
		this.report(exception, host);
		let status = 500;
		if (exception instanceof HttpException) status = exception.getStatus();
		else if (
			exception instanceof Error &&
			'status' in exception &&
			[400, 413, 415].includes(Number(exception.status))
		) {
			status = Number(exception.status);
		}
		if (status >= 500) this.logger.error(exception);
		this.reply(host, {statusCode: status, message: STATUS_CODES[status] ?? 'Internal Server Error'}, status);
	}
}
