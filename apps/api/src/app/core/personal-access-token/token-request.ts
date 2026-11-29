import type {Request} from 'express';

import {isMcpRequest} from './mcp-request';

/**
 * Requests a personal token authenticates, which never read or refresh a session: the MCP endpoint, and any request
 * with Bearer credentials, including malformed or revoked ones. Session middleware and the auth guard both use it.
 */
export function isTokenRequest(request: Request): boolean {
	return isMcpRequest(request) || /^\s*Bearer(?:\s|$)/i.test(request.headers.authorization ?? '');
}
