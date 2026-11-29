import type {Request} from 'express';

import {isTokenRequest} from './token-request';

function request(url: string, authorization?: string): Request {
	return {url, originalUrl: url, headers: authorization === undefined ? {} : {authorization}} as Request;
}

describe('isTokenRequest', () => {
	it.each([
		['a personal token', '/bank-transactions', 'Bearer wisp_pat_example'],
		['a lower-case scheme', '/bank-transactions', 'bearer wisp_pat_example'],
		['leading whitespace', '/bank-transactions', '  Bearer wisp_pat_example'],
		['a malformed token', '/bank-transactions', 'Bearer not-a-token'],
		['the scheme alone', '/accounts/me', 'Bearer'],
		['the MCP endpoint', '/mcp', undefined],
		['the MCP endpoint in another case, with a trailing slash', '/MCP/', undefined],
		['the MCP endpoint with a query', '/mcp?session=1', undefined],
		['the MCP endpoint as an absolute-form target', 'http://api.example.test/mcp', undefined],
		['the MCP endpoint with a session cookie and no credentials', '/mcp', ''],
	])('takes %s as a token request', (_case, url, authorization) => {
		expect(isTokenRequest(request(url, authorization))).toBe(true);
	});

	it.each([
		['no credentials', '/bank-transactions', undefined],
		['an empty header', '/bank-transactions', ''],
		['another scheme', '/bank-transactions', 'Basic dXNlcjpwYXNz'],
		['a scheme that only starts with Bearer', '/bank-transactions', 'Bearerwisp_pat_example'],
		['a path under the MCP endpoint', '/mcp/tools', undefined],
		['a path ending in mcp', '/api/mcp', undefined],
	])('takes %s as a session request', (_case, url, authorization) => {
		expect(isTokenRequest(request(url, authorization))).toBe(false);
	});
});
