import {ExecutionContext, Injectable} from '@nestjs/common';
import {ThrottlerGuard, ThrottlerLimitDetail, ThrottlerRequest} from '@nestjs/throttler';
import {THROTTLER_TTL} from '@nestjs/throttler/dist/throttler.constants';

import {WispError} from '@core/errors/wisp.error';

import {DEFAULT_WINDOW} from './rate-limit.module';

@Injectable()
export class RequestLimitGuard extends ThrottlerGuard {
	protected override handleRequest(request: ThrottlerRequest): Promise<boolean> {
		const window = request.throttler.name ?? DEFAULT_WINDOW;
		if (window !== DEFAULT_WINDOW && !declaresWindow(request.context, window)) return Promise.resolve(true);
		return super.handleRequest(request);
	}

	protected override throwThrottlingException(
		_context: ExecutionContext,
		{timeToBlockExpire}: ThrottlerLimitDetail,
	): Promise<void> {
		throw WispError.tooManyRequests(timeToBlockExpire);
	}
}

function declaresWindow(context: ExecutionContext, window: string): boolean {
	return [context.getHandler(), context.getClass()].some((target) =>
		Reflect.hasMetadata(`${THROTTLER_TTL}${window}`, target),
	);
}
