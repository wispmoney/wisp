import {INestApplicationContext, RequestMethod} from '@nestjs/common';
import {METHOD_METADATA, PATH_METADATA, ROUTE_ARGS_METADATA} from '@nestjs/common/constants';
import {RouteParamtypes} from '@nestjs/common/enums/route-paramtypes.enum';
import {DiscoveryService, MetadataScanner, ModulesContainer, Reflector} from '@nestjs/core';
import {THROTTLER_LIMIT} from '@nestjs/throttler/dist/throttler.constants';

import {MCP_TOKEN_ONLY_KEY} from '@modules/auth/decorators/mcp-token-only.decorator';
import {IS_PUBLIC_KEY} from '@modules/auth/decorators/public.decorator';

export type RegisteredRoute = {
	method: string;
	path: string;
	isPublic: boolean;
	needsSession: boolean;
	takesFiles: boolean;
	hasOwnLimit: boolean;
};

export function registeredRoutes(app: INestApplicationContext): RegisteredRoute[] {
	const reflector = app.get(Reflector);
	const scanner = new MetadataScanner();
	return new DiscoveryService(app.get(ModulesContainer)).getControllers().flatMap(({metatype, instance}) => {
		if (!metatype || !instance) return [];
		const prefixes = [Reflect.getMetadata(PATH_METADATA, metatype) as string | string[]].flat();
		const prototype = Object.getPrototypeOf(instance) as Record<string, () => unknown>;
		return scanner.getAllMethodNames(prototype).flatMap((name) => {
			const handler = prototype[name];
			const method = Reflect.getMetadata(METHOD_METADATA, handler) as RequestMethod | undefined;
			if (method === undefined) return [];
			const isPublic = reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [handler, metatype]) === true;
			const isTokenOnly = reflector.getAllAndOverride<boolean>(MCP_TOKEN_ONLY_KEY, [handler, metatype]) === true;
			const paths = [Reflect.getMetadata(PATH_METADATA, handler) as string | string[]].flat();
			return prefixes.flatMap((prefix) =>
				paths.map((path) => ({
					method: RequestMethod[method].toLowerCase(),
					path: `/${[prefix, path]
						.flatMap((part) => part.split('/'))
						.filter(Boolean)
						.join('/')}`,
					isPublic,
					needsSession: !isPublic && !isTokenOnly,
					takesFiles: takesFiles(metatype, name),
					hasOwnLimit: [handler, metatype].some(hasLimit),
				})),
			);
		});
	});
}

function takesFiles(controller: object, handlerName: string): boolean {
	const parameters = (Reflect.getMetadata(ROUTE_ARGS_METADATA, controller, handlerName) ?? {}) as object;
	return Object.keys(parameters).some((key) =>
		[RouteParamtypes.FILE, RouteParamtypes.FILES].includes(Number(key.split(':')[0])),
	);
}

function hasLimit(target: object): boolean {
	return Reflect.getMetadataKeys(target).some((key) => String(key).startsWith(THROTTLER_LIMIT));
}

export function routeFor(routes: readonly RegisteredRoute[], method: string, url: string): RegisteredRoute | undefined {
	const path = url.split('?')[0];
	// Express: answers HEAD with the GET route when no HEAD route is registered.
	const methods = method === 'head' ? ['head', 'get'] : [method];
	for (const candidate of methods) {
		const matches = routes
			.filter((route) => route.method === candidate && pattern(route.path).test(path))
			.sort((a, b) => countPathParameters(a.path) - countPathParameters(b.path));
		if (matches.length > 0) return matches[0];
	}
	return undefined;
}

function pattern(path: string): RegExp {
	const escaped = path
		.split('/')
		.map((part) => (part.startsWith(':') ? '[^/]+' : part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
	return new RegExp(`^${escaped.join('/')}$`);
}

function countPathParameters(path: string): number {
	return path.split('/').filter((part) => part.startsWith(':')).length;
}
