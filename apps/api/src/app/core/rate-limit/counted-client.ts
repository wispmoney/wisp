import type {ExecutionContext} from '@nestjs/common';
import {normalizeIp} from '@nestjs/throttler';
import type {Request} from 'express';

import {Account} from '@modules/account/account.entity';
import {IS_PUBLIC_KEY} from '@modules/auth/decorators/public.decorator';

import {routeTargets} from './route-targets';

export function clientAddress({ip}: Pick<Request, 'ip'>): string {
	return normalizeIp(String(ip));
}

export function countedClient(request: Request, context: ExecutionContext): string {
	const account = request.user as Account | undefined;
	if (!account || isPublicRoute(context)) return clientAddress(request);
	return account.id;
}

function isPublicRoute(context: ExecutionContext): boolean {
	return routeTargets(context).some((target) => Reflect.getMetadata(IS_PUBLIC_KEY, target) === true);
}
