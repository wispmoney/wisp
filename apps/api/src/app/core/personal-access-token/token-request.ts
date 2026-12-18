import type {Request} from 'express';

import {isMcpRequest} from './mcp-request';

export function isTokenRequest(request: Request): boolean {
	return isMcpRequest(request) || /^\s*Bearer(?:\s|$)/i.test(request.headers.authorization ?? '');
}
