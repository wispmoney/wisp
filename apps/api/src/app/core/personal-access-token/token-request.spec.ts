import type {Request} from 'express';

import {isTokenRequest} from './token-request';

function request(url: string, headers: Request['headers'] = {}): Request {
	return {url, originalUrl: url, headers} as Request;
}

describe('isTokenRequest', () => {
	it.each([
		['a personal token', '/bank-transactions', {authorization: 'Bearer wisp_pat_example'}],
		['a lower-case scheme', '/bank-transactions', {authorization: 'bearer wisp_pat_example'}],
		['leading whitespace', '/bank-transactions', {authorization: '  Bearer wisp_pat_example'}],
		['a malformed token', '/bank-transactions', {authorization: 'Bearer not-a-token'}],
		['the scheme alone', '/accounts/me', {authorization: 'Bearer'}],
		['the MCP endpoint', '/mcp', {}],
		['the MCP endpoint in another case, with a trailing slash', '/MCP/', {}],
		['the MCP endpoint with a query', '/mcp?session=1', {}],
		['the MCP endpoint as an absolute-form target', 'http://api.example.test/mcp', {}],
		['the MCP endpoint with a session cookie and no credentials', '/mcp', {cookie: 'wisp.sid=example'}],
	])('takes %s as a token request', (_case, url, headers) => {
		expect(isTokenRequest(request(url, headers))).toBe(true);
	});

	it.each([
		['no credentials', '/bank-transactions', {}],
		['an empty header', '/bank-transactions', {authorization: ''}],
		['another scheme', '/bank-transactions', {authorization: 'Basic dXNlcjpwYXNz'}],
		['a scheme that only starts with Bearer', '/bank-transactions', {authorization: 'Bearerwisp_pat_example'}],
		['a path under the MCP endpoint', '/mcp/tools', {}],
		['a path ending in mcp', '/api/mcp', {}],
	])('takes %s as a session request', (_case, url, headers) => {
		expect(isTokenRequest(request(url, headers))).toBe(false);
	});
});
