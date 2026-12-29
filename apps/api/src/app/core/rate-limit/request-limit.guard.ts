import {ExecutionContext, Injectable, Logger} from '@nestjs/common';
import {ThrottlerGuard, ThrottlerLimitDetail, ThrottlerRequest} from '@nestjs/throttler';
import {THROTTLER_TTL} from '@nestjs/throttler/dist/throttler.constants';
import type {Request} from 'express';

import {WispError} from '@core/errors/wisp.error';

import {clientAddress} from './counted-client';
import {ADDRESS_TOTAL_WINDOW, DEFAULT_WINDOW} from './rate-limit.module';
import {routeTargets} from './route-targets';

@Injectable()
export class RequestLimitGuard extends ThrottlerGuard {
	protected override readonly logger = new Logger(RequestLimitGuard.name);

	protected override handleRequest(request: ThrottlerRequest): Promise<boolean> {
		const window = request.throttler.name ?? DEFAULT_WINDOW;
		if (window === ADDRESS_TOTAL_WINDOW) return this.countForAddress(request);
		if (window !== DEFAULT_WINDOW && !declaresWindow(request.context, window)) return Promise.resolve(true);
		return super.handleRequest(request);
	}

	private async countForAddress({context, limit, ttl, generateKey}: ThrottlerRequest): Promise<boolean> {
		const address = clientAddress(context.switchToHttp().getRequest<Request>());
		const key = generateKey(context, address, ADDRESS_TOTAL_WINDOW);
		const {totalHits} = await this.storageService.increment(key, ttl, limit, ttl, ADDRESS_TOTAL_WINDOW);
		if (totalHits === limit + 1)
			this.logger.warn(
				`One address (${key.slice(0, 8)}) sent more than ${limit} requests in a minute; none was refused for it.`,
			);
		return true;
	}

	protected override throwThrottlingException(
		_context: ExecutionContext,
		{timeToBlockExpire}: ThrottlerLimitDetail,
	): Promise<void> {
		throw WispError.tooManyRequests(timeToBlockExpire);
	}
}

function declaresWindow(context: ExecutionContext, window: string): boolean {
	return routeTargets(context).some((target) => Reflect.hasMetadata(`${THROTTLER_TTL}${window}`, target));
}
