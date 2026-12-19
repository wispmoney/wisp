import type {Request} from 'express';
import parseUrl from 'parseurl';

// Express: routes match case-insensitively and with an optional trailing slash.
export function isMcpRequest(request: Request): boolean {
	// Express: its router parses paths with parseurl, which also accepts absolute-form HTTP request targets.
	return /^\/mcp\/?$/i.test(parseUrl.original(request)?.pathname ?? '');
}
